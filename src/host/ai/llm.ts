/**
 * LLM client over the DSH model service (research/dsh-api.md §b). No @deepseek-ai imports: ctx is untyped.
 * - route: note model if still listed -> settings default (hooks.defaultModel) if listed -> DSH default (agentDefaultModel)
 * - ctx.llm.prepareCall + call.stream, single attempt per call; retries follow ctx.llm.providerRetryPolicy (B5)
 * - no tools are ever sent (NFR-15); a tool-call chunk fails the call
 * - images go through ctx.attachments.saveImage (b.5)
 */
import { SnError } from '../contracts.ts'
import type { LlmCallOptions, LlmCallResult, LlmClient, LlmHooks, Log } from '../contracts.ts'
import type { ModelCatalog, ModelOption, ModelRef } from '../../shared/types.ts'

export interface LlmClientInternals {
  sleep: (ms: number, signal: AbortSignal) => Promise<void>
  random: () => number
  /** Hard cap on response characters (guards the event loop and memory). */
  maxChars: number
  /** Cap on retries even for mode 'always' (background jobs must end). */
  maxRetriesCap: number
}

const DEFAULT_INTERNALS: LlmClientInternals = {
  sleep: (ms, signal) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return }
    const t = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, ms)
    const onAbort = () => { clearTimeout(t); reject(signal.reason) }
    signal.addEventListener('abort', onAbort, { once: true })
  }),
  random: Math.random,
  maxChars: 600_000,
  maxRetriesCap: 6,
}

const CATALOG_TTL_MS = 5 * 60_000

/** Reasoning effort we ask for per purpose (only when the model supports it). */
function effortFor(purpose: LlmCallOptions['purpose']): string[] {
  return purpose === 'summary' || purpose === 'summary-part' ? ['medium', 'low'] : ['low', 'minimal', 'off']
}

class TimeoutMark extends Error { constructor() { super('timeout'); this.name = 'TimeoutMark' } }

export function createLlmClient(ctx: any, hooks: LlmHooks, log: Log): LlmClient {
  return createLlmClientWith(ctx, hooks, log, {})
}

