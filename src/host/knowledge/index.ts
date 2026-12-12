/**
 * Knowledge module (src/host/contracts.ts KnowledgeModule): note relations, project index, project cards, tips.
 * Spec: REQ-10.1-10.3, REQ-11.1-11.7, NFR-14. See scan.ts for the project-detection rule.
 */
import type { KnowledgeModule } from '../contracts.ts'
import { relateNote } from './relations.ts'
import { scanProjects, type ScanConfig } from './scan.ts'
import { buildProjectCard } from './card.ts'
import { scoreTips } from './tips.ts'

/** Factory with overridable scan limits (tests); the default export uses the production limits. */
export function createKnowledge(scan: Partial<ScanConfig> = {}): KnowledgeModule {
  return {
    relateNote: (note, candidates, llm, opts) => relateNote(note, candidates, llm, opts),
    scanProjects: (workspaces, excluded, opts) => scanProjects(workspaces, excluded, opts, scan),
    buildProjectCard: (p, llm, opts) => buildProjectCard(p, llm, opts),
    scoreTips: (note, projects, llm, opts) => scoreTips(note, projects, llm, opts),
  }
}

export const knowledge: KnowledgeModule = createKnowledge()
export { relateNote, scanProjects, buildProjectCard, scoreTips }
export { isSecretName, isSecretPath, reducePackageJson } from './scan.ts'
export { extractJson } from './json.ts'
