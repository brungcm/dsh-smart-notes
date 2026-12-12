/** Rich fixture data for the harness: every source kind, every framework, a chart, a diagram, a carousel, tips and a graph. */
import type {
  Cite, Graph, ModelCatalog, Note, NoteCard, NoteContent, Project, Relation, Settings, Source, Summary, Tip,
} from '../../src/shared/types.ts'

const now = Date.parse('2026-12-11T11:00:00Z')
const ago = (min: number) => new Date(now - min * 60000).toISOString()
const sha = (n: number) => n.toString(16).padStart(2, '0').repeat(32)
const T = (ms: number, sourceId: string): Cite => ({ sourceId, loc: { kind: 'time', ms } })
const P = (page: number, sourceId: string): Cite => ({ sourceId, loc: { kind: 'page', page } })
const S = (label: string, sourceId: string): Cite => ({ sourceId, loc: { kind: 'section', label } })
const M = (index: number, sourceId: string): Cite => ({ sourceId, loc: { kind: 'media', index } })
const model = { provider: 'claude', model: 'claude-opus-5-5' }
const usage = { inputTokens: 18200, outputTokens: 2400 }

function src(p: Partial<Source> & Pick<Source, 'id' | 'noteId' | 'kind'>): Source {
  return { url: null, file: null, title: null, author: null, siteName: null, publishedAt: null, durationS: null, thumbnail: null, lang: 'en', status: 'ready', statusReason: null,
    transcriptOrigin: null, embed: null, media: [], pasted: false, createdAt: ago(600), ...p }
}
function note(p: Partial<Note> & Pick<Note, 'id' | 'title'>): Note {
  return { body: '', checklist: null, color: 'default', pinned: false, labels: [], archivedAt: null, trashedAt: null, objective: '', length: 'medium', framework: 'auto',
    summaryLang: 'en', model: null, status: 'ready', statusReason: null, createdAt: ago(3000), updatedAt: ago(60), sources: [], summary: null, ...p }
}
function sum(p: Partial<Summary> & Pick<Summary, 'executive' | 'body' | 'framework'>): Summary {
  return { version: 1, lang: 'en', length: 'medium', chosenByAuto: false, objective: null, visuals: [], keywords: [], entities: [], model, usage, createdAt: ago(55), ...p }
}

const DIAGRAM = '<svg viewBox="0 0 640 180" xmlns="http://www.w3.org/2000/svg">' +
  ['Specify', 'Plan', 'Tasks', 'Implement'].map((l, i) =>
    '<g><rect x="' + (12 + i * 158) + '" y="50" width="132" height="64" rx="12" style="fill:' + (i === 3 ? 'var(--sn-accent)' : 'var(--sn-accent-soft)') + ';stroke:none"/>' +
    '<text x="' + (78 + i * 158) + '" y="87" text-anchor="middle" style="fill:' + (i === 3 ? 'var(--sn-surface)' : 'var(--sn-ink)') + ';font-size:15px;font-weight:600">' + l + '</text>' +
    (i < 3 ? '<path d="M' + (146 + i * 158) + ' 82 L' + (168 + i * 158) + ' 82" style="stroke:var(--sn-ink-2);stroke-width:2;fill:none"/>' : '') + '</g>').join('') +
  '<text x="320" y="150" text-anchor="middle" style="fill:var(--sn-ink-2);font-size:13px">Each gate waits for an explicit approval</text></svg>'

// ---------- 1. YouTube, Cornell, chart + diagram, objective ----------
const yt = src({ id: 's-yt', noteId: 'n-yt', kind: 'youtube', url: 'https://www.youtube.com/watch?v=Kx6txsLiUT4', title: 'Everything you need to know about AI agents',
  author: 'TED', siteName: 'YouTube', publishedAt: '2026-10-02T00:00:00Z', durationS: 1385, thumbnail: 'file?sha=' + sha(1), transcriptOrigin: 'manual',
  embed: { provider: 'youtube', id: 'Kx6txsLiUT4', url: 'https://www.youtube.com/watch?v=Kx6txsLiUT4' } })
