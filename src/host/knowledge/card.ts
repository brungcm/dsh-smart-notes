/**
 * Project card (REQ-11.2 consumer): one LLM call turns the allowlisted files of a project into
 * { purpose (<= 2 sentences), stack, goals, keywords (10..25, lowercase, English, with synonyms) }. English output.
 * Project files are untrusted data (NFR-14). The lead caches the card by contentHash.
 */
import type { LlmClient, ScannedProject } from '../contracts.ts'
import type { ProjectCard } from '../../shared/types.ts'
import { callJson, type CallCtx } from './llm.ts'
import { capUtf8 } from './scan.ts'
import { dataBlock, fold, sentences, strList, tokens, UNTRUSTED_RULE } from './text.ts'

export const MIN_KEYWORDS = 10
export const MAX_KEYWORDS = 25
const PROMPT_FILE_BYTES = 64 * 1024

export function cardPrompt(p: ScannedProject): { system: string; text: string } {
  const system = [
    'You describe a software or documentation project from a few of its files, so that notes the user saves later can be matched to it.',
    'Write in English whatever the language of the files.',
    'Output format: {"purpose":"...","stack":["..."],"goals":["..."],"keywords":["..."]}',
    '- purpose: at most 2 sentences on what the project is and who it serves.',
    '- stack: languages, frameworks, platforms and notable libraries (short names).',
    '- goals: current goals, features in progress or ways of working taken from specs, AGENTS.md or CLAUDE.md (for example spec-driven development, agent workflows); empty list when the files show none.',
    '- keywords: 10 to 25 lowercase English keywords and short phrases for the domain, methods and technologies, including common synonyms and expansions of acronyms (for example "sdd" and "spec-driven development", "llm" and "large language model").',
    UNTRUSTED_RULE,
  ].join('\n')
  let left = PROMPT_FILE_BYTES
  const files: { path: string; text: string }[] = []
  for (const f of p.files ?? []) {
    if (left <= 0) break
    const text = capUtf8(f.text, left)
    left -= Buffer.byteLength(text, 'utf8')
    files.push({ path: f.rel, text })
  }
  const text = ['Project (data):', dataBlock({ name: p.name, kind: p.kind, files }), 'Return the JSON now.'].join('\n')
  return { system, text }
}

/** Deterministic keywords (fallback/top-up): name parts, stack, dependency names, frequent words of the files. */
export function fallbackKeywords(p: ScannedProject, stack: string[]): string[] {
  const out: string[] = []
  const push = (k: string) => { const t = fold(k).slice(0, 40); if (t.length >= 2 && !out.includes(t)) out.push(t) }
  for (const t of tokens(p.name.replace(/[-_]/g, ' '))) push(t)
  for (const s of stack) push(s)
  const freq = new Map<string, number>()
  for (const f of p.files ?? []) {
    for (const t of tokens(f.text.slice(0, 20_000))) if (t.length >= 4 && !/^\d+$/.test(t)) freq.set(t, (freq.get(t) ?? 0) + 1)
  }
  for (const [t] of [...freq].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 40)) push(t)
  return out
}

export function normalizeCard(raw: unknown, p: ScannedProject): ProjectCard {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const purpose = sentences(o.purpose, 2, 400) || `${p.name}: no description found in its README, AGENTS.md, CLAUDE.md, manifests or specs.`
  const stack = strList(o.stack, 15, 40)
  const goals = strList(o.goals, 8, 200).map((g) => sentences(g, 2, 200)).filter(Boolean)
  const kw: string[] = []
  for (const k of strList(o.keywords, 40, 60)) {
    const t = k.toLowerCase()
    if (!kw.includes(t)) kw.push(t)
  }
  if (kw.length < MIN_KEYWORDS) for (const k of fallbackKeywords(p, stack)) { if (kw.length >= MIN_KEYWORDS) break; if (!kw.includes(k)) kw.push(k) }
  return { purpose, stack, goals, keywords: kw.slice(0, MAX_KEYWORDS) }
}

export async function buildProjectCard(p: ScannedProject, llm: LlmClient, ctx: CallCtx): Promise<ProjectCard> {
  if (!p.files || p.files.length === 0) return normalizeCard({}, p)    // nothing to describe: no LLM call
  const { system, text } = cardPrompt(p)
  const reply = await callJson(llm, { system, text, maxTokens: 1200, timeoutMs: 120_000, purpose: 'project-card' }, ctx)
  return normalizeCard(reply, p)
}
