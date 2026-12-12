# DSH Smart Notes · 0.1.0 — 2026-12-12

First public release for DeepSeek Harness. Save a reference, annotate it, then use a wikilink to connect it to a project decision. Explore the graph to retrace that decision later.

## Install from [npm](https://www.npmjs.com/package/dsh-smart-notes)

```sh
dsh plugin --profile web add dsh-smart-notes
dsh plugin --profile web list
```

Alternatively, use `github:brungcm/dsh-smart-notes` for the default branch. For the archived build, download the packaged tarball and verify SHA256SUMS.

## Included

- Note board, search, checklists, labels, links and graph navigation.
- Article, video, social post and document readers; AI summaries and project suggestions through DSH.
- English, Portuguese and Simplified Chinese guides. MIT license.

## Verification and limits

npm and GitHub installation, listing and host module import checked on an isolated web profile with DSH CLI 0.2.2-rc.5. Local tests: 225 automated checks and 41 browser checks in the UI harness. Public web, YouTube captions, X and Instagram readers returned content in spot checks. Availability depends on each site. Live AI, speech recognition and a complete signed-in DSH session were not tested. AI features may send content and project context to the configured provider.