const ytNote = note({
  id: 'n-yt', title: 'Spec-driven development with AI agents', pinned: true, labels: ['AI', 'Agentic'], framework: 'auto', objective: 'Use this to set up specs for the smart-notes plugin',
  body: 'Watch again before planning. Related to [[n-art|Specification by example]].', sources: [yt], updatedAt: ago(12), length: 'detailed',
  summary: sum({
    framework: 'cornell', chosenByAuto: true, length: 'detailed',
    executive: 'Spec-driven development makes the specification the source of truth: an agent writes code only after a human approves a spec written in testable sentences. The talk shows a four-gate flow (specify, plan, tasks, implement), how EARS keeps requirements measurable, and why every requirement should map to a test before code exists.',
    objective: { relevant: true, note: '', points: [
      { text: 'Write the spec in EARS sentences with one behaviour per ID so each maps to one test.', cites: [T(312000, 's-yt')] },
      { text: 'Stop at each gate and wait for explicit approval before planning or coding.', cites: [T(498000, 's-yt')] },
    ] },
    body: { kind: 'cornell', summary: 'Treat the spec as the contract between people and agents: approve it, plan from it, and trace every requirement to a test.', rows: [
      { cue: 'Why specs first?', notes: [{ text: 'Agents optimise for the prompt they see; a vague prompt yields confident but wrong code.', cites: [T(95000, 's-yt')] }, { text: 'A written spec gives reviewers something to approve before code.', cites: [T(140000, 's-yt')] }] },
      { cue: 'What makes a good requirement?', notes: [{ text: 'One trigger, one response, measurable words only (EARS patterns).', cites: [T(312000, 's-yt')] }] },
      { cue: 'How do gates work?', notes: [{ text: 'Specify → plan → tasks → implement, each ending in an approval.', cites: [T(498000, 's-yt')] }, { text: 'Silence is not approval.', cites: [T(530000, 's-yt')] }] },
    ] },
    visuals: [
      { kind: 'chart', title: 'Defects found per phase in the case study', chartType: 'bar', labels: ['Spec review', 'Plan review', 'Tests', 'Production'], datasets: [{ label: 'Defects', data: [41, 17, 9, 3] }], unit: null, cites: [T(842000, 's-yt')] },
      { kind: 'diagram', title: 'The four gates', diagramType: 'flow', svg: DIAGRAM, alt: 'Specify, Plan, Tasks and Implement in sequence', fallback: { kind: 'list', items: ['Specify', 'Plan', 'Tasks', 'Implement'] }, cites: [T(498000, 's-yt')] },
    ],
    keywords: ['spec', 'EARS', 'agents'],
  }),
})

// ---------- 2. X post with 4 photos, Sentence ----------
const xs = src({ id: 's-x', noteId: 'n-x', kind: 'x', url: 'https://x.com/i/status/894001459754180609', title: 'Thank you Big Two Toyota of Chandler for sponsoring the Perry Pumas', author: '@perrypumas', siteName: 'X',
  publishedAt: '2017-08-06T10:05:00Z', thumbnail: 'file?sha=' + sha(4), embed: { provider: 'x', id: '894001459754180609', url: 'https://x.com/i/status/894001459754180609' },
  media: [4, 5, 2, 3].map((n, i) => ({ kind: 'image' as const, url: 'https://pbs.twimg.com/media/x' + n + '.jpg', sha: sha(n), posterSha: null, width: 1200, height: 900,
    description: ['The football team in jerseys in front of a Toyota dealership under palm trees.', 'Players and staff lined up on the field for a group photo.', 'Players in maroon jerseys eating together in a restaurant.', 'Team members gathered at tables under hanging lights.'][i],
    visibleText: i === 0 ? 'TOYOTA' : null, described: 'yes' as const, transcript: null, transcriptOrigin: null })) })
