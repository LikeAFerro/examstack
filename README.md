# Examstack

Combines finished exam versions (A, B, C...) into one PDF that prints
double-sided in desk order. Every student's copy starts on the front of a new
sheet.

Your files stay on your computer: Examstack makes no network connections.

## Usage

**Open <https://likeaferro.github.io/examstack/>** in Edge, Chrome or Firefox.
There is nothing to install, and your PDFs are processed on your own computer.

1. Drop in your PDFs, or choose them. Each gets a name (A, B, C...) that you can
   change.
2. Type the desk order, such as `A,B,C,A`. To go through it several times, set
   **Repeat**: `A,B` repeated 10 times prints A,B,A,B... with 10 copies of each.
3. Choose double-sided or single-sided.
4. Check the summary and press **Create PDF**.

To use it offline, download
[`examstack.html`](https://github.com/LikeAFerro/examstack/releases/latest/download/examstack.html)
from the latest release and open it. To make that file from the source code, install
[Node.js](https://nodejs.org) 22.18 or later, then run `npm ci` and
`npm run build` in this folder. The page is written to `dist/examstack.html`, and
you can copy it to a USB stick or a shared folder.

The page contains no code that uses the network, and the build fails if a library
update adds any. As a second safeguard, a content security policy tells the
browser to run only the page's own code and to block its web requests. That
policy cannot block every route (WebRTC, for example), so it is not the only
protection.

### Command line

```sh
# See the summary without writing anything
node src/cli.ts A=exam-a.pdf B=exam-b.pdf C=exam-c.pdf --order A,B,C,A --preview

# Create the PDF
node src/cli.ts A=exam-a.pdf B=exam-b.pdf C=exam-c.pdf --order A,B,C,A --out print.pdf

# Ten copies of each, alternating A,B,A,B...
node src/cli.ts A=exam-a.pdf B=exam-b.pdf --order A,B --repeat 10 --out print.pdf
```

If A has 3 pages, B has 2 and C has 1, you get:

```
Copy  Version  Starts on page  Pages        Sheets
1     A        1               3 + 1 blank  2
2     B        5               2            1
3     C        7               1 + 1 blank  1
4     A        9               3 + 1 blank  2

Total: 12 pages on 6 duplex sheets
```

If your printer cannot print double-sided, choose single-sided
(`--single-sided` on the command line): every page gets its own sheet and no
blanks are added. Use that file only with double-sided
printing turned off, or two students may share a sheet.

Version names can be anything without a comma, such as `"Form 1=exam.pdf"`.
Capital letters don't matter in the order. Examstack never changes the input
files. The command line never overwrites a file; in the browser, your download
settings decide, and most browsers rename the new file.

## Printing

For a double-sided file:

1. Choose **double-sided, flip on long edge**. The PDF asks for this setting,
   but many PDF readers ignore the request, so check it yourself.
2. Print **1 copy** of the whole file: it already contains every student's copy.
3. Turn off any "skip blank pages" option in the printer settings. Without the
   blanks, later copies start on the back of a sheet.
4. Test with a short order before printing a whole class.

For a single-sided file, choose single-sided printing instead of step 1; step
3 doesn't matter.

If every page is landscape, choose **flip on short edge** instead. Examstack says
so after creating the file. Printers differ, so check with a test print.

## What is refused, and why

- **Encrypted PDFs**, including those that open without a password but restrict
  printing or editing. Export them again without protection.
- **Damaged or incomplete PDFs**, including ones that refer to missing pages or
  content, which could lose questions without warning.
- **PDFs with hidden or non-printing layers**, or rules that hide layer content.
  Combining pages would make the layers visible, and they might hold the answers.
- **Adobe XFA forms.**

For the last two, printing the document to a new PDF usually solves it.

## Limitations

- One PDF can hold up to 2,000 copies.
- You get a warning, not a fix, if page sizes or orientations are mixed. Pages
  are never scaled or rotated.
- Fillable form fields give a warning. Fields that rely on the PDF reader to
  draw their contents may come out empty.
- Damage inside a page's compressed text or images may not be detected.
- Bookmarks are dropped, and links between pages may not work. Neither affects
  printing.

## Development

The tests need Poppler (`poppler-utils` on Fedora and Debian), which reads the
output independently of the library that wrote it, and two test browsers (about
600 MB, kept in `~/.cache/ms-playwright`).

```sh
npm ci
npx playwright-core install chromium-headless-shell firefox
npm run check    # type-check, build the page and run all tests
```

CI runs the same checks on Linux, and on Windows with the installed Edge and
Chrome. Every push to `main` that passes them all is published to the page above. To test installed browsers yourself, set
`EXAMSTACK_BROWSERS=msedge,chrome`.

## Licence

[MIT](LICENSE). For the dependencies, see
[THIRD_PARTY_LICENCES.md](THIRD_PARTY_LICENCES.md).
