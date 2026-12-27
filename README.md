# CodeFrame

A minimal, pure-black, client-side web application that renders any uploaded **photo (up to 8 MB)** or **video (up to 200 MB)** as live running code output using structured variables, numeric values, hex literals, and expressions.

## Live Website

https://legit25.github.io/codeframe/

## Features

- **Minimal Interface:** Pure black UI with two primary actions — **Upload Photo** and **Upload Video**.
- **Realistic Live Code Output:** Renders images line-by-line and videos frame-by-frame using randomized code statements (`let`, `const`, `for`, `if`, variables, numbers, hex values, and operators) instead of single repeated letters.
- **Strict File Limits:**
  - **Images:** Maximum **8 MB** (`JPG`, `PNG`, `WebP`, `GIF`, `BMP`, `AVIF`)
  - **Videos:** Maximum **200 MB** (`MP4`, `WebM`, `MOV`, `OGG`)
- **Zero Retention & Client-Side Processing:**
  - No files are uploaded to any server (zero backend load).
  - No `localStorage`, no `sessionStorage`, no cookies, no `IndexedDB`, and no cache.
  - Strict `no-store` / `no-cache` HTTP meta headers.
  - Original image ObjectURLs are revoked immediately after sampling.
  - Video ObjectURLs are revoked automatically once playback completes.
  - All buffers, typed arrays, canvases, and media references are zeroed and cleared on **Clear & Delete** or automatically when leaving/closing the page.

## License

MIT License
