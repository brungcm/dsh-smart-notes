# DSH Smart Notes — quick guide

[Português](pt.md) · [简体中文](zh.md) · [Full English README](../README.md)

Install in the DSH web profile. AI features can send necessary note, source, or workspace context to your configured provider. Screenshots and demo material use sample data; this guide makes no claim that an environment, link, release asset, or installation was independently verified.

```sh
dsh plugin --profile web add github:brungcm/dsh-smart-notes
```

![Notes board](board.png)

## Five-minute workflow

1. Open **Smart notes** in the sidebar.
2. Click **Take a note**, type context, paste a public URL, or drop a file.
3. Choose objective, language, length, framework, and model when needed.
4. Wait for **queued**, **reading**, **summarizing**, **ready**.
5. Open the card for the executive summary, citations, extracted content, relations, and tips.

Supported files are PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown, and HTML up to 50 MB. Publicly readable YouTube, X, Instagram, and articles are supported when the source permits access. Failed sources offer **Retry** or **Paste content**.

## Organize and connect

Pin, color, label, add checklists, archive, trash, and search notes. Type `[[` for wikilinks; **Graph** shows backlinks and suggested relations.

![Knowledge graph](graph.png)

**Tips** explains relevance to indexed DSH workspaces and repositories. The index reads selected documentation files and skips `.env*`, `*.pem`, `*.key`, `credentials*`, `id_rsa*`, and equivalent secret patterns.

## Privacy and troubleshooting

Data is stored locally under `$DSH_HOME/smart-notes` by default. Only necessary content goes to selected sources, embedded players, local DSH speech-to-text when available, or the configured LLM provider. Review those providers’ policies and exclude workspaces in Settings before indexing. Use synthetic data for screenshots and fixtures.

No transcript means captions, local transcription, or public access may be unavailable. Scanned PDFs show **no text**; v1 does not OCR. Use **Regenerate** for another summary format.

See the [full English README](../README.md) for limitations, FAQ, development commands, and license.
