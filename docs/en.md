# DSH Smart Notes — quick guide

Install in the DSH web profile. AI features may send note and workspace context to your configured provider. Screenshots use sample data.

```sh
dsh plugin --profile web add github:brungcm/dsh-smart-notes
```

Local-first notes for the DeepSeek Harness Web GUI. Add text, public links or common documents; receive cited summaries and project connections.

![Notes board](board.png)

## Five-minute workflow

1. Open **Smart notes** in the sidebar.
2. Click **Take a note**, type context, paste a URL or drop a file.
3. Choose objective, language, length, framework and model when needed.
4. Wait for **queued**, **reading**, **summarizing**, **ready**.
5. Open the card for the executive summary, citations, extracted content and tips.

Supported files: PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown and HTML up to 50 MB. Publicly readable YouTube, X, Instagram and articles are supported. Failed sources offer **Retry** or **Paste content**.

## Organize and connect

Pin, color, label, checklist, archive and search. Type [[ for wikilinks; **Graph** shows backlinks and suggested relations.

![Knowledge graph](graph.png)

**Tips** explains relevance to indexed DSH workspaces and repositories. Documentation files are read; secret patterns such as .env*, *.pem, credentials* and id_rsa* are skipped.

## Privacy and troubleshooting

Data stays in $DSH_HOME/smart-notes. Only selected sources/players and the chosen LLM provider receive necessary content. Local speech-to-text is used when available. Exclude workspaces in Settings and use synthetic data for screenshots.

No transcript means captions may be unavailable, local transcription may be disabled or login may be required. Scanned PDFs show no text; v1 does not OCR. Use **Regenerate** for another summary format.

See the [Portuguese README](../README.md) for the full FAQ.
