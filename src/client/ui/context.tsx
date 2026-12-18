/** App context: translation, locale, navigation, shared data and toasts. */
import { createContext, useContext } from 'react'
import type { ModelCatalog, Settings } from '../../shared/types.ts'
import type { T } from '../i18n/index.ts'
import type { UiLocale } from '../logic/langs.ts'

export type MainView = 'notes' | 'archive' | 'trash' | 'graph' | 'settings'
export interface Nav { tab: 'notes' | 'tips'; view: MainView; noteId: string | null }
export interface EditorRequest { id: string | null; checklist?: boolean; pickFile?: boolean; key: number }
export interface Toast { id: number; text: string; action?: { label: string; run: () => void } }

export interface Sn {
  dictation:boolean
  voiceApi: import('../voiceTransport.ts').LiveVoiceApi | null
  sessions: import('../logic/noteSession.ts').Sessions
  voiceIntent: {current: string | null}
  openSession: (id:string) => void
  t: T
  locale: UiLocale
  /** BCP 47 tag of the UI locale for Intl. */
  intl: string
  /** Raw DSH active locale id (for REQ-08.4). */
  dshLocale: string
  nav: Nav
  go(next: Partial<Nav>): void
  openNote(id: string): void
  edit(req: Omit<EditorRequest, 'key'>): void
  settings: Settings
  setSettings(s: Settings): void
  models: ModelCatalog | null
  labels: string[]
  refreshLabels(): void
  toast(text: string, action?: Toast['action']): void
  isNarrow: boolean
}

export const SnContext = createContext<Sn | null>(null)
export function useSn(): Sn {
  const v = useContext(SnContext)
  if (!v) throw new Error('SnContext missing')
  return v
}
