/** Debouncer with injectable timers (REQ-02.2 autosave 1 s after the last keystroke). Pure. */
export interface Timers { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void }
const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) }

export interface Debouncer { trigger(): void; flush(): void; cancel(): void; pending(): boolean }

export function createDebouncer(fn: () => void, ms: number, timers: Timers = realTimers): Debouncer {
  let handle: unknown = undefined
  let armed = false
  const run = () => { armed = false; handle = undefined; fn() }
  return {
    trigger() { if (armed) timers.clear(handle); armed = true; handle = timers.set(run, ms) },
    flush() { if (armed) { timers.clear(handle); run() } },
    cancel() { if (armed) timers.clear(handle); armed = false; handle = undefined },
    pending() { return armed },
  }
}

export const AUTOSAVE_MS = 1000