const xNote = note({ id: 'n-x', title: 'Local sponsorship post, four photos', labels: ['Reading list'], color: 'fog', sources: [xs], updatedAt: ago(40),
  summary: sum({ framework: 'sentence', executive: 'A high-school football team thanks a local car dealer for sponsoring its season, with four photos of the team at the dealership, on the field and at a team meal.',
    body: { kind: 'sentence', lines: [
      { text: 'The Perry Pumas thank Big Two Toyota of Chandler for sponsoring the season.', cites: [M(0, 's-x')] },
      { text: 'The team posed for a group photo at the dealership.', cites: [M(0, 's-x')] },
      { text: 'Players and staff lined up on the field.', cites: [M(1, 's-x')] },
      { text: 'The sponsor hosted a team meal.', cites: [M(2, 's-x'), M(3, 's-x')] },
    ] } }) })

// ---------- 3. Instagram carousel, Boxing ----------
const ig = src({ id: 's-ig', noteId: 'n-ig', kind: 'instagram', url: 'https://www.instagram.com/p/BtOvDOfhvRr/', title: 'Five layout rules for calm interfaces', author: '@calm.ui', siteName: 'Instagram',
  thumbnail: 'file?sha=' + sha(6), embed: { provider: 'instagram', id: 'BtOvDOfhvRr', url: 'https://www.instagram.com/p/BtOvDOfhvRr/' }, lang: 'en',
  media: [6, 7, 8].map((n, i) => ({ kind: 'image' as const, url: 'https://instagram.com/m' + n, sha: sha(n), posterSha: null, width: 1080, height: 1350,
    description: ['Slide with a 12px grid overlay.', 'Before and after of a cluttered toolbar.', 'Palette of one accent and five greys.'][i], visibleText: null, described: 'yes' as const, transcript: null, transcriptOrigin: null })) })
const igNote = note({ id: 'n-ig', title: 'Calm interface rules', labels: ['Design'], color: 'mint', sources: [ig], updatedAt: ago(95),
  summary: sum({ framework: 'boxing', executive: 'A carousel on calm UI: keep one accent colour, inset words by 12 px, and remove borders that do not separate anything.',
    body: { kind: 'boxing', boxes: [
      { label: 'Spacing', points: [{ text: 'Words keep a 12 px inset from every edge.', cites: [M(0, 's-ig')] }] },
      { label: 'Colour', points: [{ text: 'One accent, five inks, status colours only for status.', cites: [M(2, 's-ig')] }] },
      { label: 'Chrome', points: [{ text: 'Drop borders that do not separate.', cites: [M(1, 's-ig')] }, { text: 'Group toolbar actions by task.', cites: [M(1, 's-ig')] }] },
    ] } }) })

// ---------- 4. Article, Outline ----------
const art = src({ id: 's-art', noteId: 'n-art', kind: 'article', url: 'https://martinfowler.com/bliki/SpecificationByExample.html', title: 'Specification by example',
  author: 'Martin Fowler', siteName: 'martinfowler.com', publishedAt: '2024-03-18T00:00:00Z', thumbnail: 'file?sha=' + sha(9) })
const artNote = note({ id: 'n-art', title: 'Specification by example', labels: ['AI', 'Reading list'], sources: [art], updatedAt: ago(180),
  summary: sum({ framework: 'outline', chosenByAuto: true, executive: 'Concrete examples agreed with the business make better specifications than abstract statements, and they double as automated tests.',
    body: { kind: 'outline', items: [
      { text: 'Examples as specification', cites: [S('Introduction', 's-art')], children: [
        { text: 'Concrete cases remove ambiguity', cites: [S('Introduction', 's-art')], children: [] },
        { text: 'Business and developers write them together', cites: [S('Collaboration', 's-art')], children: [] } ] },
      { text: 'Examples as tests', cites: [S('Automation', 's-art')], children: [{ text: 'Executable examples keep the spec current', cites: [S('Automation', 's-art')], children: [] }] },
    ] } }) })

