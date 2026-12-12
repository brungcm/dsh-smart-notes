/** REQ-04.18 / REQ-04.19: visible text + description of one post image by a model that accepts images. */
import { randomBytes } from 'node:crypto'
import type { ModelRef } from '../../shared/types.ts'
import { SnError } from '../contracts.ts'
import type { LlmClient, LlmImage, Log } from '../contracts.ts'
import { parseModelJson, str } from './json.ts'
import { visionSystem } from './prompts.ts'

const MAX_IMAGE_BYTES = 20 * 1024 * 1024

/**
 * Model choice: the note's model when it reads images; otherwise another listed model with image input
 * (same provider first, then the DSH default's provider, then any). IF none THEN SnError('no_vision').
 */
export async function pickVisionModel(llm: LlmClient, model: ModelRef | null): Promise<ModelRef> {
  if (await llm.supportsImages(model)) {
    const r = llm.resolve(model)
    if (r) return r
  }
  const cat = await llm.catalog()
  const want = llm.resolve(model)
  const all = cat.groups.flatMap((g) => g.models).filter((m) => m.vision === true)
  const pick = all.find((m) => want && m.provider === want.provider)
    ?? all.find((m) => cat.dshDefault && m.provider === cat.dshDefault.provider)
    ?? all[0]
  if (pick) {
    const ref = { provider: pick.provider, model: pick.model }
    if (await llm.supportsImages(ref)) return ref
  }
  throw new SnError('no_vision', 'no available model accepts images')
}

export async function describeImage(img: LlmImage, llm: LlmClient,
  opts: { model: ModelRef | null; lang: string; signal: AbortSignal; log: Log }): Promise<{ description: string; visibleText: string }> {
  if (!llm.available()) throw new SnError('llm_unavailable')
  if (!img?.bytes?.length) throw new SnError('unsupported', 'empty image')
  if (img.bytes.length > MAX_IMAGE_BYTES) throw new SnError('too_large', 'image larger than 20 MB')
  const model = await pickVisionModel(llm, opts.model)
  const nonce = randomBytes(6).toString('hex')
  const r = await llm.call({
    model, system: visionSystem(nonce, opts.lang), text: 'Describe the attached image. Return the JSON object now.',
    images: [img], maxTokens: 1500, timeoutMs: 120_000, signal: opts.signal, purpose: 'vision',
  })
  const raw = parseModelJson(r.text) as any
  if (!raw) {
    const t = r.text.trim()
    if (!t) throw new SnError('llm_failed', 'empty image description')
    opts.log.warn('vision reply was not JSON; using it as the description')
    return { description: t.slice(0, 2000), visibleText: '' }
  }
  const description = str(raw.description, 2000)
  const visibleText = str(raw.visibleText, 8000)
  if (!description && !visibleText) throw new SnError('llm_failed', 'empty image description')
  return { description, visibleText }
}
