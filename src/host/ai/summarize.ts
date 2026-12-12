/**
 * SummaryAgent (REQ-06, REQ-07, REQ-09, REQ-08.5, REQ-04.15, NFR-14, NFR-15).
 * Flow: build cited content units -> (map-reduce when the content exceeds the model context budget) -> one JSON
 * summary call in the note framework (Auto chooses inside the same call) -> validate -> at most 2 targeted repair
 * calls -> accept the closest candidate. Every call uses the note's model (REQ-06.10) and no tools (NFR-15).
 */
import { randomBytes } from 'node:crypto'
import type { Summary } from '../../shared/types.ts'
import { LENGTH_RULES, TEXT_NOTE_MIN_WORDS } from '../../shared/types.ts'
import { SnError } from '../contracts.ts'
import type { LlmCallResult, LlmClient, Log, SummarizeInput } from '../contracts.ts'
import { countWords } from '../../shared/words.ts'
import { buildContent, estimateTokens, renderUnits, sliceUnits } from './content.ts'
import type { ContentModel } from './content.ts'
import { arr, parseModelJson, str } from './json.ts'
import { mapSystem, mapUser, repairUser, summarySystem, summaryUser } from './prompts.ts'
import type { SummaryPromptOptions } from './prompts.ts'
import { evaluate, finalize } from './validate.ts'
import type { Candidate } from './validate.ts'

export const MAX_REPAIRS = 2
const DEFAULT_CONTEXT_WINDOW = 32_000
const MAX_TOKENS: Record<string, number> = { short: 4096, medium: 10_000, detailed: 20_000 }
const MAP_MAX_TOKENS = 3000
const MAP_CONCURRENCY = 2
const MAX_SLICES = 40

export interface SummarizeOptions { signal: AbortSignal; log: Log }

function nonce(): string { return randomBytes(6).toString('hex') }

function timeoutFor(maxTokens: number): number {
  return Math.max(180_000, Math.round((maxTokens / 40) * 1000))
}

interface Usage { inputTokens: number; outputTokens: number }

export async function summarizeNote(input: SummarizeInput, llm: LlmClient, opts: SummarizeOptions): Promise<Summary> {
  const { note } = input
  const log = opts.log
  if (!input.sources.length) {
    const own = [note.body, ...(note.checklist ?? []).map((c) => c.text)].join('\n')
    if (countWords(own) < TEXT_NOTE_MIN_WORDS) throw new SnError('no_text', 'text-only notes are summarized from ' + TEXT_NOTE_MIN_WORDS + ' words (REQ-04.15)')
  }
  if (!llm.available()) throw new SnError('llm_unavailable')
  const content = buildContent(input)
  if (!content.units.length && !content.headers.length) throw new SnError('no_text')
  if (content.truncated) log.warn('summary content truncated to the processing cap', { noteId: input.noteId })

  const usage: Usage = { inputTokens: 0, outputTokens: 0 }
  let lastRoute = llm.resolve(note.model)
  const call = async (o: Parameters<LlmClient['call']>[0]): Promise<LlmCallResult> => {
    // REQ-06.10: every call uses the note's model; NFR-15: LlmCallOptions has no tools at all
    const r = await llm.call({ ...o, model: note.model, signal: opts.signal })
    usage.inputTokens += r.usage.inputTokens; usage.outputTokens += r.usage.outputTokens
    lastRoute = r.route
    return r
  }

  const rules = LENGTH_RULES[note.length]
  let maxTokens = MAX_TOKENS[note.length]
  const window = (await llm.contextWindow(note.model)) ?? DEFAULT_CONTEXT_WINDOW
  const budget = Math.max(3000, Math.min(Math.floor(window * 0.6) - maxTokens - 3000, 150_000))

  let data: string
  let reduced = false
  if (content.totalTokens <= budget) data = renderUnits(content)
  else {
    data = await mapReduce(content, budget, note.summaryLang, note.length, call, opts)
    reduced = true
  }

  // the Summary range cannot be met by content shorter than its lower bound without padding; see report (REQ-06.4)
  const minWords = content.contentWords < rules.minWords ? Math.max(Math.min(rules.minWords, Math.round(content.contentWords * 0.8)), 40) : rules.minWords

  const po: SummaryPromptOptions = {
    nonce: nonce(), lang: note.summaryLang, length: note.length, framework: note.framework, objective: note.objective,
    reduced, maxVisuals: rules.maxVisuals,
  }
  const system = summarySystem(po)
  const baseUser = summaryUser(po, data)
  const vc = { framework: note.framework, length: note.length, lang: note.summaryLang, objective: note.objective, content, log, minWords }

  let best: Candidate | null = null
  let previous: string | null = null
  let problems: string[] = []
  for (let attempt = 0; attempt <= MAX_REPAIRS; attempt++) {
    const text = attempt === 0 ? baseUser : repairUser(baseUser, previous, problems)
    const r = await call({ model: note.model, system, text, maxTokens, timeoutMs: timeoutFor(maxTokens), purpose: 'summary' })
    const raw = parseModelJson(r.text)
    const cand = evaluate(raw, vc)
    if (r.truncated) {
      cand.problems.unshift('Your answer was cut off at the output limit. Return a more compact JSON object (shorter SVG, fewer or no diagrams), still within the word range.')
      cand.score += 1000
      maxTokens = Math.min(Math.round(maxTokens * 1.5), 32_000)
    }
    if (!best || cand.score < best.score) best = cand
    if (!cand.problems.length && cand.draft) break
    problems = cand.problems
    previous = raw ? JSON.stringify(raw) : null
    if (attempt < MAX_REPAIRS) log.info('summary repair', { noteId: input.noteId, attempt: attempt + 1, problems: problems.slice(0, 6) })
  }
  if (!best || !best.draft || best.fatal) throw new SnError('llm_failed', 'the model did not return a usable summary')
  if (best.problems.length) log.warn('summary accepted with remaining problems (closest candidate)', { noteId: input.noteId, problems: best.problems.slice(0, 6) })
  const draft = finalize(best.draft, note.objective, log)
  const model = lastRoute ?? note.model ?? { provider: 'unknown', model: 'unknown' }
  return { ...draft, model, usage, createdAt: new Date().toISOString() }
}

