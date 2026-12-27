import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { makePdf } from './support/pdfs.ts';
import { readPages } from './support/poppler.ts';

const cli = join(import.meta.dirname, '../src/cli.ts');
const inputs = ['A=a.pdf', 'B=b.pdf', 'C=c.pdf'];
let dir: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'examstack-cli-'));
  for (const [name, pages] of [['A', 3], ['B', 2], ['C', 1]] as const) {
    writeFileSync(join(dir, `${name.toLowerCase()}.pdf`), await makePdf(name, pages));
  }
});
after(() => rmSync(dir, { recursive: true }));

function run(...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
}

const summary = `Copy  Version  Starts on page  Pages        Sheets
1     A        1               3 + 1 blank  2
2     B        5               2            1
3     C        7               1 + 1 blank  1
4     A        9               3 + 1 blank  2

Total: 12 pages on 6 duplex sheets
`;

test('--preview shows the summary and writes nothing', () => {
  const files = readdirSync(dir);
  const result = run(...inputs, '--order', 'A,B,C,A', '--preview', '--out', 'preview.pdf');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.startsWith(summary), result.stdout);
  assert.equal(result.stderr, '');
  assert.deepEqual(readdirSync(dir), files);
});

test('--out creates the PDF, then refuses to overwrite it', () => {
  const first = run(...inputs, '--order', 'A,B,C,A', '--out', 'print.pdf');
  assert.equal(first.status, 0, first.stderr);
  assert.ok(first.stdout.startsWith(summary));
  const written = readFileSync(join(dir, 'print.pdf'));
  assert.deepEqual(
    readPages(written).map((page) => page.text),
    ['A-p1', 'A-p2', 'A-p3', '', 'B-p1', 'B-p2', 'C-p1', '', 'A-p1', 'A-p2', 'A-p3', ''],
  );

  const second = run(...inputs, '--order', 'B', '--out', 'print.pdf');
  assert.equal(second.status, 1);
  assert.match(second.stderr, /print\.pdf already exists/);
  assert.deepEqual(readFileSync(join(dir, 'print.pdf')), written);
});

test('--single-sided adds no blanks and changes the printing advice', () => {
  const result = run(...inputs, '--order', 'A,B,C,A', '--single-sided', '--out', 'single.pdf');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Total: 9 pages on 9 single-sided sheets/);
  assert.match(result.stdout, /Turn double-sided printing off/);
  assert.equal(readPages(readFileSync(join(dir, 'single.pdf'))).length, 9);
});

test('--repeat goes through the order again', () => {
  const result = run(...inputs, '--order', 'C,B', '--repeat', '2', '--out', 'repeat.pdf');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    readPages(readFileSync(join(dir, 'repeat.pdf'))).map((page) => page.text),
    ['C-p1', '', 'B-p1', 'B-p2', 'C-p1', '', 'B-p1', 'B-p2'],
  );
  const wrong = run(...inputs, '--order', 'A', '--repeat', 'x', '--preview');
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /^Error: Repeat must be a whole number/);
});

test('an input file cannot be used as the output', () => {
  const original = readFileSync(join(dir, 'a.pdf'));
  const result = run('A=a.pdf', '--order', 'A', '--out', 'a.pdf');
  assert.equal(result.status, 1);
  assert.deepEqual(readFileSync(join(dir, 'a.pdf')), original);
});

test('warnings go to stderr and do not stop the job', () => {
  const result = run('A=a.pdf', 'B=b.pdf', '--order', 'A', '--preview');
  assert.equal(result.status, 0);
  assert.match(result.stderr, /^Warning: Version B is not in the order/);
});

test('mistakes give one clear line, not a stack trace', () => {
  const cases: [string[], RegExp][] = [
    [['A=a.pdf', '--order', 'A,Z', '--out', 'x.pdf'], /"Z"/],
    [['A=missing.pdf', '--order', 'A', '--out', 'x.pdf'], /file for version A.*no such file/],
    [['A=.', '--order', 'A', '--out', 'x.pdf'], /file for version A/],
    [['a.pdf', '--order', 'A', '--out', 'x.pdf'], /should name a version/],
    [['A=a.pdf', '--out', 'x.pdf'], /--order/],
    [['A=a.pdf', '--order', 'A'], /--out/],
    [['--order', 'A', '--preview'], /at least one PDF/],
    [['A=a.pdf', '--order', 'A', '--out', 'no-folder/x.pdf'], /Cannot write the output/],
    [['A=a.pdf', '--wrong'], /--help/],
  ];
  for (const [args, message] of cases) {
    const result = run(...args);
    assert.equal(result.status, 1, args.join(' '));
    assert.match(result.stderr, message);
    assert.match(result.stderr, /^Error: /);
    assert.doesNotMatch(result.stderr, /\n +at /);
  }
  assert.ok(!existsSync(join(dir, 'x.pdf')));
});

test('--help explains the command', () => {
  const result = run('--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage:/);
});
