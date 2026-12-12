/**
 * TipsService scoring (REQ-11.5, 11.6, 11.7; NFR-14).
 * 1) Keyword prefilter: overlap of the note's keywords, entities, labels and title words with each project card's keywords,
 *    stack and goals (case/accent-insensitive, light stemming, prefix match >= 4 chars). Top 8 projects with any overlap.
 * 2) One LLM call scores each prefiltered project 0..100 with why (1-3 sentences) and how (one concrete way to apply it),
 *    written in the note's language. Only scores >= TIP_THRESHOLD are returned, highest first.
 */
import type { LlmClient, NoteDigest } from '../contracts.ts'
import { TIP_THRESHOLD, type ProjectCard } from '../../shared/types.ts'
import { callJson, type CallCtx } from './llm.ts'
import { clampScore, itemsOf } from './json.ts'
import { clip, dataBlock, langName, sentences, stem, stemMatch, tokens, UNTRUSTED_RULE } from './text.ts'

export const MAX_TIP_PROJECTS = 8
export type TipProject = { id: string; name: string; path: string; card: ProjectCard }

function stemSet(parts: string[]): Set<string> {
  const s = new Set<string>()
  for (const p of parts) for (const t of tokens(p)) { s.add(stem(t)); if (s.size >= 600) return s }
  return s
}

/** Number of distinct note stems that match a project stem (0 = no overlap). Exposed for tests. */
export function overlapScore(noteStems: Set<string>, project: TipProject): number {
  const c = project.card
  const pStems = stemSet([...(c.keywords ?? []), ...(c.stack ?? []), ...(c.goals ?? []), project.name.replace(/[-_]/g, ' ')])
  let n = 0
  for (const a of noteStems) {
    for (const b of pStems) if (stemMatch(a, b)) { n++; break }
  }
  return n
}

export function noteStems(note: NoteDigest): Set<string> {
  return stemSet([...(note.keywords ?? []).slice(0, 40), ...(note.entities ?? []).slice(0, 40), ...(note.labels ?? []).slice(0, 10), note.title ?? ''])
}

export function prefilter(note: NoteDigest, projects: TipProject[]): TipProject[] {
  const ns = noteStems(note)
  if (ns.size === 0) return []
  return (projects ?? [])
    .filter((p) => p && p.card && typeof p.id === 'string')
    .slice(0, 1000)
    .map((p, i) => ({ p, i, s: overlapScore(ns, p) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, MAX_TIP_PROJECTS)
    .map((x) => x.p)
}

export function tipsPrompt(note: NoteDigest, list: { alias: string; p: TipProject }[]): { system: string; text: string } {
  const lang = langName(note.lang)
  const system = [
    'You decide whether a note the user saved (an article, video, post or own text) can help each of the user\'s projects.',
    'Score each project from 0 to 100: 85-100 the note directly addresses a method, technology or goal the project uses or pursues;',
    '70-84 the note offers a concrete practice the project could adopt soon; below 70 related only by general topic.',
    `For each project write in ${lang}: "why" = 1 to 3 sentences on why the note is relevant to that project; "how" = one concrete action to apply it in that project.`,
    'Output format: {"tips":[{"project":"p1","score":0,"why":"...","how":"..."}]} with one entry per project id, using only the ids given.',
    UNTRUSTED_RULE,
  ].join('\n')
  const text = [
    'Note and projects (data):',
    dataBlock({
      note: {
        title: clip(note.title, 200), executive: clip(note.executive, 1500),
        keywords: (note.keywords ?? []).slice(0, 25), entities: (note.entities ?? []).slice(0, 25), labels: (note.labels ?? []).slice(0, 10),
      },
      projects: list.map(({ alias, p }) => ({
        id: alias, name: clip(p.name, 120), purpose: clip(p.card.purpose, 500),
        stack: (p.card.stack ?? []).slice(0, 15), goals: (p.card.goals ?? []).slice(0, 8), keywords: (p.card.keywords ?? []).slice(0, 25),
      })),
    }),
    `Return the JSON now. "why" and "how" in ${lang}.`,
  ].join('\n')
  return { system, text }
}

export async function scoreTips(note: NoteDigest, projects: TipProject[], llm: LlmClient, ctx: CallCtx): Promise<{ projectId: string; score: number; why: string; how: string }[]> {
  const picked = prefilter(note, projects)
  if (picked.length === 0) return []
  const list = picked.map((p, i) => ({ alias: 'p' + (i + 1), p }))
  const { system, text } = tipsPrompt(note, list)
  const reply = await callJson(llm, { system, text, maxTokens: 400 + 250 * list.length, timeoutMs: 120_000, purpose: 'tips' }, ctx)
  const byAlias = new Map(list.map((x) => [x.alias, x.p.id]))
  const best = new Map<string, { projectId: string; score: number; why: string; how: string; order: number }>()
  for (const it of itemsOf(reply, 'tips')) {
    const raw = it.project ?? it.id
    const alias = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? 'p' + raw : ''
    const projectId = byAlias.get(alias)
    if (!projectId) continue
    const score = clampScore(it.score)
    const why = sentences(it.why, 3, 600)
    const how = sentences(it.how, 2, 400)
    if (score === null || !why || !how) continue
    const prev = best.get(projectId)
    if (!prev || score > prev.score) best.set(projectId, { projectId, score, why, how, order: Number(alias.slice(1)) })
  }
  return [...best.values()]
    .filter((t) => t.score >= TIP_THRESHOLD)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ projectId, score, why, how }) => ({ projectId, score, why, how }))
}
