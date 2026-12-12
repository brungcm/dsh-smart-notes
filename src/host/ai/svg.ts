/**
 * Strict allowlist SVG sanitizer (NFR-16, REQ-07.6). Pure string code (no DOM), safe on the DSH event loop:
 * input is capped at 200 KB, elements at 5,000 and depth at 64.
 *
 * The input is tokenized by a small XML tokenizer and the output is re-serialized from allowlisted parts only, so
 * nothing the browser could parse differently survives (comments, CDATA, doctype, processing instructions are dropped;
 * text and attribute values are re-escaped).
 * - elements: svg g path rect circle ellipse line polyline polygon text tspan defs marker title desc linearGradient
 *   stop clipPath use; <a> is unwrapped (children kept, link dropped); anything else is dropped with its subtree
 *   (script, style, foreignObject, image, iframe, animate*, set, filter, pattern, mask, ...)
 * - attributes: per-element geometry plus presentation attributes, each validated (numbers, enums, path data,
 *   transforms); event handlers, href (except internal #id on <use>), and every other attribute are dropped
 * - url(): only internal url(#id) for fill/stroke/clip-path/markers; no javascript:, data:, http(s):, no CSS imports
 * - colours: currentColor, none, transparent or var(--sn-ink|ink-2|accent|accent-soft|surface|line); any other colour
 *   is mapped to the nearest theme variable; colours are emitted in the style attribute so the Client themes them
 * - root width/height are removed (viewBox-based sizing); ids are prefixed per diagram to avoid DOM clobbering
 */

export const SVG_MAX_BYTES = 200 * 1024
const MAX_ELEMENTS = 5000
const MAX_DEPTH = 64
const MAX_TEXT = 2000
const MAX_ATTR = 50_000

interface El { name: string; attrs: [string, string][]; children: (El | string)[] }

const ELEMENTS: Record<string, string> = {}
for (const n of ['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs',
  'marker', 'title', 'desc', 'linearGradient', 'stop', 'clipPath', 'use']) ELEMENTS[n.toLowerCase()] = n
const UNWRAP = new Set(['a'])
const TEXT_ELEMENTS = new Set(['text', 'tspan', 'title', 'desc'])
const DRAWABLE = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'use'])

const GEOMETRY: Record<string, string[]> = {
  svg: ['viewBox', 'preserveAspectRatio', 'x', 'y', 'width', 'height'],
  g: [], defs: [], title: [], desc: [],
  path: ['d', 'pathLength'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'], polygon: ['points'],
  text: ['x', 'y', 'dx', 'dy', 'rotate', 'textLength', 'lengthAdjust'],
  tspan: ['x', 'y', 'dx', 'dy', 'rotate', 'textLength', 'lengthAdjust'],
  marker: ['viewBox', 'refX', 'refY', 'markerWidth', 'markerHeight', 'markerUnits', 'orient', 'preserveAspectRatio'],
  linearGradient: ['x1', 'y1', 'x2', 'y2', 'gradientUnits', 'gradientTransform', 'spreadMethod'],
  stop: ['offset'],
  clipPath: ['clipPathUnits'],
  use: ['href', 'x', 'y', 'width', 'height'],
}
const PRESENTATION = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin',
  'stroke-miterlimit', 'stroke-opacity', 'fill-opacity', 'fill-rule', 'clip-rule', 'opacity', 'transform', 'font-size', 'font-weight',
  'font-family', 'font-style', 'text-anchor', 'dominant-baseline', 'alignment-baseline', 'letter-spacing', 'text-decoration',
  'clip-path', 'marker-start', 'marker-mid', 'marker-end', 'vector-effect', 'paint-order', 'color', 'stop-color', 'stop-opacity',
  'visibility']
const COMMON = ['id', 'role', 'aria-label', 'aria-labelledby', 'aria-describedby', 'aria-hidden']
const COLOR_PROPS = new Set(['fill', 'stroke', 'color', 'stop-color'])

