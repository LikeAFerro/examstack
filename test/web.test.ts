// Drives the built page (npm run build) in real browsers, opened from disk.
// EXAMSTACK_BROWSERS picks them, for example "msedge,chrome" for installed ones.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { type Browser, chromium, firefox, type Page } from 'playwright-core';
import { encryptedPdf, makePdf } from './support/pdfs.ts';
import { readPages } from './support/poppler.ts';

const pageUrl = pathToFileURL(join(import.meta.dirname, '../dist/examstack.html')).href;
let dir: string;
const file = (name: string) => join(dir, name);

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'examstack-web-'));
  for (const [name, pages] of [['A', 3], ['B', 2], ['C', 1]] as const) {
    writeFileSync(file(`exam ${name}.pdf`), await makePdf(name, pages));
  }
  writeFileSync(file('locked.pdf'), await encryptedPdf({ ownerPassword: 'o' }));
  writeFileSync(file('notes.pdf'), 'not a PDF');
});
after(() => rmSync(dir, { recursive: true }));

test('the page shows its version and the notices of the code inside it', () => {
  const html = readFileSync(new URL(pageUrl), 'utf8');
  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'));
  assert.ok(html.includes(`<p>Version ${version}</p>`));
  const expected = [
    'Andrew Dillon', 'Photopea', 'Mozilla Foundation', 'Devon Govett', 'Niklas von Hertzen',
    'Dan Burzo', 'Arjun Barrett', 'Dulin Marat', 'Tao Qiufeng', 'Microsoft Corporation',
    'Core 14 AFM Files', 'Adobe Systems Incorporated', 'END OF TERMS AND CONDITIONS',
  ];
  for (const text of expected) {
    assert.ok(html.includes(text), `${text} is missing`);
  }
});

const launchers: Record<string, () => Promise<Browser>> = {
  chromium: () => chromium.launch(),
  firefox: () => firefox.launch(),
  msedge: () => chromium.launch({ channel: 'msedge' }),
  chrome: () => chromium.launch({ channel: 'chrome' }),
};

