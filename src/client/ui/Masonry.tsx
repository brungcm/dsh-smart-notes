/** Masonry with absolute positions in DOM order (keyboard order = reading order), shortest-column placement (NFR-02). */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { assignColumns, columnCount, estimateCardHeight, type CardShape } from '../logic/masonry.ts'
import { useViewportWidth } from './kit.tsx'

export function Masonry<T extends CardShape & { id: string }>({ items, render, gap = 16 }: { items: T[]; render: (item: T) => ReactNode; gap?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const vw = useViewportWidth()
  const [width, setWidth] = useState(0)
  const [heights, setHeights] = useState<Record<string, number>>({})
  const els = useRef(new Map<string, HTMLElement>())
  const ro = useRef<ResizeObserver | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.clientWidth)
    const r = new ResizeObserver(() => setWidth(el.clientWidth))
    r.observe(el)
    return () => r.disconnect()
  }, [])

  useEffect(() => {
    const r = new ResizeObserver((entries) => {
      setHeights((prev) => {
        let next = prev
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.mid
          if (!id) continue
          const h = Math.round((e.target as HTMLElement).offsetHeight)
          if (prev[id] !== h) { if (next === prev) next = { ...prev }; next[id] = h }
        }
        return next
      })
    })
    ro.current = r
    for (const el of els.current.values()) r.observe(el)
    return () => { r.disconnect(); ro.current = null }
  }, [])

  // NFR-02 counts columns from the viewport width; never more than the board can hold at 220 px each.
  const cols = Math.max(1, Math.min(columnCount(vw), width ? Math.floor((width + gap) / (220 + gap)) : columnCount(vw)))
  const colW = width ? (width - gap * (cols - 1)) / cols : 0
  const layout = useMemo(() => {
    const hs = items.map((it) => heights[it.id] ?? estimateCardHeight(it, colW || 280))
    const columns = assignColumns(hs, cols, gap)
    const pos: Record<string, { left: number; top: number }> = {}
    let max = 0
    columns.forEach((col, ci) => {
      let top = 0
      for (const idx of col) { pos[items[idx].id] = { left: ci * (colW + gap), top }; top += hs[idx] + gap }
      max = Math.max(max, top - gap)
    })
    return { pos, height: Math.max(0, max) }
  }, [items, heights, cols, colW, gap])

  return (
    <div ref={ref} className="sn-masonry" style={{ height: width ? layout.height : undefined }} data-cols={cols}>
      {width > 0 && items.map((it) => {
        const p = layout.pos[it.id]
        return (
          <div key={it.id} data-mid={it.id} className="sn-masonry__item" style={{ width: colW, transform: 'translate(' + (p?.left ?? 0) + 'px,' + (p?.top ?? 0) + 'px)' }}
            ref={(el) => {
              const prev = els.current.get(it.id)
              if (el === prev) return
              if (prev) ro.current?.unobserve(prev)
              if (el) { els.current.set(it.id, el); ro.current?.observe(el) } else els.current.delete(it.id)
            }}>
            {render(it)}
          </div>
        )
      })}
    </div>
  )
}
