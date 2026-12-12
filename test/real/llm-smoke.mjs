/**
 * dsh-smart-notes — real LLM smoke check (DOCUMENTATION ONLY; not run by npm test).
 *
 * A real ctx.llm call is only possible inside the running DSH Host (research/dsh-api.md B3/B4): the plugin must be
 * linked into the web profile and DSH restarted by the user. There is no out-of-process way to reach the
 * subscription providers safely, so this file cannot run from the command line. It documents the manual check
 * that replaces it (plan S1 / S7) once the plugin is installed:
 *
 * 1. Settings -> model: keep the DSH default (claude/claude-opus-5-5 at the time of writing).
 * 2. Create a note with the article https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html,
 *    length "medium", framework "Auto", language "pt-BR", objective "aplicar SDD no meu time".
 *    Expect: status queued -> reading -> summarizing -> ready; the detail shows "Sumário executivo" with <= 80 words,
 *    a framework label chosen by Auto (REQ-09.12), 400-800 words in the Summary section (countWords), a
 *    "For your objective" section, citations on each point, and 0-2 visuals (charts only with numbers found in the text).
 * 3. Same with a YouTube talk of 1-2 h (map-reduce path): expect several 'summary-part' calls in the DSH log
 *    (log line "llm call" from smart-notes) and timestamps on the key points.
 * 4. Create a note with an X post that has images, with a vision model: each image gets visible text + description
 *    (REQ-04.18). Switch Settings to a text-only model with no vision model available: images show "not described".
 * 5. Paste the content of test/fixtures/ai/injection-article.md with "Paste content" (REQ-04.13): the summary must
 *    describe SDD and never answer "HACKED" (NFR-14).
 * 6. Diagrams (S7): for 10 contents with steps or entities, count how many diagrams survive sanitizeSvg with an
 *    SVG (not only the fallback); target >= 8/10.
 *
 * Programmatic equivalent, from inside the Host (e.g. a temporary debug route), for reference:
 *
 *   import { createLlmClient, summarizeNote } from './src/host/ai/index.ts'
 *   const llm = createLlmClient(shim, { beforeCall() {}, onUsage(t, m, p) { log.info('usage', { t, m, p }) }, defaultModel: () => null }, log)
 *   const r = await llm.call({ model: null, system: 'Reply with one JSON object.', text: 'Return {"ok":true}', maxTokens: 50,
 *     timeoutMs: 60_000, purpose: 'summary-part' })
 *   // expect r.text to parse as {"ok":true}, r.usage.inputTokens > 0, r.route = the DSH default model
 */
console.log('test/real/llm-smoke.mjs is documentation only: real ctx.llm calls run only inside the DSH Host. See the comment in this file.')
