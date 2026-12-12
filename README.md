# DSH Smart Notes

[Português](docs/pt.md) · [简体中文](docs/zh.md) · [MIT](LICENSE)

**From source to a note that explains a project decision.** DSH Smart Notes is a local-first smart-notes plugin for the DeepSeek Harness Web GUI. It keeps sources with notes, produces configurable summaries, and connects ideas to projects.

![DSH Smart Notes](docs/banner.png)

> Screenshots use sample notes. [Release notes and verification limits](https://github.com/brungcm/dsh-smart-notes/releases/tag/v0.1.0) · [Install](#installation)

### Interface captures

![Notes board](docs/board.png)

![Knowledge graph](docs/graph.png)

![Mobile view](docs/mobile.png)

## What it does

- Capture typed notes, public HTTP(S) links, and files.
- Read YouTube, X, Instagram, articles, and generic pages when publicly accessible.
- Extract PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown, and HTML files up to 50 MB.
- Generate executive and structured summaries with an objective, language, length, framework, and selected model.
- Preserve evidence such as timestamps, pages, sections, and paragraphs when available.
- Organize notes with pinning, colors, labels, checklists, archive, trash, and accent-insensitive search.
- Create wikilinks with `[[...]]`, backlinks, suggested relations, a graph, and project tips.
- Export a self-contained HTML document.

## Voice and language

Choose **Plugin language** in Settings to use an available UI translation and set the default generation language. Auto follows DSH for the interface. Use **Translate** on an existing summary or tip to request a temporary translation from the configured model without overwriting the original.

With the compatible Live Voice plugin enabled and ChatGPT connected, open a note and choose **Talk about this note**. This sends its text, summary and extracted source material to Live Voice/ChatGPT. Wait for the listening indicator before speaking. Incomplete extractions block the call. End it explicitly or leave the note.

Live Voice is optional. Its compatible client and host, a connected account and the DSH session API enable the microphone in the card footer, the note button and the native transcript. Each call creates a dedicated DSH session. The first question carries the note context and extracted sources to the session; accepted prompts are distinct from final answers. To forward just a message to another accessible session, say “Envie revisar preço para a sessão [ID]” and confirm. Try “Adicione à nota: revisar preço”, “Troque preço por valor” or “Abra uma nova sessão no IGOS para implementar o checklist”. Review the preview before saying “Confirmo” or “Cancelar”. Session handoff sends the saved note or selected body text, not the entire call.

## Five-minute workflow

1. Open **Smart notes** in the DSH sidebar.
2. Select **Take a note**, then enter optional title and context.
3. Paste a URL or drop a file. Choose options when needed.
4. Wait for **queued → reading → summarizing → ready**.
5. Open the card to inspect the summary, sources, extracted content, relations, and tips.

A note saves after a typing pause. Text without a source can also be summarized when it contains at least 150 words. Repeated links show the existing note; **Add anyway** creates a deliberate duplicate. Each note accepts up to 10 sources.

## Sources and limitations

Source readers depend on public availability and site behavior. YouTube tries available captions and local transcription. X and Instagram readers handle publicly accessible text and media; long X posts can be incomplete without authorized host configuration (`DSH_SMART_NOTES_X_BEARER`). Failed sources offer **Retry** or **Paste content**. Scanned PDFs show **no text**; v1 does not perform OCR.

The executive summary is limited to 80 words. **Regenerate** applies updated options. Rejected suggested relations are not suggested again. The project index reads README, AGENTS.md, CLAUDE.md, manifests, and `specs/*/spec.md`, to three levels and up to 64 KB per project.

## Privacy and security

- SQLite, files, and images are stored locally under `$DSH_HOME/smart-notes` by default.
- Content can be sent to the selected source, embedded player, or configured LLM provider when required by the operation; review those providers’ policies.
- Local speech-to-text uses the DSH service when available.
- The project index skips `.env*`, `*.pem`, `*.key`, `credentials*`, `id_rsa*`, and equivalent secret patterns.
- Exclude workspaces in Settings before indexing them. Use synthetic data in screenshots and fixtures.
- Do not put credentials, tokens, or unnecessary personal data in notes, issues, or Git.

## Installation

In **Plugins → Add plugin**, enter `dsh-smart-notes` ([npm](https://www.npmjs.com/package/dsh-smart-notes)). For the GitHub default branch, enter `github:brungcm/dsh-smart-notes` instead. To install from npm in a terminal:

```sh
dsh plugin --profile web add dsh-smart-notes
dsh plugin --profile web list
```

Review permissions and follow your profile’s reload guidance. Effective availability depends on the local DSH environment.

Requirements: DSH 0.2.2 or newer with Web GUI and Node.js 24 or newer. `yt-dlp` and `ffmpeg` are optional. The repository includes compiled `lib/` artifacts for the packaged plugin.

## Development

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
```

Fixtures are local and do not require network access. For issues, include DSH version, operating system, minimal steps, expected result, and observed result using fictional examples.

## FAQ

**Does it send notes to the cloud?** Storage is local by default. Summaries, relations, tips, and source processing can send necessary text, images, or project context to the configured model or source.

**Does it work without an LLM?** Saving, searching, organizing, and wikilinks work; automatic reading and summaries depend on available providers.

**Why is there no transcript?** Captions, local transcription, or public access may be unavailable. The card explains the failure and accepts pasted content.

**Where is evidence shown?** Each cited point uses the finest location supplied by the source, such as timestamp, page, section, or paragraph.

## License

MIT. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