interface MapNotes { points: { text: string; anchors: string[] }[]; numbers: string[]; structure: string[]; keywords: string[]; entities: string[] }

async function mapReduce(content: ContentModel, budget: number, lang: string, length: keyof typeof LENGTH_RULES,
  call: (o: Parameters<LlmClient['call']>[0]) => Promise<LlmCallResult>, opts: SummarizeOptions): Promise<string> {
  const sliceTokens = Math.max(3000, Math.min(budget, 12_000))
  let slices = sliceUnits(content.units, sliceTokens)
  if (slices.length > MAX_SLICES) {
    opts.log.warn('summary content has too many parts; the tail is skipped', { slices: slices.length })
    slices = slices.slice(0, MAX_SLICES)
  }
  const maxPoints = Math.max(6, Math.min(25, Math.round(LENGTH_RULES[length].maxWords / (slices.length * 12))))
  const results: (MapNotes | null)[] = new Array(slices.length).fill(null)
  let next = 0
  const worker = async () => {
    while (next < slices.length) {
      const i = next++
      const n = nonce()
      const system = mapSystem(n, lang, maxPoints)
      const text = mapUser(n, i + 1, slices.length, renderUnits(content, slices[i]))
      for (let attempt = 0; attempt < 2 && !results[i]; attempt++) {
        if (opts.signal.aborted) throw new SnError('cancelled')
        const r = await call({ model: null, system, text, maxTokens: MAP_MAX_TOKENS, timeoutMs: timeoutFor(MAP_MAX_TOKENS), purpose: 'summary-part' })
        const raw = parseModelJson(r.text) as any
        if (!raw) continue
        const valid = (a: unknown) => arr(a, 10).map((x) => String(x).match(/c\d{1,5}/g) ?? []).flat().filter((x) => content.anchors.has(x))
        results[i] = {
          points: arr(raw.points, 40).map((p: any) => ({ text: str(typeof p === 'string' ? p : p?.text, 600), anchors: valid(p?.cites) })).filter((p) => p.text),
          numbers: arr(raw.numbers, 40).map((x: any) => {
            const cite = valid([x?.cite]).slice(0, 1)
            const v = typeof x?.value === 'number' ? x.value : Number(x?.value)
            return cite.length && Number.isFinite(v) ? '[' + cite[0] + '] number: ' + str(x?.label, 200) + ' = ' + v + (str(x?.unit, 30) ? ' ' + str(x?.unit, 30) : '') : ''
          }).filter(Boolean),
          structure: arr(raw.structure, 8).map((x) => str(x, 200)).filter(Boolean),
          keywords: arr(raw.keywords, 8).map((x) => str(x, 60)).filter(Boolean),
          entities: arr(raw.entities, 10).map((x) => str(x, 80)).filter(Boolean),
        }
      }
      if (!results[i]) opts.log.warn('summary part could not be read by the model; skipped', { part: i + 1 })
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAP_CONCURRENCY, slices.length) }, worker))
  if (!results.some((r) => r && r.points.length)) throw new SnError('llm_failed', 'no part of the content could be summarized')

  // reduce input: notes keep the anchors of the original units, so citations and chart checks still work
  const render = (cap: number) => {
    const out: string[] = []
    results.forEach((r, i) => {
      if (!r) return
      out.push('## Notes from part ' + (i + 1) + ' of ' + slices.length)
      for (const p of r.points.slice(0, cap)) out.push('[' + (p.anchors.join(', ') || 'no anchor') + '] ' + p.text)
      for (const x of r.numbers.slice(0, cap)) out.push(x)
      if (r.structure.length) out.push('structure: ' + r.structure.join(' -> '))
      if (r.keywords.length || r.entities.length) out.push('keywords: ' + [...r.keywords, ...r.entities].join(', '))
      out.push('')
    })
    return out.join('\n')
  }
  let cap = 40
  let text = render(cap)
  while (estimateTokens(text) > budget && cap > 3) { cap = Math.floor(cap * 0.7); text = render(cap) }
  return text
}
