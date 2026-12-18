import type { Note, NoteContent } from '../../shared/types.ts'

// Lista explícita: não enviar relações, caminhos, URLs de mídia nem o histórico do chat.
export function voiceContext(note: Note, content: NoteContent[], language: string): string {
  const sources = note.sources.map(({ id, title, author, media, status }) => {
    const extract = content.find(c => c.sourceId === id)?.extract
    if (!extract || extract.sourceId !== id) throw new Error('incomplete')
    // O importador pode sinalizar corte na origem mesmo com todo o texto salvo disponível.
    const { text, pages, segments, truncated } = extract
    if (truncated && (status !== 'ready' || !text?.trim())) throw new Error('incomplete')
    return { title, author, text, pages, segments, truncated, media: media.map(({ description, transcript }) => ({ description, transcript })) }
  })
  const { title, body, labels, checklist, summary } = note
  return JSON.stringify({ language, title, body, labels, checklist, summary, sources },
    (key, value) => ['svg', 'model', 'usage'].includes(key) ? undefined : value)
}
