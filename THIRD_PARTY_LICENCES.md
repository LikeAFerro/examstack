# Dependency licences

Every package in `package-lock.json`. All allow free use and redistribution
alongside Examstack's MIT licence.

## Used when Examstack runs

| Package | Licence | Why it is here |
|---|---|---|
| @cantoo/pdf-lib | MIT | Reads and writes PDFs |
| culori | MIT | Needed by pdf-lib |
| fflate | MIT | Needed by pdf-lib |
| html-entities | MIT | Needed by pdf-lib |
| node-html-better-parser | MIT | Needed by pdf-lib |
| tslib | 0BSD | Needed by pdf-lib |

The MIT licence requires its copyright notice to travel with the code. Nothing
is bundled today, because `npm ci` downloads each package with its licence. The
single-file page planned for phase 2 must include these notices.

## Used only for development

| Package | Licence |
|---|---|
| typescript, @typescript/typescript-* | Apache-2.0 |
| @types/node, undici-types | MIT |

The tests run Poppler (GPL) as a separate program. It is not included or linked.
