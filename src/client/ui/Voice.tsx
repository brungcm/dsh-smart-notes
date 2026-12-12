import { useEffect, useRef, useState } from 'react'
import { Mic, PhoneOff } from 'lucide-react'
import type { Note, NoteContent } from '../../shared/types.ts'
import { voiceContext } from '../logic/voiceContext.ts'
import { startVoice } from '../voiceTransport.ts'
import { useSn } from './context.tsx'
import { Button } from './kit.tsx'

const messages = {
  pt: ['Conversar por voz', 'Encerrar', 'Conectando…', 'Pode falar', 'Verifique o Live Voice e a permissão do microfone.', 'A fonte está incompleta. Reimporte o conteúdo para conversar.'],
  en: ['Talk about this note', 'End call', 'Connecting…', 'Listening', 'Check Live Voice and microphone access.', 'Source incomplete. Reimport to talk.'],
  es: ['Conversar por voz', 'Finalizar', 'Conectando…', 'Escuchando', 'Revisa Live Voice y el micrófono.', 'Fuente incompleta. Vuelve a importarla.'],
  fr: ['Discuter à voix haute', 'Raccrocher', 'Connexion…', 'À votre écoute', 'Vérifiez Live Voice et le micro.', 'Source incomplète. Réimportez-la.'],
  de: ['Sprachchat starten', 'Beenden', 'Verbinden…', 'Ich höre zu', 'Live Voice und Mikrofonzugriff prüfen.', 'Quelle unvollständig. Bitte erneut importieren.'],
  ru: ['Голосовой чат', 'Завершить', 'Подключение…', 'Слушаю', 'Проверьте Live Voice и микрофон.', 'Неполный источник. Импортируйте заново.'],
  zh: ['语音交流', '结束通话', '连接中…', '请说话', '请检查 Live Voice 和麦克风权限。', '来源不完整，请重新导入。'],
  ja: ['音声で話す', '終了', '接続中…', 'お話しください', 'Live Voice とマイクの権限を確認してください。', 'ソースが不完全です。再度読み込んでください。'],
} as const

export function Voice({ note, content }: { note: Note; content: NoteContent[] }) {
  const { locale, settings, intl } = useSn()
  const [start, end, connecting, active, failed, incomplete] = messages[locale]
  const [state, setState] = useState<'idle' | 'connecting' | 'active' | 'failed' | 'incomplete'>('idle')
  const call = useRef<AbortController | null>(null)
  function stop() {
    const current = call.current
    call.current = null
    current?.abort()
    setState('idle')
  }
  useEffect(() => {
    window.addEventListener('pagehide', stop)
    return () => { window.removeEventListener('pagehide', stop); stop() }
  }, [])
  async function connect() {
    if (call.current) return
    let context: string
    try { context = voiceContext(note, content, settings.languageRule === 'auto' ? intl : settings.languageRule) }
    catch { setState('incomplete'); return }
    const controller = new AbortController()
    call.current = controller
    setState('connecting')
    const disconnected = () => {
      if (call.current === controller) { stop(); setState('failed') }
    }
    try {
      const close = await startVoice(context, controller.signal, disconnected)
      if (controller.signal.aborted) return close()
      controller.signal.addEventListener('abort', close, { once: true })
      setState('active')
    } catch { disconnected() }
  }
  const busy = state === 'connecting' || state === 'active'
  return <div className="sn-voice">
    <Button variant={busy ? 'danger' : 'soft'} icon={busy ? PhoneOff : Mic} onClick={busy ? stop : connect}>{busy ? end : start}</Button>
    <span role="status">{{ idle: 'Live Voice · ChatGPT', active, connecting, failed, incomplete }[state]}</span>
  </div>
}
