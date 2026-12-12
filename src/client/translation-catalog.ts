/** Texts for on-demand translation controls; intentionally separate from UI i18n dictionaries. */
export const TRANSLATION_TEXT: Record<string, { translate: string; translating: string; original: string; error: string }> = {
  en: { translate: 'Translate', translating: 'Translating…', original: 'Original', error: 'Translation failed' },
  pt: { translate: 'Traduzir', translating: 'Traduzindo…', original: 'Original', error: 'Falha na tradução' },
  es: { translate: 'Traducir', translating: 'Traduciendo…', original: 'Original', error: 'Falló la traducción' },
  fr: { translate: 'Traduire', translating: 'Traduction…', original: 'Original', error: 'Échec de la traduction' },
  de: { translate: 'Übersetzen', translating: 'Übersetzen…', original: 'Original', error: 'Übersetzung fehlgeschlagen' },
  zh: { translate: '翻译', translating: '翻译中…', original: '原文', error: '翻译失败' },
  ja: { translate: '翻訳', translating: '翻訳中…', original: '原文', error: '翻訳に失敗しました' },
  ru: { translate: 'Перевести', translating: 'Перевод…', original: 'Оригинал', error: 'Ошибка перевода' },
}
export function translationText(locale: string) { return TRANSLATION_TEXT[String(locale).toLowerCase().split('-')[0]] ?? TRANSLATION_TEXT.en }