// canonical (case-sensitive) attribute names by lower case
const CANON: Record<string, string> = {}
for (const list of [...Object.values(GEOMETRY), PRESENTATION, COMMON]) for (const a of list) CANON[a.toLowerCase()] = a
CANON['xlink:href'] = 'href'

const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?'
const RE_NUM = new RegExp('^' + NUM + '$')
const RE_LEN = new RegExp('^(' + NUM + ')(px|%|em|ex|pt)?$')
const RE_LIST = /^[-+0-9.eE,\s%]*$/
const RE_PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$/
const RE_TRANSFORM = new RegExp('^(\\s*(matrix|translate|scale|rotate|skewX|skewY)\\s*\\(\\s*(' + NUM + ')?(\\s*,?\\s*' + NUM + ')*\\s*\\)\\s*,?)*\\s*$')
const RE_ID = /^[A-Za-z_][\w\-.]{0,63}$/
const RE_FONT_FAMILY = /^[\p{L}\p{N} ,'"\-]{1,200}$/u

const ENUMS: Record<string, string[]> = {
  'stroke-linecap': ['butt', 'round', 'square'],
  'stroke-linejoin': ['miter', 'round', 'bevel', 'arcs', 'miter-clip'],
  'fill-rule': ['nonzero', 'evenodd'], 'clip-rule': ['nonzero', 'evenodd'],
  'font-style': ['normal', 'italic', 'oblique'],
  'font-weight': ['normal', 'bold', 'bolder', 'lighter', '100', '200', '300', '400', '500', '600', '700', '800', '900'],
  'text-anchor': ['start', 'middle', 'end'],
  'dominant-baseline': ['auto', 'middle', 'central', 'hanging', 'alphabetic', 'ideographic', 'mathematical', 'text-top', 'text-bottom', 'text-before-edge', 'text-after-edge'],
  'alignment-baseline': ['auto', 'baseline', 'middle', 'central', 'hanging', 'alphabetic', 'ideographic', 'mathematical', 'text-top', 'text-bottom', 'before-edge', 'after-edge'],
  'text-decoration': ['none', 'underline', 'line-through', 'overline'],
  'vector-effect': ['none', 'non-scaling-stroke'],
  'paint-order': ['normal', 'fill', 'stroke', 'markers', 'stroke fill', 'fill stroke', 'stroke markers', 'fill markers', 'markers stroke', 'stroke fill markers'],
  'visibility': ['visible', 'hidden', 'collapse'],
  'lengthAdjust': ['spacing', 'spacingAndGlyphs'],
  'gradientUnits': ['userSpaceOnUse', 'objectBoundingBox'],
  'clipPathUnits': ['userSpaceOnUse', 'objectBoundingBox'],
  'markerUnits': ['userSpaceOnUse', 'strokeWidth'],
  'spreadMethod': ['pad', 'reflect', 'repeat'],
  'role': ['img', 'group', 'presentation', 'none', 'list', 'listitem', 'graphics-document', 'graphics-object', 'graphics-symbol'],
  'aria-hidden': ['true', 'false'],
}

export const THEME_VARS = ['--sn-ink', '--sn-ink-2', '--sn-accent', '--sn-accent-soft', '--sn-surface', '--sn-line'] as const

// ---------------- tokenizer ----------------

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos|nbsp);/g, (_m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '\ufffd'
      return String.fromCodePoint(cp)
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' } as Record<string, string>)[e]
  })
}

