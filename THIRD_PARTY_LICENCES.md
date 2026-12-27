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

`@cantoo/pdf-lib` also contains code and data from other projects: Mozilla pdf.js
(Apache-2.0), PDFKit, UPNG and base64-arraybuffer (MIT), and Adobe's metrics for
the standard PDF fonts (free to use and distribute with their notice). `culori`
includes colour code by Björn Ottosson (MIT).

These licences require their notices to travel with the code. `npm run build`
collects them all into the "Licences" section at the bottom of `examstack.html`.
`licences/Apache-2.0.txt` is there for that purpose.

## Used only for development

| Package | Licence |
|---|---|
| esbuild, @esbuild/* | MIT |
| playwright-core | Apache-2.0 |
| typescript, @typescript/typescript-* | Apache-2.0 |
| @types/node, undici-types | MIT |

The tests run Poppler (GPL), Chromium and Firefox as separate programs. They are
not included or linked.
