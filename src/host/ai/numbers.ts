/**
 * Numbers found in extract text, used to verify every chart value (REQ-07.2). A chart value is accepted only when the
 * same value (or the value scaled by an adjacent unit word such as "million", "k", "%", "万") appears in the text of the
 * anchors the chart cites.
 */

const SCALES: [RegExp, number][] = [
  [/^(k|thousand|thousands|mil|tsd|千)$/i, 1e3],
  [/^(m|mn|mio|million|millions|milh(ão|ões|ao|oes)|millón|millones|millionen|百万)$/i, 1e6],
  [/^(b|bn|billion|billions|bilh(ão|ões|ao|oes)|milliarden?|milliards?)$/i, 1e9],
  [/^(t|tn|trillion|trillions|trilh(ão|ões))$/i, 1e12],
  [/^万$/, 1e4], [/^亿$/, 1e8], [/^億$/, 1e8],
]

function interpretations(tok: string): number[] {
  const t = tok.replace(/['\u00a0\u202f\u2009_]/g, '')
  const out: number[] = []
  const hasDot = t.includes('.'); const hasComma = t.includes(',')
  if (hasDot && hasComma) {
    const lastDot = t.lastIndexOf('.'); const lastComma = t.lastIndexOf(',')
    if (lastDot > lastComma) out.push(Number(t.replace(/,/g, '')))
    else out.push(Number(t.replace(/\./g, '').replace(',', '.')))
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(t)) out.push(Number(t.replace(/,/g, '')))
    if (/^\d+,\d+$/.test(t)) out.push(Number(t.replace(',', '.')))
  } else if (hasDot) {
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) out.push(Number(t.replace(/\./g, '')))
    if (/^\d+\.\d+$/.test(t)) out.push(Number(t))
  } else out.push(Number(t))
  return out.filter((x) => Number.isFinite(x))
}

/** All numeric values that appear in text, with scaled variants. Capped to keep it cheap. */
export function numbersIn(text: string): number[] {
  const out = new Set<number>()
  const re = /([-−–]?)(\d[\d.,'\u00a0\u202f\u2009]*\d|\d)\s?(%|[A-Za-zÀ-ÿ]+|[万亿億千])?/g
  let m: RegExpExecArray | null
  let n = 0
  while ((m = re.exec(text)) && n++ < 20_000) {
    const neg = !!m[1]
    for (const v of interpretations(m[2].replace(/[.,]+$/, ''))) {
      out.add(v); if (neg) out.add(-v)
      const unit = m[3] ?? ''
      if (unit === '%') { out.add(v / 100); continue }
      for (const [r, f] of SCALES) if (unit && r.test(unit)) { out.add(v * f); if (neg) out.add(-v * f) }
    }
  }
  return [...out]
}

/** True when value is one of the numbers of text (relative tolerance 1e-6 for float formatting). */
export function valueInText(value: number, nums: number[]): boolean {
  if (!Number.isFinite(value)) return false
  return nums.some((x) => Math.abs(x - value) <= 1e-6 * Math.max(1, Math.abs(x)))
}
