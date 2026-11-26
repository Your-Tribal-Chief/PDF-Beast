# Test plan

## Automated (run in CI on every push)

- `tests/pages.test.ts`: page-range parsing and validation messages.
- `tests/ops.test.ts`: every page operation. Outputs are re-parsed by **pdf.js** (an independent parser) to check page order and text, and by **qpdf --check** for structural validity. Covers rotated pages, Bengali-text rejection, damaged and encrypted inputs.
- `crates/pdf-engine`: compression at each level (size drops, dimensions correct, re-encoded JPEG decodes), lossless never grows the file, metadata removal, garbage input, BMP/TIFF/GIF decoding.
- `src-tauri` unit tests: path validation (relative paths, `..`), atomic writes with Bengali file names.
- **Install-and-launch smoke tests** in CI: the .deb is installed, launched under a virtual display, then removed; the AppImage is launched; the Windows installer is run silently and the installed app launched; the macOS DMG is mounted, its binary checked as universal, and launched.

## Manual (recorded in TEST_RESULTS.md)

- Launch the Linux release build, open a PDF with a Bengali file name from the command line, search, run a tool through the native file dialog, verify output with qpdf and poppler.

## Still to add

- Large-document benchmarks (500 and 1000+ pages), memory use, and reader timing.
- GUI automation on Windows and macOS.
