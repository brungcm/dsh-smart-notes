/** worker_threads entry: parses one file or HTML page (built to lib/worker.js). Untrusted input never runs on the DSH event loop. */
import { parentPort, workerData } from 'node:worker_threads'
import { parseJob } from './readers/parsers/index.ts'
import type { ParseJob } from './readers/parsers/types.ts'

const job = workerData as ParseJob
parseJob(job).then(
  (result) => parentPort?.postMessage({ ok: true, result }),
  (e: any) => parentPort?.postMessage({ ok: false, code: typeof e?.code === 'string' ? e.code : 'internal', message: String(e?.message ?? e) }),
)
