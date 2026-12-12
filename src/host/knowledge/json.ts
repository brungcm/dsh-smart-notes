/**
 * Robust JSON extraction from LLM replies (code fences, leading prose, trailing text).
 * Returns null when no JSON object/array can be parsed. Never throws.
 */
export function extractJson(raw: string): unknown {
  if (typeof raw !== 'string') return null
  const text = raw.length > 200_000 ? raw.slice(0, 200_000) : raw
  const candidates: string[] = []
  // 1) fenced blocks first (```json ... ```)
  const fence = /```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)```/g
  let m: RegExpExecArray | null
  while ((m = fence.exec(text)) !== null) candidates.push(m[1])
  candidates.push(text)
  for (const c of candidates) {
    const trimmed = c.trim()
    try { return JSON.parse(trimmed) } catch { /* fall through */ }
    const v = firstBalanced(trimmed)
    if (v !== null) return v
  }
  return null
}

/** Scan for the first balanced {...} or [...] that parses. String-aware. */
function firstBalanced(s: string): unknown {
  for (let start = 0; start < s.length; start++) {
    const ch = s[start]
    if (ch !== '{' && ch !== '[') continue
    const end = matchEnd(s, start)
    if (end < 0) continue
    try { return JSON.parse(s.slice(start, end + 1)) } catch { /* try the next opener */ }
  }
  return null
}

function matchEnd(s: string, start: number): number {
  const stack: string[] = []
  let inStr = false, esc = false
  for (let i = start; i < s.length; i++) {
    const c = s[i]
    if (inStr) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']')
    else if (c === '}' || c === ']') {
      if (stack.pop() !== c) return -1
      if (stack.length === 0) return i
    }
  }
  return -1
}

/** Pull the array of items out of {key: [...]}, a bare array, or the first array-valued property. */
export function itemsOf(v: unknown, key: string): Record<string, unknown>[] {
  let arr: unknown = null
  if (Array.isArray(v)) arr = v
  else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    if (Array.isArray(o[key])) arr = o[key]
    else arr = Object.values(o).find((x) => Array.isArray(x)) ?? null
  }
  if (!Array.isArray(arr)) return []
  return arr.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)).slice(0, 100)
}

/** 0..100 integer, or null when not a finite number (numeric strings like "85" or "85%" accepted). */
export function clampScore(v: unknown): number | null {
  let n: number
  if (typeof v === 'number') n = v
  else if (typeof v === 'string') n = parseFloat(v.replace('%', ''))
  else return null
  if (!Number.isFinite(n)) return null
  if (n > 0 && n <= 1 && typeof v === 'number' && !Number.isInteger(v)) n = n * 100 // 0.85 -> 85
  return Math.max(0, Math.min(100, Math.round(n)))
}
