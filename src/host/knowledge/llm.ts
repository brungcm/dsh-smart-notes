import type { LlmClient, LlmCallOptions, Log } from '../contracts.ts'
import { SnError } from '../contracts.ts'
import type { ModelRef } from '../../shared/types.ts'
import { extractJson } from './json.ts'

export interface CallCtx { model: ModelRef | null; signal: AbortSignal; log: Log }

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new SnError('cancelled', 'cancelled')
}

/** One LLM call that must return JSON. Throws SnError('llm_failed') when the reply has no parseable JSON. */
export async function callJson(llm: LlmClient, o: Omit<LlmCallOptions, 'model' | 'signal'>, ctx: CallCtx): Promise<unknown> {
  throwIfAborted(ctx.signal)
  if (!llm.available()) throw new SnError('llm_unavailable', 'LLM unavailable')
  const res = await llm.call({ ...o, model: ctx.model, signal: ctx.signal })
  throwIfAborted(ctx.signal)
  const v = extractJson(res.text)
  if (v === null) {
    ctx.log.warn('knowledge: unparseable LLM reply', { purpose: o.purpose, truncated: res.truncated, chars: res.text.length })
    throw new SnError('llm_failed', `${o.purpose}: reply is not JSON`)
  }
  return v
}