// ---------- 5. PDF, Charting with a line chart ----------
const pdf = src({ id: 's-pdf', noteId: 'n-pdf', kind: 'file', file: { sha: sha(10), name: 'LLM pricing 2026.pdf', mime: 'application/pdf', size: 2_480_000 }, title: 'LLM pricing 2026' })
const pdfNote = note({ id: 'n-pdf', title: 'LLM pricing comparison', labels: ['Work'], color: 'sand', sources: [pdf], updatedAt: ago(300),
  summary: sum({ framework: 'charting', executive: 'Input prices fell by about half in a year for every vendor, while output prices fell less; long-context surcharges remain.',
    body: { kind: 'charting', columns: ['Model tier', 'Input (USD / M)', 'Output (USD / M)', 'Context'], rows: [
      { label: 'Frontier', cells: ['5.00', '25.00', '1M'], cites: [P(3, 's-pdf')] },
      { label: 'Mid', cells: ['1.00', '5.00', '400k'], cites: [P(4, 's-pdf')] },
      { label: 'Small', cells: ['0.10', '0.40', '200k'], cites: [P(4, 's-pdf')] },
    ] },
    visuals: [{ kind: 'chart', title: 'Average input price per quarter', chartType: 'line', labels: ['Q1', 'Q2', 'Q3', 'Q4'], datasets: [{ label: 'Frontier', data: [10, 8, 6, 5] }, { label: 'Mid', data: [2, 1.6, 1.2, 1] }], unit: 'USD', cites: [P(5, 's-pdf')] }] }) })

// ---------- 6. Web page, Mind map ----------
const web = src({ id: 's-web', noteId: 'n-web', kind: 'web', url: 'https://example.org/knowledge-graphs', title: 'Knowledge graphs for personal notes', siteName: 'example.org', lang: 'en' })
const webNote = note({ id: 'n-web', title: 'Personal knowledge graphs', sources: [web], labels: ['AI'], updatedAt: ago(420),
  summary: sum({ framework: 'mindmap', executive: 'Personal knowledge graphs link notes by explicit links and by inferred relations, which helps recall and surfaces forgotten material.',
    body: { kind: 'mindmap', center: 'Personal knowledge graph', branches: [
      { label: 'Links', cites: [], children: [{ label: 'Wikilinks', cites: [] }, { label: 'Backlinks', cites: [] }] },
      { label: 'Relations', cites: [], children: [{ label: 'Inferred by an agent', cites: [] }, { label: 'Rejected stay hidden', cites: [] }] },
      { label: 'Views', cites: [], children: [{ label: 'Graph', cites: [] }, { label: 'Local neighbourhood', cites: [] }] },
      { label: 'Recall', cites: [], children: [{ label: 'Spaced review', cites: [] }] },
      { label: 'Projects', cites: [], children: [{ label: 'Tips', cites: [] }, { label: 'Context packs', cites: [] }] },
    ] } }) })

// ---------- 7. Text note, Zettelkasten ----------
const zNote = note({ id: 'n-z', title: 'Ideas for a reading workflow', labels: ['Work'], color: 'dusk', updatedAt: ago(700),
  body: 'Capture everything in one inbox, then process weekly. Long text so the agent summarizes it. '.repeat(14),
  summary: sum({ framework: 'zettelkasten', executive: 'One inbox, weekly processing and atomic notes linked to each other make reading compound over time.',
    body: { kind: 'zettelkasten', cards: [
      { id: 'z1', title: 'One inbox', text: 'Every link and file lands in one place first.', cites: [{ sourceId: null, loc: { kind: 'body' } }], links: ['z2'] },
      { id: 'z2', title: 'Weekly processing', text: 'Once a week, sort the inbox into notes and projects.', cites: [{ sourceId: null, loc: { kind: 'body' } }], links: ['z1', 'z3'] },
      { id: 'z3', title: 'Atomic notes', text: 'One idea per note, linked to its neighbours.', cites: [{ sourceId: null, loc: { kind: 'body' } }], links: ['z2'] },
    ] } }) })

// ---------- 8..14: statuses, languages, checklist ----------
const shopping = note({ id: 'n-list', title: 'Before the release', pinned: true, color: 'coral', status: 'idle', summary: null, updatedAt: ago(5),
  checklist: [{ id: 'c1', text: 'Record the demo video', done: true }, { id: 'c2', text: 'Screenshots in light and dark', done: false }, { id: 'c3', text: 'Write the README', done: false }] })
