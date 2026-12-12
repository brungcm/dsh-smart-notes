import type { Note, NoteContent } from '../../shared/types.ts'

// Lista explícita: não enviar relações, caminhos, URLs de mídia nem o histórico do chat.
export function voiceContext(note: Note, content: NoteContent[], language: string): string {
  const sources = note.sources.map(({ id, title, author, media }) => {
    const extract = content.find(c => c.sourceId === id)?.extract
    if (!extract || extract.truncated || extract.sourceId !== id) throw new Error('incomplete')
    const { text, pages, segments } = extract
    return { title, author, text, pages, segments, media: media.map(({ description, transcript }) => ({ description, transcript })) }
  })
  const { title, body, labels, checklist, summary } = note
  return JSON.stringify({ language, title, body, labels, checklist, summary, sources },
    (key, value) => ['svg', 'model', 'usage'].includes(key) ? undefined : value)
}
