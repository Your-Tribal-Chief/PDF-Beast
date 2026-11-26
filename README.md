# PDF Beast

A free, offline PDF reader and toolkit for Windows, macOS and Ubuntu.

No account. No ads. No uploads. No subscriptions. Every file is processed on your own computer.

## Download

Get the latest installers from the [Releases page](https://github.com/Your-Tribal-Chief/PDF-Beast/releases/latest):

| System | File |
| --- | --- |
| Windows 10/11 (64-bit) | `PDF-Beast-Windows-x64.exe` |
| macOS 11+ (Apple Silicon and Intel) | `PDF-Beast-macOS.dmg` |
| Ubuntu 22.04 / 24.04 and derivatives (Mint, Pop!_OS…) | `PDF-Beast-Ubuntu-amd64.deb` or `PDF-Beast-Ubuntu-x64.AppImage` |

The installers are not code-signed (signing certificates cost money). See [First launch](#first-launch) below.

## What it does (0.1.0)

**Reader:** tabs, smooth virtualized scrolling for long documents, text selection and copy, search with highlights, thumbnails, table of contents, fit width / fit page / custom zoom, rotate view, dark page mode, full screen, password-protected PDFs, document properties, remembers your page and reopens your tabs.

**Tools (22):** merge, split, extract pages, remove pages, rearrange pages, reverse order, rotate, duplicate pages, add blank pages, insert a PDF, crop, resize to a paper size, page numbers, header/footer, text watermark, edit document details, remove document details, compress (three levels, lossless, or custom), images to PDF (JPG, PNG, BMP, TIFF, GIF, WebP), PDF to JPG, PDF to PNG, PDF to text.

Every tool works on many files at once with a queue, progress, stop and retry. Originals are never overwritten.

**Processing modes:** Eco, Balanced, Performance and Custom control how many CPU threads and parallel files are used.

See [docs/FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md) for the full status of every planned feature and [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) for what doesn't work yet.

## First launch

- **Windows:** SmartScreen may say "Windows protected your PC". Click **More info → Run anyway**.
- **macOS:** open the DMG and drag PDF Beast to Applications. The first time, right-click the app and choose **Open**, then **Open** again. If macOS says the app "is damaged", run `xattr -cr "/Applications/PDF Beast.app"` in Terminal. This happens because the app is not notarized by Apple.
- **Ubuntu .deb:** `sudo apt install ./PDF-Beast-Ubuntu-amd64.deb`. Remove with `sudo apt remove pdf-beast`.
- **AppImage:** `chmod +x PDF-Beast-Ubuntu-x64.AppImage` then run it. On Ubuntu 22.04+ you may need `sudo apt install libfuse2`.

## Privacy

PDF Beast makes no network requests. It has no telemetry, analytics or crash reporting. The content-security policy blocks all outside connections. Recent files and history are stored only on your computer and can be cleared in Settings.

## Building from source

Requirements: Node.js 20+, Rust (stable), and on Linux `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`.

```bash
npm ci
npm test                       # page engine tests
(cd crates/pdf-engine && cargo test)   # compression engine tests
npx tauri dev                  # run in development
npx tauri build                # build installers for your OS
```

Installers for all three systems are built by GitHub Actions on native runners (`.github/workflows/build.yml`). Each build installs and launches the app before publishing.

## Project layout

```
src/                React + TypeScript interface
  engine/ops.ts     page engine (pdf-lib), runs in Web Workers
  reader/           PDF reader (pdf.js)
  tools/registry.ts every tool and what it runs
crates/pdf-engine/  Rust compression and image engine (lopdf, image, rayon)
src-tauri/          desktop shell (Tauri 2)
tests/              automated tests
docs/               plan, feature matrix, test results, limitations, licences
```

## License

MIT. Third-party licences: [docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md).
