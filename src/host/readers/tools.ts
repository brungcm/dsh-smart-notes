import { access, constants } from 'node:fs/promises'
import { join } from 'node:path'
import type { ExternalTools } from '../contracts.ts'

async function findOne(name: string): Promise<string | null> {
  const dirs = [...(process.env.PATH ?? '').split(':').filter(Boolean), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
  for (const d of [...new Set(dirs)]) {
    const p = join(d, name)
    try { await access(p, constants.X_OK); return p } catch { /* next */ }
  }
  return null
}

/** Locate yt-dlp and ffmpeg (PATH, /opt/homebrew/bin, /usr/local/bin). */
export async function findTools(): Promise<ExternalTools> {
  const [ytDlp, ffmpeg] = await Promise.all([findOne('yt-dlp'), findOne('ffmpeg')])
  return { ytDlp, ffmpeg }
}