export function createLlmClientWith(ctx: any, hooks: LlmHooks, log: Log, over: Partial<LlmClientInternals>): LlmClient {
  const I: LlmClientInternals = { ...DEFAULT_INTERNALS, ...over }
  let catalogCache: { at: number; value: ModelCatalog } | null = null
  let catalogPending: Promise<ModelCatalog> | null = null
  const ctxWindowCache = new Map<string, number | null>()

  const invalidate = () => { catalogCache = null; ctxWindowCache.clear() }
  try {
    if (typeof ctx?.on === 'function') {
      ctx.on('llm/adapters-updated', invalidate)
      ctx.on('llm/models-updated', invalidate)
    }
  } catch { /* events are optional */ }

  const available = () => !!(ctx?.llm && typeof ctx.llm.prepareCall === 'function' && ctx?.agentDefaultModel
    && typeof ctx.agentDefaultModel.currentSelection === 'function')

  function dshDefault(): ModelRef | null {
    try {
      const s = ctx?.agentDefaultModel?.currentSelection?.()
      if (s && typeof s.provider === 'string' && typeof s.model === 'string' && s.provider && s.model) return { provider: s.provider, model: s.model }
    } catch (e) { log.warn('agentDefaultModel.currentSelection failed', String(e)) }
    return null
  }

  /** true / false when the cached catalog knows; null when unknown (no catalog yet or provider failed to list). */
  function listed(m: ModelRef): boolean | null {
    const cat = catalogCache?.value
    if (!cat) return null
    const g = cat.groups.find((x) => x.id === m.provider)
    if (!g) return false
    return g.models.some((x) => x.model === m.model)
  }

  function resolve(model: ModelRef | null): ModelRef | null {
    if (!available()) return null
    if (model && model.provider && model.model && listed(model) !== false) return { provider: model.provider, model: model.model }
    const def = hooks.defaultModel()
    if (def && def.provider && def.model && listed(def) !== false) return { provider: def.provider, model: def.model }
    return dshDefault()
  }

  async function buildCatalog(): Promise<ModelCatalog> {
    const groups: ModelCatalog['groups'] = []
    let providers: { id: string; name?: string }[] = []
    try { providers = ctx.llm.listProviders() ?? [] } catch (e) { log.warn('llm.listProviders failed', String(e)) }
    for (const p of providers.slice(0, 50)) {
      try {
        const models: any[] = await ctx.llm.listModels(p.id)
        if (!Array.isArray(models) || models.length === 0) continue
        const opts: ModelOption[] = models.slice(0, 200).map((m) => ({
          provider: p.id,
          model: String(m.id),
          name: String(m.name ?? m.id),
          vision: Array.isArray(m.inputModalities) ? m.inputModalities.includes('image') : 'unknown',
        }))
        groups.push({ id: p.id, name: String(p.name ?? p.id), models: opts })
      } catch (e) { log.warn('llm.listModels failed', { provider: p.id, error: String(e) }) }
    }
    return { dshDefault: dshDefault(), groups }
  }

  async function catalog(): Promise<ModelCatalog> {
    if (!available()) return { dshDefault: null, groups: [] }
    if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.value
    if (!catalogPending) {
      catalogPending = buildCatalog().then((value) => { catalogCache = { at: Date.now(), value }; return value })
        .finally(() => { catalogPending = null })
    }
    return catalogPending
  }

  async function supportsImages(model: ModelRef | null): Promise<boolean> {
    if (!ctx?.attachments || typeof ctx.attachments.saveImage !== 'function') return false // images cannot be sent
    try { await catalog() } catch { /* advisory */ }
    const r = resolve(model)
    if (!r) return false
    try {
      const models: any[] = await ctx.llm.listModels(r.provider)
      const m = models.find((x) => x.id === r.model)
      return !!(m && Array.isArray(m.inputModalities) && m.inputModalities.includes('image'))
    } catch (e) {
      log.warn('llm.listModels failed (vision check)', String(e))
      return false
    }
  }

  async function contextWindow(model: ModelRef | null): Promise<number | null> {
    const r = resolve(model)
    if (!r) return null
    const key = r.provider + '\u0000' + r.model
    if (ctxWindowCache.has(key)) return ctxWindowCache.get(key) ?? null
    let v: number | null = null
    try {
      const info = await ctx.llm.resolveModelInfo(r.provider, r.model)
      const w = info?.context?.contextWindow
      v = typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : null
    } catch (e) { log.warn('llm.resolveModelInfo failed', String(e)) }
    ctxWindowCache.set(key, v)
    return v
  }

  function retryDelay(policy: any, attempt: number, failure: any): number {
    const initial = Number(policy?.initialDelayMs) > 0 ? Number(policy.initialDelayMs) : 500
    const max = Number(policy?.maxDelayMs) > 0 ? Number(policy.maxDelayMs) : 10_000
    const jitter = Number(policy?.jitterRatio) >= 0 ? Number(policy.jitterRatio) : 0.1
    const hinted = Number(failure?.providerRetryAfterMs)
    if (Number.isFinite(hinted) && hinted > 0) return Math.min(hinted, max)
    const base = Math.min(max, initial * 2 ** attempt)
    return Math.max(0, Math.round(base * (1 + jitter * (2 * I.random() - 1))))
  }

  function retryable(policy: any, code: string, attempt: number): boolean {
    if (!policy) return false
    if (attempt >= I.maxRetriesCap) return false
    if (policy.mode === 'always') return true
    const maxRetries = Number.isFinite(policy.maxRetries) ? policy.maxRetries : 0
    return attempt < maxRetries && Array.isArray(policy.retryableCodes) && policy.retryableCodes.includes(code)
  }

  async function call(o: LlmCallOptions): Promise<LlmCallResult> {
    if (!available()) throw new SnError('llm_unavailable', 'DSH model service is not available')
    try { await catalog() } catch { /* listing is advisory; resolve() treats unknown as listed */ }
    const route = resolve(o.model)
    if (!route) throw new SnError('llm_unavailable', 'no model is configured in DSH')
    const outer = o.signal ?? new AbortController().signal
    if (outer.aborted) throw new SnError('cancelled')
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(new TimeoutMark()), Math.max(1, o.timeoutMs))
    const signal = AbortSignal.any([outer, deadline.signal])
    let policy: any = null
    try { policy = ctx.llm.providerRetryPolicy?.(route.provider) ?? null } catch { policy = null }
    const fail = (e: unknown): never => {
      if (e instanceof SnError) throw e
      if (outer.aborted) throw new SnError('cancelled')
      if (deadline.signal.aborted) throw new SnError('timeout', 'model call timed out')
      throw new SnError('llm_failed', e instanceof Error ? e.message : String(e))
    }
    try {
      // images are stored once per call, not per attempt
      const refs: any[] = []
      if (o.images?.length) {
        if (!ctx.attachments || typeof ctx.attachments.saveImage !== 'function') throw new SnError('no_vision', 'attachment store unavailable')
        for (const img of o.images.slice(0, 20)) {
          refs.push(await ctx.attachments.saveImage({ data: img.bytes, mediaType: img.mime, ...(img.name ? { name: img.name } : {}) }))
        }
      }
      for (let attempt = 0; ; attempt++) {
        hooks.beforeCall() // throws SnError('token_cap') when the daily cap is reached (NFR-24)
        let failure: { code: string; message: string; providerRetryAfterMs?: number } | null = null
        let text = ''
        let usage: any = null
        let finish: any = { kind: 'stop' }
        let route2 = route
        try {
          const prepared = await ctx.llm.prepareCall({ provider: route.provider, model: route.model, maxTokens: o.maxTokens }, signal,
            (controls: any, model: any) => {
              const efforts: string[] = (model?.reasoning?.efforts ?? []).map((e: any) => e?.id).filter((x: any) => typeof x === 'string')
              const pick = effortFor(o.purpose).find((e) => efforts.includes(e))
              return pick && !controls.reasoningEffort ? { ...controls, reasoningEffort: pick } : { ...controls }
            })
          route2 = { provider: prepared?.config?.provider ?? route.provider, model: prepared?.config?.model ?? route.model }
          const content = [...refs.map((ref) => ({ type: 'image', attachment: ref })), { type: 'text', text: o.text }]
          const messages = [{ role: 'user', content }]
          // NFR-15: the request carries only system + messages; never tools
          const request = { ...prepared.config, system: o.system, messages, signal }
          delete (request as any).tools
          for await (const c of prepared.stream(request)) {
            if (c?.type === 'text-delta') {
              text += c.text
              if (text.length > I.maxChars) throw new SnError('llm_failed', 'response too large')
            } else if (c?.type === 'usage') usage = c.usage
            else if (c?.type === 'finish') finish = c.reason ?? { kind: 'stop' }
            else if (c?.type === 'tool-call-delta') throw new SnError('llm_failed', 'model attempted a tool call (no tools are allowed)')
          }
        } catch (e) {
          if (e instanceof SnError) throw e
          if (signal.aborted) fail(e)
          const code = typeof (e as any)?.code === 'string' ? (e as any).code : 'UNKNOWN'
          if (code === 'NO_ADAPTER') throw new SnError('llm_unavailable', (e as Error).message)
          failure = { code, message: e instanceof Error ? e.message : String(e) }
        }
        if (usage) {
          const input = (usage.inputTokens ?? 0) + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
          const output = usage.outputTokens ?? 0
          try { hooks.onUsage(input + output, route2, o.purpose) } catch (e) { log.warn('onUsage hook failed', String(e)) }
        }
        if (!failure) {
          if (finish.kind === 'stop' || finish.kind === 'max-tokens') {
            const input = (usage?.inputTokens ?? 0) + (usage?.cacheReadTokens ?? 0) + (usage?.cacheWriteTokens ?? 0)
            return { text, usage: { inputTokens: input, outputTokens: usage?.outputTokens ?? 0 }, route: route2, truncated: finish.kind === 'max-tokens' }
          }
          if (finish.kind === 'aborted' || signal.aborted) fail(signal.reason ?? new Error('aborted'))
          if (finish.kind === 'tool-calls') throw new SnError('llm_failed', 'model attempted a tool call (no tools are allowed)')
          failure = { code: String(finish.failure?.code ?? 'UNKNOWN'), message: String(finish.failure?.message ?? 'provider error'),
            ...(finish.failure?.providerRetryAfterMs ? { providerRetryAfterMs: finish.failure.providerRetryAfterMs } : {}) }
        }
        if (!retryable(policy, failure.code, attempt)) {
          log.warn('llm call failed', { route: route2, code: failure.code, message: failure.message.slice(0, 300), attempt })
          throw new SnError('llm_failed', failure.code + ': ' + failure.message.slice(0, 300))
        }
        const wait = retryDelay(policy, attempt, failure)
        log.info('llm call retry', { route: route2, code: failure.code, attempt: attempt + 1, waitMs: wait })
        try { await I.sleep(wait, signal) } catch (e) { fail(e) }
      }
    } catch (e) {
      return fail(e)
    } finally {
      clearTimeout(timer)
    }
  }

  return { available, call, catalog, resolve, supportsImages, contextWindow }
}