/** Parse into a tree; null when malformed (fail closed). */
function parse(src: string): El | null {
  const root: El = { name: '#root', attrs: [], children: [] }
  const stack: El[] = [root]
  let i = 0
  let count = 0
  const n = src.length
  while (i < n) {
    const lt = src.indexOf('<', i)
    if (lt === -1) { stack[stack.length - 1].children.push(decodeEntities(src.slice(i))); break }
    if (lt > i) stack[stack.length - 1].children.push(decodeEntities(src.slice(i, lt)))
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4); if (end === -1) return null
      i = end + 3; continue
    }
    if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9); if (end === -1) return null
      stack[stack.length - 1].children.push(src.slice(lt + 9, end)); i = end + 3; continue
    }
    if (src.startsWith('<!', lt)) {
      // doctype, possibly with an internal subset [ ... ]
      const br = src.indexOf('[', lt); const gt = src.indexOf('>', lt)
      if (gt === -1) return null
      if (br !== -1 && br < gt) { const end = src.indexOf(']>', br); if (end === -1) return null; i = end + 2 } else i = gt + 1
      continue
    }
    if (src.startsWith('<?', lt)) {
      const end = src.indexOf('?>', lt + 2); if (end === -1) return null
      i = end + 2; continue
    }
    if (src[lt + 1] === '/') {
      const gt = src.indexOf('>', lt); if (gt === -1) return null
      const name = src.slice(lt + 2, gt).trim().toLowerCase()
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name.toLowerCase() === name) { stack.length = k; break }
      }
      i = gt + 1; continue
    }
    // start tag
    let j = lt + 1
    const nm = /^[A-Za-z_][\w:.\-]*/.exec(src.slice(j, j + 200))
    if (!nm) { stack[stack.length - 1].children.push('<'); i = lt + 1; continue }
    const el: El = { name: nm[0], attrs: [], children: [] }
    j += nm[0].length
    let selfClose = false
    for (;;) {
      while (j < n && /\s/.test(src[j])) j++
      if (j >= n) return null
      if (src[j] === '>') { j++; break }
      if (src[j] === '/' && src[j + 1] === '>') { selfClose = true; j += 2; break }
      if (src[j] === '/') { j++; continue }
      const an = /^[^\s=\/>"'<]+/.exec(src.slice(j, j + 200))
      if (!an) return null
      j += an[0].length
      while (j < n && /\s/.test(src[j])) j++
      let value = ''
      if (src[j] === '=') {
        j++
        while (j < n && /\s/.test(src[j])) j++
        const q = src[j]
        if (q === '"' || q === "'") {
          const end = src.indexOf(q, j + 1); if (end === -1) return null
          value = src.slice(j + 1, end); j = end + 1
        } else {
          const uv = /^[^\s>]*/.exec(src.slice(j, j + MAX_ATTR))
          value = uv ? uv[0] : ''; j += value.length
        }
      }
      if (el.attrs.length < 64 && value.length <= MAX_ATTR) el.attrs.push([an[0], decodeEntities(value)])
    }
    if (++count > MAX_ELEMENTS) return null
    stack[stack.length - 1].children.push(el)
    if (!selfClose) {
      if (stack.length > MAX_DEPTH) return null
      stack.push(el)
    }
    i = j
  }
  return root
}

// ---------------- value validation ----------------

function okNumber(v: string, max = 1e6): boolean {
  const x = Number(v)
  return Number.isFinite(x) && Math.abs(x) <= max
}
function length(v: string): string | null {
  const m = RE_LEN.exec(v.trim())
  return m && okNumber(m[1]) ? v.trim() : null
}
function numList(v: string, maxItems = 4000): string | null {
  const t = v.trim()
  if (!RE_LIST.test(t) || t.length > MAX_ATTR) return null
  const parts = t.split(/[\s,]+/).filter(Boolean)
  if (parts.length > maxItems) return null
  for (const p of parts) if (!okNumber(p.replace(/%$/, ''))) return null
  return t
}

function hexToRgb(h: string): [number, number, number] | null {
  let s = h.slice(1)
  if (s.length === 3 || s.length === 4) s = s.slice(0, 3).split('').map((c) => c + c).join('')
  else if (s.length === 8) s = s.slice(0, 6)
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]
}
const NAMED: Record<string, [number, number, number]> = {
  white: [255, 255, 255], black: [0, 0, 0], gray: [128, 128, 128], grey: [128, 128, 128], silver: [192, 192, 192],
  lightgray: [211, 211, 211], lightgrey: [211, 211, 211], darkgray: [169, 169, 169], darkgrey: [169, 169, 169], dimgray: [105, 105, 105],
  whitesmoke: [245, 245, 245], gainsboro: [220, 220, 220], red: [255, 0, 0], blue: [0, 0, 255], green: [0, 128, 0],
  orange: [255, 165, 0], navy: [0, 0, 128], teal: [0, 128, 128], purple: [128, 0, 128], steelblue: [70, 130, 180],
  lightblue: [173, 216, 230], aliceblue: [240, 248, 255], ivory: [255, 255, 240], beige: [245, 245, 220],
}

