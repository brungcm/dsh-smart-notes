import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sanitizeSvg, SVG_MAX_BYTES } from '../../src/host/ai/svg.ts'

const fx = (n: string) => readFileSync(new URL('../fixtures/ai/' + n, import.meta.url), 'utf8')
const BAD = /<script|onload|onclick|onmouseover|onfocus|onbegin|onerror|foreignObject|iframe|javascript:|data:|https?:\/\/(?!www\.w3\.org\/2000\/svg")|<style|@import|<image|<a[\s>]|<set|<animate|xlink|ENTITY|passwd|filter=|mask=|behavior/i

test('[NFR-16] script elements and CDATA scripts are removed', () => {
  const out = sanitizeSvg(fx('svg-script.svg'))!
  assert.ok(out); assert.doesNotMatch(out, BAD); assert.match(out, /<rect /)
})
test('[NFR-16] event handler attributes are removed in any case', () => {
  const out = sanitizeSvg(fx('svg-events.svg'))!
  assert.doesNotMatch(out, BAD); assert.match(out, />hi<\/text>/)
})
test('[NFR-16] foreignObject subtree (iframe, img onerror) is dropped', () => {
  const out = sanitizeSvg(fx('svg-foreignobject.svg'))!
  assert.doesNotMatch(out, BAD); assert.match(out, /<circle /)
})
test('[NFR-16] only internal #id hrefs survive; external, data: and javascript: hrefs, <a> and <image> are dropped', () => {
  const out = sanitizeSvg(fx('svg-hrefs.svg'))!
  assert.doesNotMatch(out, BAD)
  assert.match(out, /<use href="#sn-[a-z0-9]+-p"\/>/)
  assert.equal((out.match(/<use /g) ?? []).length, 1)
  assert.match(out, />link<\/text>/) // <a> unwrapped, link dropped
})
test('[NFR-16] style elements and url() to external resources are removed', () => {
  const out = sanitizeSvg(fx('svg-style.svg'))!
  assert.doesNotMatch(out, BAD)
  assert.doesNotMatch(out, /url\((?!#)/)
})
test('[NFR-16] doctype entities, comments and encoded javascript: are neutralized', () => {
  const out = sanitizeSvg(fx('svg-entities.svg'))!
  assert.doesNotMatch(out, BAD)
  assert.match(out, /&amp;xxe;&amp;lol;&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
})
test('[NFR-16] numeric attributes, path data, transforms and points are validated', () => {
  const out = sanitizeSvg(fx('svg-numbers.svg'))!
  assert.doesNotMatch(out, /1e400|NaN|Infinity|alert|url\(x\)/)
  assert.match(out, /<path d="M0 0 L10 10 Z"\/>/)
  assert.match(out, /transform="translate\(10 10\) scale\(2\)"/)
  assert.doesNotMatch(out, /<polyline points=/)
})
test('[NFR-16] svg: prefixes are accepted; script, set and animate in any case are dropped', () => {
  const out = sanitizeSvg(fx('svg-namespaces.svg'))!
  assert.match(out, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 10 10"><rect /)
  assert.doesNotMatch(out, BAD)
})
test('[NFR-16] root width/height are stripped for viewBox sizing; ids are prefixed', () => {
  const out = sanitizeSvg(fx('svg-good.svg'))!
  assert.match(out, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 640 200">/)
  assert.doesNotMatch(out, /<svg[^>]*\swidth=/)
  assert.match(out, /<marker id="sn-[a-z0-9]+-arrow"/)
  assert.match(out, /marker-end="url\(#sn-[a-z0-9]+-arrow\)"/)
  assert.match(out, /<title>Turnaround steps<\/title>/)
})
test('[REQ-07.6] colours become currentColor or the theme variables', () => {
  const out = sanitizeSvg(fx('svg-good.svg'))!
  assert.doesNotMatch(out, /#[0-9a-f]{3,8}\b/i)
  for (const m of out.matchAll(/(fill|stroke):([^;"]+)/g)) {
    assert.match(m[2], /^(currentColor|none|var\(--sn-(ink|ink-2|accent|accent-soft|surface|line)\)|url\(#sn-[^)]+\))$/, m[0])
  }
  assert.match(out, /style="fill:var\(--sn-surface\);stroke:var\(--sn-ink\)"/) // #FFFFFF / #2d3142 mapped
  assert.match(out, /fill:var\(--sn-accent\)/) // #bf4520 mapped
})
test('[NFR-16] input over 200 KB, malformed input or non-svg roots return null', () => {
  const big = '<svg viewBox="0 0 10 10">' + '<rect x="1" y="1" width="1" height="1"/>'.repeat(Math.ceil(SVG_MAX_BYTES / 40) + 10) + '</svg>'
  assert.equal(sanitizeSvg(big), null)
  assert.equal(sanitizeSvg('<svg viewBox="0 0 10 10"><rect x="1"'), null)
  assert.equal(sanitizeSvg('<html><body><svg viewBox="0 0 1 1"><rect/></svg></body></html>'), null)
  assert.equal(sanitizeSvg('<svg viewBox="0 0 10 10"><script>x</script></svg>'), null) // nothing drawable left
  assert.equal(sanitizeSvg(''), null)
})
test('[NFR-16] output re-parsed by the sanitizer is stable (idempotent)', () => {
  const once = sanitizeSvg(fx('svg-good.svg'))!
  const twice = sanitizeSvg(once)!
  assert.equal(twice.replace(/sn-[a-z0-9]+-/g, ''), once.replace(/sn-[a-z0-9]+-/g, '').replace(/sn-[a-z0-9]+-/g, ''))
})
