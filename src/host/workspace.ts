/** Host-side dispatcher for Smart Notes task handoff (REQ-04.1–3). */

type TaskRequest = { project: string; task: string; context: string; requestId: string }
type TaskResult = { sessionId: string; sent: boolean }
type Workspace = { id: string; title?: string; name?: string }

type SessionApi = {
  create(request: Record<string, unknown>): Promise<{ sessionId: string }>
  prompt(request: Record<string, unknown>, signal?: AbortSignal): Promise<{ accepted?: boolean }>
}

type DispatchContext = {
  remote?: { session?: SessionApi }
  workspaceRegistry?: { list?: () => readonly Workspace[] }
  logger?: (name: string) => { warn?: (...args: unknown[]) => void; error?: (...args: unknown[]) => void }
}

type InFlight = Promise<TaskResult>
const stateByContext = new WeakMap<object, Map<string, InFlight>>()

function sessionApi(ctx: DispatchContext): SessionApi {
  const api = ctx?.remote?.session
  if (!api || typeof api.create !== 'function' || typeof api.prompt !== 'function') {
    throw new Error('DSH session capability is unavailable')
  }
  return api
}

function workspaceFor(ctx: DispatchContext, project: string): Workspace {
  if (typeof project !== 'string' || project.length === 0) throw new Error('project is required')
  const list = ctx?.workspaceRegistry?.list
  if (typeof list !== 'function') throw new Error('DSH workspace registry is unavailable')
  const matches = list.call(ctx.workspaceRegistry).filter((w) => (w.title ?? w.name ?? '').trim().toLowerCase() === project.trim().toLowerCase())
  if (matches.length !== 1) throw new Error(matches.length === 0
    ? `workspace not found: ${project}`
    : `workspace name is not unique: ${project}`)
  if (!matches[0].id) throw new Error(`workspace has no id: ${project}`)
  return matches[0]
}

function content(task: string, context: string): readonly [{ type: 'text'; text: string }] {
  const text = context ? `Task:\n${task}\n\nContext:\n${context}` : `Task:\n${task}`
  return [{ type: 'text', text }]
}

async function run(ctx: DispatchContext, input: TaskRequest, previous?: string): Promise<TaskResult> {
  if (!input || typeof input.task !== 'string' || input.task.trim() === '') throw new Error('task is required')
  if (typeof input.requestId !== 'string' || input.requestId.trim() === '') throw new Error('requestId is required')
  const workspace = workspaceFor(ctx, input.project)
  const api = sessionApi(ctx)
  const created = previous ? {sessionId:previous} : await api.create({ workspaceId: workspace.id })
  const sessionId = String(created?.sessionId ?? '')
  if (!sessionId) throw new Error('DSH did not return a session id')
  const prompt = { requestId: input.requestId, sessionId, mode: 'queue', content: content(input.task, input.context) }
  // The Session Controller deduplicates requestId durably; retrying this call is safe.

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const receipt = await api.prompt(prompt, AbortSignal.timeout(30000))
      return { sessionId, sent: receipt?.accepted === true }
    } catch {
      if (attempt === 0) continue
    }
  }
  return {sessionId, sent:false}
}

/** Create a request-id-deduplicated dispatcher bound to the standard Host context. */
export function createDispatcher(ctx: any) {
  if (!ctx || (typeof ctx !== 'object' && typeof ctx !== 'function')) throw new Error('ctx is required')
  const retry = new Map<string,string>()
  let requests = stateByContext.get(ctx)
  if (!requests) { requests = new Map(); stateByContext.set(ctx, requests) }
  return async (input: TaskRequest): Promise<TaskResult> => {
    const key = input?.requestId
    if (typeof key !== 'string' || key.trim() === '') throw new Error('requestId is required')
    const prior = requests!.get(key)
    if (prior) return prior
    const operation: InFlight = run(ctx, input, retry.get(key)).catch((error) => { requests!.delete(key); throw error })
    requests!.set(key, operation)
    const result = await operation
    if (!result.sent) { retry.set(key,result.sessionId); requests!.delete(key) }
    else retry.delete(key)
    const expire = setTimeout(() => { if(requests!.get(key) === operation) requests!.delete(key); retry.delete(key) }, 3600000)
    expire.unref()
    return result
  }
}
