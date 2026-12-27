# Examstack

Merges exam versions into one duplex PDF in desk order; each copy starts on a new sheet.
Phase 1 (core + CLI) is done. Phase 2 (teacher page) waits for the user to confirm a physical test print.

## Commands
- `npm ci` - install. There is no build step: Node >= 22.18 runs TypeScript directly.
- `npm run check` - type-check and all tests (needs `poppler-utils`)
- `node --test test/plan.test.ts` - one test file
- `node src/cli.ts A=a.pdf --order A,A --preview` - run it

## Layout
- `src/core/plan.ts` - order parsing and page arithmetic, no PDFs
- `src/core/pdf.ts` - the only file that uses the PDF library
- `src/core/job.ts` - checks, warnings, preview, build; entry point for any interface
- `src/cli.ts` - arguments, files, summary text
- `test/support/` - synthetic PDFs, Poppler reader

## Key decisions
- `src/core` must run in a browser: no Node APIs. Phase 2 is one offline HTML file for locked-down Windows PCs.
- `@cantoo/pdf-lib`, because the original pdf-lib is unmaintained. qpdf (WebAssembly) is the fallback.
- Always load with `throwOnInvalidObject: true`; the default silently drops damaged content.
- Reject hidden layers: copying pages loses layer settings, so an answer key could be printed.
- Copy all uses of a version in one `copyPages` call, or the output grows with every copy.
- Tests compare text and pixels through Poppler, not the library. Never commit real exams (`*.pdf` is ignored).
- User-fixable problems throw `ExamstackError`; anything else is a bug and keeps its stack trace.

## Out of scope
Test authoring, grading, student data, printer drivers, stapling, uploads, telemetry.

## Git
Commit at milestones with tests passing. Never push or publish.
