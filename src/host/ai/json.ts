/** Lenient extraction of one JSON object from model text (code fences, prose around it, trailing commas). */
export function parseModelJson(text: string): unknown | null {
  if (!text) return null
  const candidates: string[] = []
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  if (fence) candidates.push(fence[1])
  const a = text.indexOf('{'); const b = text.lastIndexOf('}')
  if (a !== -1 && b > a) candidates.push(text.slice(a, b + 1))
  candidates.push(text)
  for (const c of candidates) {
    for (const variant of [c, c.replace(/,\s*([}\]])/g, '$1')]) {
      try {
        const v = JSON.parse(variant)
        if (v && typeof v === 'object' && !Array.isArray(v)) return v
      } catch { /* next */ }
    }
  }
  return null
}

export const str = (v: unknown, max = 4000): string => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
export const arr = (v: unknown, max = 500): unknown[] => (Array.isArray(v) ? v.slice(0, max) : [])
