/** AI module (src/host/contracts.ts AiModule): LLM client, SummaryAgent, image description, SVG sanitizer. */
import type { AiModule } from '../contracts.ts'
import { createLlmClient } from './llm.ts'
import { summarizeNote } from './summarize.ts'
import { describeImage } from './vision.ts'
import { sanitizeSvg } from './svg.ts'

export { createLlmClient, summarizeNote, describeImage, sanitizeSvg }
export { FRAMEWORK_DEFINITIONS, AUTO_RULES } from './prompts.ts'

export const ai: AiModule = { createLlmClient, summarizeNote, describeImage, sanitizeSvg }
