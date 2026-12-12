/** Tunables of the readers module. Tests may change values in place (no network, short timeouts). */
export const readerConfig = {
  timeouts: {
    page: 120_000,      // NFR-08: web pages, posts and files: 2 min per source
    file: 120_000,
    video: 600_000,     // NFR-08: videos up to 2 h: 10 min
    request: 30_000,    // one HTTP request
    tool: 300_000,      // one yt-dlp / ffmpeg run that is not audio extraction
  },
  maxHtmlBytes: 8 * 1024 * 1024,
  maxJsonBytes: 8 * 1024 * 1024,
  maxCaptionBytes: 16 * 1024 * 1024,
  maxFileBytes: 50 * 1024 * 1024,   // REQ-03.5
  maxTextChars: 500_000,            // per source; longer text is cut and marked truncated
  maxSegments: 20_000,
  maxPages: 2_000,
  maxMediaPerPost: 20,
  maxLocalSttSeconds: 2 * 3600,     // NFR-08 covers videos up to 2 h
  maxSheetRows: 1_000,
  maxSheetCols: 50,
  maxSheets: 50,
  /** 'auto' = worker thread when the worker file exists, else in-process. Tests can force 'in-process'. */
  fileParsing: 'auto' as 'auto' | 'worker' | 'in-process',
}

export const UA = {
  /** Articles, X, YouTube web: a current desktop Chrome string. */
  browser: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  /** Instagram embed and CDN: MUST NOT look like a browser (browser UAs get the login-wall shell from Node). */
  product: 'Mozilla/5.0 (compatible; dsh-smart-notes/0.1)',
}
