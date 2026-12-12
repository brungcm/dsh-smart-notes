# Third-party notices

Bundled into lib/: @mozilla/readability (Apache-2.0), linkedom (ISC), franc-min (MIT), pdfjs-dist (Apache-2.0), mammoth (BSD-2-Clause),
jszip (MIT or GPL-3.0, used under MIT), SheetJS xlsx 0.20.3 (Apache-2.0), chart.js (MIT), d3-force (ISC), lucide-react (ISC).

## diagram-design

# Third-party notice: diagram-design

The diagram style guidance in `src/host/ai/prompts.ts` (`DIAGRAM_STYLE`) is a compact distillation of the design
rules of **diagram-design** by Cathryn Lavery — https://github.com/cathrynlavery/diagram-design
(`skills/diagram-design/SKILL.md` §1, §4–§7 and `references/style-guide.md`, version 2.6, read on 2026-12-11):
editorial look, "the highest-quality move is usually deletion", 1–2 focal accents, borders instead of shadows,
orthogonal connectors with masked labels, a 4px grid and a complexity budget of 9 nodes / 12 connectors.
The colour tokens were mapped onto this plugin's theme variables (`--sn-ink`, `--sn-ink-2`, `--sn-accent`,
`--sn-accent-soft`, `--sn-surface`, `--sn-line`). No source files of diagram-design are copied into this plugin.

## License

MIT License

Copyright (c) 2025 Cathryn Lavery

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