for (const name of (process.env.EXAMSTACK_BROWSERS ?? 'chromium,firefox').split(',')) {
  const launch = launchers[name];
  if (!launch) throw new Error(`Unknown browser "${name}" in EXAMSTACK_BROWSERS`);

  describe(name, () => {
    let browser: Browser;
    before(async () => {
      browser = await launch();
      console.log(`${name} ${browser.version()}`);
    });
    after(() => browser?.close());

    /** Opens the page, and fails the test on any script error or network request. */
    async function withPage(run: (page: Page) => Promise<void>): Promise<void> {
      const page = await browser.newPage();
      page.setDefaultTimeout(10_000);
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(message.text());
      });
      page.on('request', (request) => {
        if (/^(https?|wss?):/.test(request.url())) problems.push(`request to ${request.url()}`);
      });
      try {
        await page.goto(pageUrl);
        await run(page);
        assert.deepEqual(problems, []);
      } finally {
        await page.close();
      }
    }

    async function addExams(page: Page): Promise<void> {
      await page.setInputFiles('#files', ['exam C.pdf', 'exam A.pdf', 'exam B.pdf'].map(file));
      await page.locator('#drop[aria-busy]').waitFor({ state: 'detached' });
      await page.locator('#versions li').nth(2).waitFor();
    }

    async function exportedPages(page: Page): Promise<string[]> {
      const download = page.waitForEvent('download');
      await page.click('#export');
      const saved = await download;
      assert.equal(saved.suggestedFilename(), 'exams-to-print.pdf');
      return readPages(readFileSync(await saved.path())).map((p) => p.text);
    }

    test('acceptance case, from choosing files to the exported PDF', () =>
      withPage(async (page) => {
        assert.ok(await page.isDisabled('#export'));
        assert.ok(await page.locator('header img').evaluate((img) => (img as HTMLImageElement).naturalWidth > 0));
        await addExams(page);
        await page.fill('#order', 'A,B,C,A');
        await page.waitForSelector('#export:enabled');
        assert.equal(await page.textContent('#status'), '4 copies: 12 pages on 6 duplex sheets');
        assert.deepEqual(await page.locator('#copies tbody tr').allInnerTexts(), [
          '1\tA\t1\t3 + 1 blank\t2',
          '2\tB\t5\t2\t1',
          '3\tC\t7\t1 + 1 blank\t1',
          '4\tA\t9\t3 + 1 blank\t2',
        ]);
        assert.deepEqual(await exportedPages(page), [
          'A-p1', 'A-p2', 'A-p3', '', 'B-p1', 'B-p2', 'C-p1', '', 'A-p1', 'A-p2', 'A-p3', '',
        ]);
        await page.getByText('flipping on the long edge').waitFor();
      }));

    test('single-sided adds no blanks and changes the advice', () =>
      withPage(async (page) => {
        await addExams(page);
        await page.fill('#order', 'C,A');
        await page.getByLabel('Single-sided').check();
        assert.equal(await page.textContent('#status'), '2 copies: 4 pages on 4 single-sided sheets');
        assert.deepEqual(await exportedPages(page), ['C-p1', 'A-p1', 'A-p2', 'A-p3']);
        await page.getByText('Turn double-sided printing off').waitFor();
      }));

    test('repeat prints the order several times', () =>
      withPage(async (page) => {
        await addExams(page);
        await page.fill('#order', 'C,B');
        await page.getByLabel('Repeat this order').fill('10');
        assert.equal(await page.textContent('#status'), '20 copies: 40 pages on 20 duplex sheets');
        assert.deepEqual(
          await exportedPages(page),
          Array.from({ length: 10 }, () => ['C-p1', '', 'B-p1', 'B-p2']).flat(),
        );
        await page.getByLabel('Repeat this order').fill('');
        assert.match((await page.textContent('#status'))!, /Repeat must be a whole number/);
        assert.ok(await page.isDisabled('#export'));
      }));

    test('dropped files are added, and bad ones explained by file name', () =>
      withPage(async (page) => {
        const files = ['exam B.pdf', 'locked.pdf', 'notes.pdf', 'exam A.pdf'].map((name) => ({
          name,
          bytes: [...readFileSync(file(name))],
        }));
        await page.evaluate((dropped) => {
          const data = new DataTransfer();
          for (const { name, bytes } of dropped) data.items.add(new File([new Uint8Array(bytes)], name));
          document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
        }, files);
        await page.locator('#versions li').nth(1).waitFor();
        await page.locator('#rejected li').nth(1).waitFor();
        assert.deepEqual(await page.locator('#versions .file').allInnerTexts(), ['exam A.pdf', 'exam B.pdf']);
        const errors = await page.locator('#rejected li').allInnerTexts();
        assert.equal(errors.length, 2);
        assert.match(errors[0]!, /^“locked\.pdf” is encrypted/);
        assert.match(errors[1]!, /^“notes\.pdf” could not be read/);
      }));

    test('renaming, removing and mistakes update the summary', () =>
      withPage(async (page) => {
        await addExams(page);
        await page.getByLabel('Version name for exam A.pdf').fill('Form 1');
        await page.fill('#order', 'form 1,B,A');
        assert.match((await page.textContent('#status'))!, /Entry 3 .*"A".*Available: Form 1, B, C/);
        assert.ok(await page.isDisabled('#export'));

        await page.fill('#order', 'form 1,B');
        assert.match((await page.textContent('#warnings'))!, /Version C is not in the order/);
        await page.getByLabel('Remove exam C.pdf').click();
        assert.equal(await page.textContent('#warnings'), '');
        assert.deepEqual(await exportedPages(page), ['A-p1', 'A-p2', 'A-p3', '', 'B-p1', 'B-p2']);

        await page.getByLabel('Version name for exam A.pdf').fill('B');
        assert.match((await page.textContent('#status'))!, /both called "B"/);
        assert.equal(await page.textContent('#result'), '', 'old results are cleared');

        // A freed letter is reused, so names stay short and unique.
        await page.setInputFiles('#files', file('exam C.pdf'));
        await page.getByLabel('Version name for exam C.pdf').waitFor();
        assert.equal(await page.getByLabel('Version name for exam C.pdf').inputValue(), 'A');
      }));

    test('code in file names and text boxes is shown as text, never run', () =>
      withPage(async (page) => {
        const code = '<img src=x onerror="globalThis.attacked=true">';
        const bytes = [...readFileSync(file('exam B.pdf'))];
        await page.evaluate(({ code, bytes }) => {
          const data = new DataTransfer();
          data.items.add(new File([new Uint8Array(bytes)], `${code}.pdf`));
          data.items.add(new File(['not a PDF'], `bad ${code}.pdf`));
          document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
        }, { code, bytes });
        await page.locator('#versions li').waitFor();
        await page.locator('#rejected li').waitFor();
        assert.equal(await page.textContent('#versions .file'), `${code}.pdf`);
        assert.ok((await page.textContent('#rejected'))!.includes(code));

        // As an unknown version, the code is quoted in the message.
        await page.fill('#order', code);
        assert.ok((await page.textContent('#status'))!.includes(code));
        // As a version name, it appears in the summary.
        await page.locator('#versions input').fill(code);
        assert.equal(await page.locator('#copies tbody td').nth(1).textContent(), code);

        // The only image is the logo, so none of it became part of the page.
        assert.equal(await page.locator('img').count(), 1);
        assert.equal(await page.evaluate(() => 'attacked' in globalThis), false);
      }));

    test('the page cannot send anything over the network', async () => {
      const page = await browser.newPage();
      await page.goto(pageUrl);
      const blocked = await page.evaluate(async () => {
        const directives: string[] = [];
        document.addEventListener('securitypolicyviolation', (e) => directives.push(e.effectiveDirective));
        await fetch('https://example.invalid/', { method: 'POST', body: 'exam' }).catch(() => {});
        // Only embedded images are allowed: an address could carry data out.
        await new Promise((resolve) => {
          const image = new Image();
          image.onload = image.onerror = resolve;
          image.src = 'https://example.invalid/?exam';
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
        return directives;
      });
      assert.deepEqual(blocked, ['connect-src', 'img-src']);
      await page.close();
    });
  });
}
