export type VoiceCommand =
  | { kind: 'append'; text: string }
  | { kind: 'replace'; before: string; text: string }
  | { kind: 'session'; project: string; task: string; existing?:boolean }
  | { kind: 'confirm' }
  | { kind: 'cancel' }

const terminalPunctuation = /[\s.,;:!?。！？、]+$/u
const edgeQuotes = /^[\s"'“”‘’]+|[\s"'“”‘’]+$/gu

function clean(value: string): string {
  return value.replace(edgeQuotes, '').replace(terminalPunctuation, '').trim()
}

function normalized(value: string): string {
  return value.normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').trim()
}

function isQuestion(value: string): boolean {
  if (/[?？]/u.test(value)) return true
  return /^(?:o que|como|qual|quais|quando|onde|quem|por que|porque|será que|pode|posso|devo|what|how|which|when|where|who|why|can|could|should|is|are|do|does|will)\b/iu.test(value)
}

/** Parse only explicit, deterministic voice commands in Portuguese or English. */
export function parseCommand(text: string): VoiceCommand | null {
  if (typeof text !== 'string') return null
  const input = normalized(text).replace(/\s+/gu, ' ').trim()
  if (!input) return null

  const bare = clean(input).toLocaleLowerCase('pt-BR')
  if (/^(?:confirmar|confirmo|pode salvar|pode enviar|confirm|i confirm|you can save|you can send)$/iu.test(bare)) {
    return { kind: 'confirm' }
  }
  if (/^(?:cancelar|cancelo|cancel|stop)$/iu.test(bare)) return { kind: 'cancel' }
  if (isQuestion(input)) return null

  const append = input.match(/^(?:anexar|acrescentar|adicionar|adicione|append|add)(?:\s+(?:à|a|na|na\s+)?\s*(?:nota|o texto|texto|this|the text))?\s*[:：-]?\s+(.+)$/iu)
  if (append) {
    const value = clean(append[1])
    return value ? { kind: 'append', text: value } : null
  }

  const replace = input.match(/^(?:substituir|trocar|troque|replace)\s+(.+?)\s+(?:por|por o|with)\s+(.+)$/iu)
  if (replace) {
    const before = clean(replace[1])
    const value = clean(replace[2])
    return before && value ? { kind: 'replace', before, text: value } : null
  }

  const forward = input.match(/^(?:envie|enviar|mande|send)\s+(.+?)\s+(?:para a sess[aã]o|to session)\s+(.+)$/iu)
  if (forward) return {kind:'session',project:clean(forward[2]),task:forward[1],existing:true}
  const session = input.match(/^(?:abr(?:ir|a)\s+(?:uma\s+)?(?:nova\s+)?sess[aã]o\s+(?:no|em|in)(?:\s+projeto)?|open\s+(?:a\s+)?session\s+in\s+project)\s+(.+?)\s+(?:para(?:\s+(?:a\s+)?tarefa)?|for\s+(?:the\s+)?task)\s+(.+)$/iu)
  if (session) {
    const project = clean(session[1])
    const task = clean(session[2])
    return project && task ? { kind: 'session', project, task } : null
  }

  return null
}