/** Nearest theme variable for an RGB colour (greys by lightness; saturated colours become accent / accent-soft). */
export function themeVarFor(rgb: [number, number, number]): string {
  const [r, g, b] = rgb.map((x) => x / 255)
  const max = Math.max(r, g, b); const min = Math.min(r, g, b)
  const l = (max + min) / 2; const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  if (s < 0.2 || d < 0.08) {
    if (l > 0.9) return 'var(--sn-surface)'
    if (l > 0.7) return 'var(--sn-line)'
    if (l > 0.35) return 'var(--sn-ink-2)'
    return 'var(--sn-ink)'
  }
  return l > 0.8 ? 'var(--sn-accent-soft)' : 'var(--sn-accent)'
}

function defaultColor(prop: string, el: string): string {
  if (prop === 'stroke') return 'var(--sn-ink-2)'
  if (prop === 'stop-color') return 'var(--sn-accent)'
  if (prop === 'color') return 'currentColor'
  return TEXT_ELEMENTS.has(el) ? 'var(--sn-ink)' : 'var(--sn-surface)'
}

function color(prop: string, raw: string, el: string, prefix: string): string | null {
  const v = raw.trim()
  const lower = v.toLowerCase()
  if (lower === 'none' || lower === 'transparent') return lower
  if (lower === 'currentcolor') return 'currentColor'
  if (lower === 'inherit') return null
  const varm = /^var\(\s*(--sn-[a-z0-9-]+)\s*(?:,[^()]*)?\)$/i.exec(v)
  if (varm) {
    const name = varm[1].toLowerCase()
    return (THEME_VARS as readonly string[]).includes(name) ? 'var(' + name + ')' : defaultColor(prop, el)
  }
  const url = /^url\(\s*['"]?#([A-Za-z_][\w\-.]{0,63})['"]?\s*\)(?:\s+(none|currentColor))?$/i.exec(v)
  if (url && (prop === 'fill' || prop === 'stroke')) return 'url(#' + prefix + url[1] + ')' + (url[2] ? ' ' + url[2] : '')
  if (/^#[0-9a-f]{3,8}$/i.test(v)) { const rgb = hexToRgb(v); return rgb ? themeVarFor(rgb) : defaultColor(prop, el) }
  const rgbm = /^rgba?\(\s*([\d.]+)%?\s*[, ]\s*([\d.]+)%?\s*[, ]\s*([\d.]+)%?\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/i.exec(v)
  if (rgbm) return themeVarFor([Number(rgbm[1]), Number(rgbm[2]), Number(rgbm[3])].map((x) => Math.min(255, Math.max(0, x))) as [number, number, number])
  if (NAMED[lower]) return themeVarFor(NAMED[lower])
  return defaultColor(prop, el)
}

function prefixIdList(v: string, prefix: string): string | null {
  const ids = v.trim().split(/\s+/).filter((x) => RE_ID.test(x)).slice(0, 8)
  return ids.length ? ids.map((x) => prefix + x).join(' ') : null
}

/** Validate one attribute; returns the safe value or null to drop it. */
function attrValue(name: string, raw: string, el: string, prefix: string, isRoot: boolean): string | null {
  const v = raw.trim()
  if (v.length > MAX_ATTR) return null
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)) return null
  if (COLOR_PROPS.has(name)) return color(name, v, el, prefix)
  if (ENUMS[name]) return ENUMS[name].includes(v) ? v : null
  switch (name) {
    case 'id': return RE_ID.test(v) ? prefix + v : null
    case 'aria-label': return v.slice(0, 300)
    case 'aria-labelledby': case 'aria-describedby': return prefixIdList(v, prefix)
    case 'href': { const m = /^#([A-Za-z_][\w\-.]{0,63})$/.exec(v); return m ? '#' + prefix + m[1] : null }
    case 'clip-path': case 'marker-start': case 'marker-mid': case 'marker-end': {
      if (v === 'none') return v
      const m = /^url\(\s*['"]?#([A-Za-z_][\w\-.]{0,63})['"]?\s*\)$/.exec(v)
      return m ? 'url(#' + prefix + m[1] + ')' : null
    }
    case 'd': return RE_PATH.test(v) ? v.replace(/\s+/g, ' ') : null
    case 'points': return numList(v)
    case 'transform': case 'gradientTransform': return RE_TRANSFORM.test(v) && /[0-9]/.test(v) || v === '' ? v : null
    case 'viewBox': {
      const p = v.split(/[\s,]+/).filter(Boolean)
      if (p.length !== 4 || !p.every((x) => RE_NUM.test(x) && okNumber(x))) return null
      return Number(p[2]) > 0 && Number(p[3]) > 0 ? p.join(' ') : null
    }
    case 'preserveAspectRatio': return /^(none|x(Min|Mid|Max)Y(Min|Mid|Max))(\s+(meet|slice))?$/.test(v) ? v : null
    case 'orient': return v === 'auto' || v === 'auto-start-reverse' || (RE_NUM.test(v) && okNumber(v, 360)) ? v : null
    case 'width': case 'height':
      if (isRoot) return null // viewBox-based sizing
      return length(v)
    case 'x': case 'y': case 'x1': case 'y1': case 'x2': case 'y2': case 'cx': case 'cy': case 'r': case 'rx': case 'ry':
    case 'refX': case 'refY': case 'markerWidth': case 'markerHeight': case 'stroke-width': case 'stroke-dashoffset':
    case 'textLength': case 'pathLength':
      return length(v)
    case 'dx': case 'dy': case 'rotate': return numList(v, 500)
    case 'stroke-dasharray': return v === 'none' ? v : numList(v, 32)
    case 'stroke-miterlimit': return RE_NUM.test(v) && okNumber(v, 1000) ? v : null
    case 'opacity': case 'fill-opacity': case 'stroke-opacity': case 'stop-opacity': {
      const t = v.endsWith('%') ? v.slice(0, -1) : v
      return RE_NUM.test(t) && Number(t) >= 0 && Number(t) <= (v.endsWith('%') ? 100 : 1) ? v : null
    }
    case 'offset': { const t = v.endsWith('%') ? v.slice(0, -1) : v; return RE_NUM.test(t) && okNumber(t, 100) ? v : null }
    case 'font-size': return ['small', 'medium', 'large', 'x-small', 'x-large', 'smaller', 'larger'].includes(v) ? v : length(v)
    case 'letter-spacing': return v === 'normal' ? v : length(v)
    case 'font-family': return RE_FONT_FAMILY.test(v) ? v : null
    default: return null
  }
}

/** Parse a style attribute into allowlisted declarations (property -> raw value); dangerous values are dropped. */
function styleDecls(style: string): [string, string][] {
  const out: [string, string][] = []
  if (style.length > 4000 || /[\\<>@]|\/\*|expression|javascript|import/i.test(style)) return out
  for (const decl of style.split(';')) {
    const k = decl.indexOf(':'); if (k === -1) continue
    const prop = decl.slice(0, k).trim().toLowerCase()
    const value = decl.slice(k + 1).replace(/!important/i, '').trim()
    if (!PRESENTATION.includes(prop) || !value) continue
    if (/url\(/i.test(value) && !/^url\(\s*['"]?#[A-Za-z_][\w\-.]*['"]?\s*\)/i.test(value)) continue
    out.push([prop, value])
  }
  return out
}

// ---------------- serializer ----------------

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escAttr = (s: string) => escText(s).replace(/"/g, '&quot;')

function fnv1a(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(36)
}

interface Out { parts: string[]; drawable: boolean; size: number }

function emit(el: El, out: Out, prefix: string, isRoot: boolean, depth: number): void {
  if (depth > MAX_DEPTH) return
  const lname = el.name.toLowerCase().replace(/^svg:/, '')
  const canonical = ELEMENTS[lname]
  if (!canonical) {
    if (UNWRAP.has(lname)) for (const c of el.children) if (typeof c !== 'string') emit(c, out, prefix, false, depth + 1)
    return
  }
  if (DRAWABLE.has(canonical)) out.drawable = true
  const allowed = new Set([...GEOMETRY[canonical], ...PRESENTATION, ...COMMON])
  const values = new Map<string, string>()
  const consider = (rawName: string, rawValue: string) => {
    const name = CANON[rawName.toLowerCase()]
    if (!name || !allowed.has(name)) return
    const v = attrValue(name, rawValue, canonical, prefix, isRoot)
    if (v !== null) values.set(name, v)
  }
  let style = ''
  for (const [k, v] of el.attrs) {
    if (k.toLowerCase() === 'style') style = v
    else consider(k, v)
  }
  for (const [k, v] of styleDecls(style)) consider(k, v)
  if (isRoot && !values.has('viewBox')) {
    const w = el.attrs.find(([k]) => k.toLowerCase() === 'width')?.[1]
    const h = el.attrs.find(([k]) => k.toLowerCase() === 'height')?.[1]
    const wn = w && /^\d+(\.\d+)?(px)?$/.test(w.trim()) ? parseFloat(w) : 0
    const hn = h && /^\d+(\.\d+)?(px)?$/.test(h.trim()) ? parseFloat(h) : 0
    if (wn > 0 && hn > 0 && wn <= 1e5 && hn <= 1e5) values.set('viewBox', '0 0 ' + wn + ' ' + hn)
  }
  if (canonical === 'use' && !values.has('href')) return
  let tag = '<' + canonical
  if (isRoot) tag += ' xmlns="http://www.w3.org/2000/svg"'
  const colorDecls: string[] = []
  for (const [k, v] of values) {
    if (COLOR_PROPS.has(k)) colorDecls.push(k + ':' + v)
    else tag += ' ' + k + '="' + escAttr(v) + '"'
  }
  if (colorDecls.length) tag += ' style="' + escAttr(colorDecls.join(';')) + '"'
  const kids = el.children
  const keepText = TEXT_ELEMENTS.has(canonical)
  const inner: string[] = []
  const sub: Out = { parts: inner, drawable: false, size: 0 }
  for (const c of kids) {
    if (typeof c === 'string') {
      if (keepText) {
        const t = c.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, MAX_TEXT)
        if (t) inner.push(escText(t))
      }
    } else if (canonical !== 'title' && canonical !== 'desc') {
      emit(c, sub, prefix, false, depth + 1)
    }
  }
  if (sub.drawable) out.drawable = true
  out.parts.push(inner.length ? tag + '>' + inner.join('') + '</' + canonical + '>' : tag + '/>')
}

/** NFR-16: sanitize model-generated SVG; null when the input is too large, malformed, not an <svg> or nothing drawable remains. */
export function sanitizeSvg(svg: string): string | null {
  if (typeof svg !== 'string' || !svg.trim()) return null
  if (Buffer.byteLength(svg, 'utf8') > SVG_MAX_BYTES) return null
  const tree = parse(svg.replace(/^\uFEFF/, ''))
  if (!tree) return null
  const root = tree.children.find((c): c is El => typeof c !== 'string')
  if (!root || root.name.toLowerCase().replace(/^svg:/, '') !== 'svg') return null
  const prefix = 'sn-' + fnv1a(svg) + '-'
  const out: Out = { parts: [], drawable: false, size: 0 }
  emit(root, out, prefix, true, 0)
  if (!out.drawable) return null
  const result = out.parts.join('')
  if (!/^<svg [^>]*viewBox="/.test(result)) return null
  if (Buffer.byteLength(result, 'utf8') > SVG_MAX_BYTES) return null
  return result
}
