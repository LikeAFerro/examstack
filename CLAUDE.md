# Examstack

Merges exam versions into one PDF in desk order, duplex or single-sided; each copy starts on a new sheet.
Phases 1 (core + CLI) and 2 (teacher page) are done.

## Commands
- `npm ci`, then `npx playwright-core install chromium-headless-shell firefox` for the tests
- `npm run build` - write `dist/examstack.html`, the file teachers use
- `npm run check` - type-check, build and all tests (needs `poppler-utils`)
- `node --test test/plan.test.ts` - one test file; `EXAMSTACK_BROWSERS=msedge,chrome` tests installed browsers (CI does, on Windows)
- `node src/cli.ts A=a.pdf --order A,A --preview` - run it

## Layout
- `src/core/plan.ts` - order parsing and page arithmetic, no PDFs
- `src/core/pdf.ts` - the only file that uses the PDF library
- `src/core/job.ts` - checks, warnings, preview, build; entry point for any interface
- `src/cli.ts`, `src/web/` - the two interfaces; shared wording is in `src/core/summary.ts`
- `scripts/build.ts` - packs the page, its security policy and all licence notices
- `test/support/` - synthetic PDFs, Poppler reader

## Key decisions
- `src/core` must run in a browser: no Node APIs. Teachers get one offline HTML file, for locked-down Windows PCs.
- The page must never contact the network. Its policy blocks requests, but not WebRTC or navigation, so `build.ts` also rejects networking code.
- `@cantoo/pdf-lib`, because the original pdf-lib is unmaintained. qpdf (WebAssembly) is the fallback.
- Always load with `throwOnInvalidObject: true`; the default silently drops damaged content.
- Reject hidden layers and hiding rules (copying pages loses them, so an answer key could be printed), and references to missing objects (they print as blank).
- Copy all uses of a version in one `copyPages` call, or the output grows with every copy.
- Tests compare text and pixels through Poppler, not the library. Never commit real exams (`*.pdf` is ignored).
- User-fixable problems throw `ExamstackError`; anything else is a bug and keeps its stack trace.

## Out of scope
Test authoring, grading, student data, printer drivers, stapling, uploads, telemetry.

## Git
Commit at milestones with tests passing. Pushing to `main` publishes the page to GitHub Pages, so push only when the user asks.
Release: `npm version X.Y.Z --no-git-tag-version`, commit, push, then `gh release create vX.Y.Z` with the `examstack.html` that CI built.
