# Known limitations (0.1.0)

- **No OCR, Office conversion, encryption, redaction, signatures or editing yet.** These are planned and listed in FEATURE_MATRIX.md. No buttons are shown for them.
- **Stamped text is Latin-only.** Page numbers, headers and watermarks use PDF built-in fonts, which can't draw Bengali or other complex scripts. The tool says so instead of producing broken text. Fixing this needs a bundled font plus text shaping.
- **Tools that rebuild the document** (extract, remove, rearrange, reverse, duplicate, split, resize) keep page content and the title/author details but drop bookmarks (outline). Resize also drops links and form fields.
- **Compression** re-encodes 8-bit RGB and grayscale JPEG images only. CMYK images, images with masks or decode arrays, and non-JPEG images are left as they are. Documents that are mostly text shrink little.
- **Encrypted PDFs** open in the reader with their password, but tools refuse them until an unlock tool exists.
- **Search** finds matches inside a single text run; a phrase split across runs or lines may not be found.
- **Not code-signed.** Windows SmartScreen and macOS Gatekeeper will warn on first launch. The macOS build is not notarized.
- **Windows WebView2:** Windows 10/11 normally include it. On a machine without it, the installer downloads it once from Microsoft, which needs internet.
- **No print button yet.**
