# Third-party licences

PDF Beast is MIT-licensed. This file lists what the installers contain. Audited 2026-11-26 from `package-lock.json` and `cargo metadata`.

**Result: no GPL, AGPL or proprietary components are bundled.** Every licence below allows free redistribution in Windows, macOS and Linux installers, including commercial use.

## Main components

| Component | Licence | Used for |
| --- | --- | --- |
| Tauri 2, tao, wry | Apache-2.0 / MIT | Desktop shell and webview |
| pdf.js (`pdfjs-dist` 4.10.38) | Apache-2.0 | Rendering, text extraction, search |
| pdf-lib 1.17.1 | MIT | Page operations |
| pako (inside pdf-lib) | MIT AND Zlib | Compression |
| lopdf 0.38 | MIT | Native PDF parsing for compression |
| image 0.25, zune-jpeg | MIT / Apache-2.0 / Zlib | Image decoding and JPEG encoding |
| rayon | MIT / Apache-2.0 | Multithreading |
| React 18 | MIT | Interface |
| lucide-react | ISC | Icons |
| IBM Plex Sans (`@fontsource/ibm-plex-sans`) | SIL OFL 1.1 | Interface font |
| pdf.js standard fonts and CMaps | Apache-2.0 / OFL / BSD-style (Adobe CMaps) | Offline rendering of documents without embedded fonts |

## MPL-2.0 components

A few Rust crates used by the webview layer (`cssparser`, `cssparser-macros`, `dtoa-short`, `option-ext`, `selectors`) are MPL-2.0. MPL-2.0 is file-level copyleft: it allows shipping in a binary as long as the source of those files stays available, which it does on crates.io. PDF Beast does not modify them.

## Rust crate licence summary (desktop build)

| Licence expression | Crates |
| --- | --- |
| MIT OR Apache-2.0 | 229 |
| MIT | 129 |
| Apache-2.0 OR MIT | 53 |
| Unicode-3.0 | 18 |
| Zlib OR Apache-2.0 OR MIT | 17 |
| MIT/Apache-2.0 | 16 |
| Unlicense OR MIT | 15 |
| MPL-2.0 | 7 |
| Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | 5 |
| Apache-2.0/MIT | 4 |
| MIT OR Apache-2.0 OR Zlib | 4 |
| (MIT OR Apache-2.0) AND Unicode-3.0 | 3 |
| BSD-3-Clause | 2 |
| Zlib | 2 |
| MIT OR Zlib OR Apache-2.0 | 2 |
| BSD-3-Clause OR Apache-2.0 | 2 |
| BSD-3-Clause OR MIT OR Apache-2.0 | 2 |
| MIT OR Apache-2.0 OR LGPL-2.1-or-later | 2 |
| Unlicense/MIT | 2 |
| Apache-2.0 | 2 |
| BSD-2-Clause OR Apache-2.0 OR MIT | 2 |
| 0BSD OR MIT OR Apache-2.0 | 1 |
| BSD-3-Clause AND MIT | 1 |
| BSD-3-Clause/MIT | 1 |
| Apache-2.0 AND MIT | 1 |
| CC0-1.0 OR MIT-0 OR Apache-2.0 | 1 |
| (Apache-2.0 OR MIT) AND BSD-3-Clause | 1 |
| Apache-2.0 / MIT | 1 |
| ISC | 1 |
| Apache-2.0 WITH LLVM-exception | 1 |

## npm packages shipped in the interface

| Licence | Packages |
| --- | --- |
| OFL-1.1 | @fontsource/ibm-plex-sans@5.3.0 |
| Apache-2.0 OR MIT | @tauri-apps/api@2.12.5 |
| MIT OR Apache-2.0 | @tauri-apps/plugin-dialog@2.8.4, @tauri-apps/plugin-opener@2.7.3 |
| ISC | lucide-react@0.460.0 |
| (MIT AND Zlib) | pako@1.0.11 |
| Apache-2.0 | pdfjs-dist@4.10.38 |
| 0BSD | tslib@1.14.1 |

`@napi-rs/canvas` appears in the lock file as an optional dependency of pdf.js for Node.js only. It is not part of the app bundle.

## Planned components (not bundled yet)

| Component | Licence | Plan |
| --- | --- | --- |
| Tesseract OCR + tessdata (eng, ben) | Apache-2.0 | Bundle for OCR |
| qpdf | Apache-2.0 | Encryption and repair |
| LibreOffice | MPL-2.0 | Detect a local install for Office conversion; not bundled (size) |
| Ghostscript, MuPDF | AGPL-3.0 | **Avoided** |
