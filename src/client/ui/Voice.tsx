import { useEffect, useRef, useState } from 'react'
import { Mic, PhoneOff } from 'lucide-react'
import type { Note, NoteContent } from '../../shared/types.ts'
import { voiceContext } from '../logic/voiceContext.ts'
import { voiceActions, type Review } from '../logic/voiceActions.ts'
import { noteSession } from '../logic/noteSession.ts'
import { startVoice } from '../voiceTransport.ts'
import { useSn } from './context.tsx'
import { Button } from './kit.tsx'

export const messages = {
  pt: ['Conversar por voz', 'Encerrar', 'Conectando…', 'Pode falar', 'Verifique o Live Voice e a permissão do microfone.', 'A fonte está incompleta. Reimporte o conteúdo para conversar.'],
  en: ['Talk about this note', 'End call', 'Connecting…', 'Listening', 'Check Live Voice and microphone access.', 'Source incomplete. Reimport to talk.'],
  es: ['Conversar por voz', 'Finalizar', 'Conectando…', 'Escuchando', 'Revisa Live Voice y el micrófono.', 'Fuente incompleta. Vuelve a importarla.'],
  fr: ['Discuter à voix haute', 'Raccrocher', 'Connexion…', 'À votre écoute', 'Vérifiez Live Voice et le micro.', 'Source incomplète. Réimportez-la.'],
  de: ['Sprachchat starten', 'Beenden', 'Verbinden…', 'Ich höre zu', 'Live Voice und Mikrofonzugriff prüfen.', 'Quelle unvollständig. Bitte erneut importieren.'],
  ru: ['Голосовой чат', 'Завершить', 'Подключение…', 'Слушаю', 'Проверьте Live Voice и микрофон.', 'Неполный источник. Импортируйте заново.'],
  zh: ['语音交流', '结束通话', '连接中…', '请说话', '请检查 Live Voice 和麦克风权限。', '来源不完整，请重新导入。'],
  ja: ['音声で話す', '終了', '接続中…', 'お話しください', 'Live Voice とマイクの権限を確認してください。', 'ソースが不完全です。再度読み込んでください。'],
} as const

export function Voice({ note, content, saved }: { saved: (n: Note) => void; note: Note; content: NoteContent[] }) {
  const { locale, settings, intl, openSession, sessions, voiceApi } = useSn()
  const [start, end, connecting, active, failed, incomplete] = messages[locale]
  const [state, setState] = useState<'idle' | 'connecting' | 'active' | 'failed' | 'incomplete'>('idle')
  const [review, setReview] = useState<Review | null>(null)
  const [notice, setNotice] = useState('')
  const [session, setSession] = useState('')
  const [sid,setSid] = useState('')
  const Panel = voiceApi?.Panel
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
  const {voiceIntent} = useSn()
  useEffect(() => {
    if (voiceIntent.current !== note.id) return
    const timer = setTimeout(() => {
      if (voiceIntent.current === note.id) { voiceIntent.current = null; void connect() }
    }, 0)
    return () => clearTimeout(timer)
  }, [note.id])
  async function connect() {
    if (call.current) return
    let context: string
    try { context = voiceContext(note, content, settings.languageRule === 'auto' ? intl : settings.languageRule) }
    catch { setState('incomplete'); return }
    const controller = new AbortController()
    call.current = controller
    setNotice('')
    setState('connecting')
    const disconnected = () => {
      if (call.current === controller) { stop(); setState('failed') }
    }
    try {
      const agent = await noteSession(sessions,controller.signal,()=>context)
      setSid(agent.sessionId)
      const pt = locale === 'pt'
      const actions = voiceActions(note,controller.signal,pt,n=>{
        context = voiceContext(n,content,settings.languageRule === 'auto' ? intl : settings.languageRule)
        saved(n)
      },setReview,setNotice,setSession, { api:sessions,current:agent.sessionId,ask(text) {
        void agent.ask(text).then(id=>{
          if (!controller.signal.aborted) setNotice((pt ? 'Recebido pelo DSH · ' : 'Accepted by DSH · ') + id.slice(0,8))
        },()=>{ if (!controller.signal.aborted) setNotice(pt ? 'Envio não confirmado.' : 'Delivery unconfirmed.') })
      }})
      const close = await startVoice(agent.sessionId,context,controller.signal,disconnected,actions)
      if (controller.signal.aborted) return close()
      controller.signal.addEventListener('abort', close, { once: true })
      setState('active')
    } catch { disconnected() }
  }
  const busy = state === 'connecting' || state === 'active'
  return <div className="sn-voice">
    <Button variant={busy ? 'danger' : 'soft'} icon={busy ? PhoneOff : Mic} onClick={busy ? stop : connect}>{busy ? end : start}</Button>
    <span role="status">{{ idle: 'Live Voice · ChatGPT', active, connecting, failed, incomplete }[state]}</span>
    {busy && notice && <span role="status">{notice}</span>}
    {review && <><strong style={{overflowWrap:'anywhere'}}>{review.preview}</strong>
      <Button onClick={() => review.decide(true)}>{locale === 'pt' ? 'Confirmar' : 'Confirm'}</Button>
      <Button variant="ghost" onClick={() => review.decide(false)}>{locale === 'pt' ? 'Cancelar' : 'Cancel'}</Button></>}
    {busy && Panel && sid && <div className="sn-voice__panel"><Panel sessionId={sid}/></div>}
    {sid && <Button onClick={()=>openSession(sid)}>{locale==='pt'?'Sessão da nota':'Note session'}</Button>}
    {session && <Button onClick={() => openSession(session)}>{locale === 'pt' ? 'Abrir sessão' : 'Open session'}</Button>}
  </div>
}
