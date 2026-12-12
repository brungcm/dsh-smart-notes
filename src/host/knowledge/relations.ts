/**
 * RelationEngine LLM step (REQ-10.1, 10.2, 10.3; NFR-14).
 * Candidates arrive pre-selected by the store's FTS search. One LLM call scores each candidate 0..100 and writes one sentence
 * in the note's language. Candidates are sent under short aliases (n1..n15) so the model cannot invent or alter note ids.
 */
import type { LlmClient, NoteDigest } from '../contracts.ts'
import { MAX_RELATED, RELATION_THRESHOLD } from '../../shared/types.ts'
import { callJson, type CallCtx } from './llm.ts'
import { clampScore, itemsOf } from './json.ts'
import { clip, dataBlock, langName, sentences, UNTRUSTED_RULE } from './text.ts'

export const MAX_CANDIDATES = 15

function digestData(d: NoteDigest) {
  return {
    title: clip(d.title, 200),
    executive: clip(d.executive, 1200),
    keywords: (d.keywords ?? []).slice(0, 25).map((k) => clip(k, 60)),
    entities: (d.entities ?? []).slice(0, 25).map((k) => clip(k, 80)),
    labels: (d.labels ?? []).slice(0, 10).map((k) => clip(k, 40)),
  }
}

export function relationPrompt(note: NoteDigest, aliases: { alias: string; d: NoteDigest }[]): { system: string; text: string } {
  const lang = langName(note.lang)
  const system = [
    'You compare one note of a personal knowledge base with candidate notes and judge how strongly each candidate is related to it.',
    'Score each candidate from 0 to 100: 90-100 same topic or one directly builds on the other; 70-89 strongly overlapping subject, method or entities;',
    '60-69 clearly useful to read together; below 60 only loosely or superficially related (shared generic words do not count).',
    `For each candidate write exactly one sentence in ${lang} that explains the concrete relation (what they share or how one helps the other).`,
    'Output format: {"relations":[{"id":"n1","score":0,"reason":"..."}]} with one entry per candidate id, using only the ids given.',
    UNTRUSTED_RULE,
  ].join('\n')
  const text = [
    'Note and candidates (data):',
    dataBlock({ note: digestData(note), candidates: aliases.map(({ alias, d }) => ({ id: alias, ...digestData(d) })) }),
    `Return the JSON now. Reasons in ${lang}, one sentence each.`,
  ].join('\n')
  return { system, text }
}

export async function relateNote(note: NoteDigest, candidates: NoteDigest[], llm: LlmClient, ctx: CallCtx): Promise<{ otherId: string; score: number; reason: string }[]> {
  const seen = new Set<string>([note.id])
  const list: { alias: string; d: NoteDigest }[] = []
  for (const c of candidates ?? []) {
    if (!c || typeof c.id !== 'string' || seen.has(c.id)) continue
    seen.add(c.id)
    list.push({ alias: 'n' + (list.length + 1), d: c })
    if (list.length >= MAX_CANDIDATES) break
  }
  if (list.length === 0) return []
  const { system, text } = relationPrompt(note, list)
  const reply = await callJson(llm, { system, text, maxTokens: 300 + 120 * list.length, timeoutMs: 120_000, purpose: 'relation' }, ctx)
  const byAlias = new Map(list.map((x) => [x.alias, x.d.id]))
  const best = new Map<string, { otherId: string; score: number; reason: string; order: number }>()
  for (const it of itemsOf(reply, 'relations')) {
    const alias = typeof it.id === 'string' ? it.id.trim() : typeof it.id === 'number' ? 'n' + it.id : ''
    const otherId = byAlias.get(alias)
    if (!otherId) continue                       // unknown id: dropped
    const score = clampScore(it.score)
    const reason = sentences(it.reason, 1, 280)  // REQ-10.2: one sentence
    if (score === null || !reason) continue
    const prev = best.get(otherId)
    if (!prev || score > prev.score) best.set(otherId, { otherId, score, reason, order: Number(alias.slice(1)) })
  }
  return [...best.values()]
    .filter((r) => r.score >= RELATION_THRESHOLD)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, MAX_RELATED)
    .map(({ otherId, score, reason }) => ({ otherId, score, reason }))
}