const failedIg = src({ id: 's-igf', noteId: 'n-fail', kind: 'instagram', url: 'https://www.instagram.com/p/Chunk8-jurw/', status: 'failed', statusReason: 'login_required',
  embed: { provider: 'instagram', id: 'Chunk8-jurw', url: 'https://www.instagram.com/p/Chunk8-jurw/' } })
const failNote = note({ id: 'n-fail', title: 'Reel about prompt caching', status: 'failed', statusReason: 'login_required', sources: [failedIg], summary: null, updatedAt: ago(25) })
const readingNote = note({ id: 'n-read', title: 'How transformers handle long context', status: 'reading', summary: null, updatedAt: ago(2), labels: ['AI'],
  sources: [src({ id: 's-r', noteId: 'n-read', kind: 'youtube', status: 'reading', url: 'https://www.youtube.com/watch?v=wxD8MaD0xXk', thumbnail: 'file?sha=' + sha(11), embed: { provider: 'youtube', id: 'wxD8MaD0xXk', url: 'https://www.youtube.com/watch?v=wxD8MaD0xXk' } })] })
const queuedNote = note({ id: 'n-queue', title: 'Quarterly planning notes.docx', status: 'queued', summary: null, updatedAt: ago(1),
  sources: [src({ id: 's-q', noteId: 'n-queue', kind: 'file', status: 'pending', file: { sha: sha(12), name: 'Quarterly planning notes.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 88000 } })] })
const heldNote = note({ id: 'n-held', title: 'Long podcast on retrieval', status: 'held', statusReason: 'token_cap', summary: null, updatedAt: ago(30),
  sources: [src({ id: 's-h', noteId: 'n-held', kind: 'web', url: 'https://podcasts.example.com/retrieval' })] })
const zhNote = note({ id: 'n-zh', title: '智能笔记的设计原则', labels: ['Design'], summaryLang: 'zh-CN', updatedAt: ago(900), body: '把所有链接放在一个地方，然后每周整理一次。',
  sources: [src({ id: 's-zh', noteId: 'n-zh', kind: 'article', url: 'https://sspai.com/post/12345', title: '智能笔记的设计原则', lang: 'zh', siteName: 'sspai.com' })],
  summary: sum({ framework: 'sentence', lang: 'zh-CN', executive: '好的笔记工具应当让收集变得简单，并通过链接让知识互相连接。', body: { kind: 'sentence', lines: [{ text: '收集要快，整理要慢。', cites: [S('第一部分', 's-zh')] }, { text: '每条笔记只写一个想法。', cites: [S('第二部分', 's-zh')] }] } }) })
const arNote = note({ id: 'n-ar', title: 'ملاحظات عن التصميم الهادئ', summaryLang: 'ar', status: 'idle', summary: null, updatedAt: ago(1200), body: 'التصميم الهادئ يعني لونا واحدا للتمييز ومسافات واسعة بين العناصر.' })
const summarizingNote = note({ id: 'n-sum', title: 'Agentic workflows survey', status: 'summarizing', summary: null, updatedAt: ago(3), color: 'storm',
  sources: [src({ id: 's-s', noteId: 'n-sum', kind: 'article', url: 'https://arxiv.org/abs/2601.00001', title: 'A survey of agentic workflows', thumbnail: 'file?sha=' + sha(13) })] })
const archived = note({ id: 'n-arch', title: 'Old conference notes', archivedAt: ago(5000), status: 'idle', body: 'Talks worth rewatching.', updatedAt: ago(5000) })
const trashed = note({ id: 'n-trash', title: 'Duplicate of chip market', trashedAt: ago(2000), status: 'idle', body: 'duplicate', updatedAt: ago(2000) })

export const NOTES: Note[] = [ytNote, xNote, igNote, artNote, pdfNote, webNote, zNote, shopping, failNote, readingNote, queuedNote, heldNote, zhNote, arNote, summarizingNote, archived, trashed]

export function toCard(n: Note): NoteCard {
  const s = n.summary
  const text = s ? s.executive : n.body
  return { id: n.id, title: n.title, excerpt: text.slice(0, 280), color: n.color, pinned: n.pinned, labels: n.labels, status: n.status, statusReason: n.statusReason,
    kinds: n.sources.map((x) => x.kind), thumbnail: n.sources.find((x) => x.thumbnail)?.thumbnail ?? null, checklist: n.checklist,
    archivedAt: n.archivedAt, trashedAt: n.trashedAt, updatedAt: n.updatedAt, createdAt: n.createdAt }
}

const lines = ['Today we talk about writing specs before code.', 'Agents optimise for the prompt they see.', 'So a vague prompt yields confident but wrong code.',
  'The fix is a written spec that a person approves.', 'We use EARS: one trigger, one response.', 'Each requirement maps to one test.', 'Then we plan, list tasks and implement.',
  'Every gate ends with an explicit approval.', 'Silence is not approval.', 'In the case study, most defects were found in spec review.']
export const CONTENT: Record<string, NoteContent[]> = {
  'n-yt': [{ sourceId: 's-yt', extract: { sourceId: 's-yt', text: '', pages: null, truncated: false, segments: lines.map((text, i) => ({ startMs: i * 95000 + 4000, endMs: i * 95000 + 90000, text })) } }],
  'n-pdf': [{ sourceId: 's-pdf', extract: { sourceId: 's-pdf', text: '', segments: null, truncated: false, pages: [
    { page: 1, text: 'LLM pricing 2026 — an overview of list prices across vendors.', noText: false }, { page: 2, text: '', noText: true },
    { page: 3, text: 'Frontier models: 5.00 USD per million input tokens, 25.00 output.', noText: false }, { page: 4, text: 'Mid tier: 1.00 / 5.00. Small: 0.10 / 0.40.', noText: false }] } }],
  'n-art': [{ sourceId: 's-art', extract: { sourceId: 's-art', text: 'Specification by example is a way of writing requirements as concrete examples that business people and developers agree on. '.repeat(6), pages: null, segments: null, truncated: false } }],
}

export const RELATIONS: Record<string, Relation[]> = {
  'n-yt': [
    { noteId: 'n-yt', otherId: 'n-art', otherTitle: 'Specification by example', score: 88, reason: 'Both argue that concrete, testable statements should come before code.', origin: 'agent' },
    { noteId: 'n-yt', otherId: 'n-z', otherTitle: 'Ideas for a reading workflow', score: 64, reason: 'Both describe gated, step-by-step processes with explicit review points.', origin: 'agent' },
    { noteId: 'n-yt', otherId: 'n-art', otherTitle: 'Specification by example', score: 100, reason: '', origin: 'link' },
    { noteId: 'n-yt', otherId: 'n-web', otherTitle: 'Personal knowledge graphs', score: 0, reason: '', origin: 'backlink' },
  ],
}

export const TIPS: Tip[] = [
  { id: 't1', noteId: 'n-yt', noteTitle: ytNote.title, projectId: 'p-sn', projectName: 'dsh-smart-notes', projectPath: '~/.dsh/local-plugins/dsh-smart-notes', score: 91,
    why: 'The project already writes EARS specs with gates; the talk shows how to trace each requirement to a test before code.', how: 'Add the test name to each row of the traceability matrix before starting a task.', createdAt: ago(50), readAt: null, verdict: null },
  { id: 't2', noteId: 'n-pdf', noteTitle: pdfNote.title, projectId: 'p-aom', projectName: 'aom', projectPath: '/Users/brunogcmartins/environment/cit/aom', score: 78,
    why: 'The agent orchestrator picks models per task; the price table shows where a mid-tier model saves most.', how: 'Route summarisation steps to the mid tier and keep the frontier model for planning.', createdAt: ago(200), readAt: null, verdict: null },
  { id: 't3', noteId: 'n-ig', noteTitle: igNote.title, projectId: 'p-sn', projectName: 'dsh-smart-notes', projectPath: '~/.dsh/local-plugins/dsh-smart-notes', score: 72,
    why: 'The plugin follows the stageshow rules; these slides restate the spacing and colour rules.', how: 'Check the board screenshots against the 12 px inset rule.', createdAt: ago(1500), readAt: ago(1400), verdict: 'useful' },
]

export const GRAPH: Graph = {
  nodes: NOTES.filter((n) => !n.archivedAt && !n.trashedAt).map((n) => ({ id: n.id, title: n.title, kinds: n.sources.map((s) => s.kind), labels: n.labels,
    projectIds: n.id === 'n-yt' || n.id === 'n-ig' ? ['p-sn'] : n.id === 'n-pdf' ? ['p-aom'] : [], color: n.color })),
  edges: [
    { a: 'n-yt', b: 'n-art', origin: 'link', score: null, reason: null }, { a: 'n-yt', b: 'n-art', origin: 'agent', score: 88, reason: 'testable statements' },
    { a: 'n-yt', b: 'n-z', origin: 'agent', score: 64, reason: 'gated process' }, { a: 'n-web', b: 'n-yt', origin: 'link', score: null, reason: null },
    { a: 'n-web', b: 'n-z', origin: 'agent', score: 70, reason: 'linking notes' }, { a: 'n-ig', b: 'n-zh', origin: 'agent', score: 66, reason: 'design principles' },
    { a: 'n-pdf', b: 'n-sum', origin: 'agent', score: 61, reason: 'LLM usage' }, { a: 'n-x', b: 'n-pdf', origin: 'agent', score: 62, reason: 'market numbers' },
    { a: 'n-read', b: 'n-sum', origin: 'agent', score: 75, reason: 'LLM internals' }, { a: 'n-list', b: 'n-z', origin: 'link', score: null, reason: null },
  ],
}

export const PROJECTS: { workspaces: { id: string; title: string; path: string; excluded: boolean }[]; projects: Project[] } = {
  workspaces: [
    { id: 'w-agentic', title: 'agentic', path: '/Users/brunogcmartins/environment/cit/agentic', excluded: false },
    { id: 'w-aom', title: 'aom', path: '/Users/brunogcmartins/environment/cit/aom', excluded: false },
    { id: 'w-bur', title: 'burberry', path: '/Users/brunogcmartins/environment/cit/burberry', excluded: true },
  ],
  projects: [
    { id: 'p-sn', workspaceId: 'w-agentic', workspaceTitle: 'agentic', path: '~/.dsh/local-plugins/dsh-smart-notes', name: 'dsh-smart-notes', kind: 'repo',
      card: { purpose: 'Keep-style notes for DSH with LLM summaries, relations and project tips.', stack: ['TypeScript', 'React'], goals: [], keywords: [] }, filesRead: ['README.md', 'package.json', 'specs/001-smart-notes/spec.md'], scannedAt: ago(90) },
    { id: 'p-aom', workspaceId: 'w-aom', workspaceTitle: 'aom', path: '/Users/brunogcmartins/environment/cit/aom', name: 'aom', kind: 'workspace',
      card: { purpose: 'Agent orchestration manager.', stack: ['Python'], goals: [], keywords: [] }, filesRead: ['README.md', 'pyproject.toml', 'AGENTS.md'], scannedAt: ago(600) },
  ],
}

export const SETTINGS: Settings = { defaultLength: 'medium', defaultFramework: 'auto', languageRule: 'auto', excludedWorkspaces: ['w-bur'], defaultModel: null, dailyTokenCap: 400000 }
export const MODELS: ModelCatalog = { dshDefault: { provider: 'claude', model: 'claude-opus-5-5' }, groups: [
  { id: 'claude', name: 'Claude', models: [{ provider: 'claude', model: 'claude-opus-5-5', name: 'Claude Opus 5.5', vision: true }, { provider: 'claude', model: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', vision: true }, { provider: 'claude', model: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', vision: true }] },
  { id: 'codex', name: 'Codex', models: [{ provider: 'codex', model: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', vision: true }, { provider: 'codex', model: 'gpt-6-luna', name: 'GPT-6 Luna', vision: true }] },
] }