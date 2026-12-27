import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFObject,
  type PDFPage,
  type PDFRef,
} from '@cantoo/pdf-lib';
import { prepareJob } from '../src/core/job.ts';
import type { Sides } from '../src/core/plan.ts';
import { printAdvice } from '../src/core/summary.ts';
import {
  A4,
  A5,
  encryptedPdf,
  formPdf,
  layeredPdf,
  makeDoc,
  makePdf,
  type PageSpec,
  xfaPdf,
} from './support/pdfs.ts';
import { type ReadPage, readPages } from './support/poppler.ts';

type Inputs = Record<string, Uint8Array>;

function prepare(inputs: Inputs, order: string, sides: Sides = 'duplex') {
  return prepareJob(
    Object.entries(inputs).map(([name, bytes]) => ({ name, bytes })),
    { order, repeat: '1', sides },
  );
}

/** Builds the job and checks every output page against its source page. */
async function assertFaithful(
  inputs: Inputs,
  order: string,
  sides: Sides = 'duplex',
): Promise<ReadPage[]> {
  const job = await prepare(inputs, order, sides);
  const output = readPages(await job.build());
  const sources = Object.fromEntries(
    Object.entries(inputs).map(([name, bytes]) => [name, readPages(bytes)]),
  );

  assert.equal(output.length, job.plan.totalPages);
  for (const copy of job.plan.copies) {
    const source = sources[copy.version]!;
    if (sides === 'duplex') {
      assert.equal(copy.startPage % 2, 1, 'every copy starts on the front of a sheet');
    }
    for (const [index, expected] of source.entries()) {
      const actual = output[copy.startPage - 1 + index]!;
      const where = `copy ${copy.number}, page ${index + 1}`;
      assert.equal(actual.text, expected.text, where);
      assert.equal(actual.size, expected.size, where);
      assert.equal(actual.rotation, expected.rotation, where);
      assert.ok(actual.pixels.equals(expected.pixels), `${where} looks different`);
      assert.ok(!actual.isWhite, `${where} is unexpectedly blank`);
    }
    if (copy.blankAdded) {
      const last = output[copy.startPage - 1 + source.length - 1]!;
      const blank = output[copy.startPage - 1 + source.length]!;
      assert.equal(blank.text, '');
      assert.ok(blank.isWhite);
      assert.equal(blank.size, last.size);
      assert.equal(blank.rotation, last.rotation);
      assert.equal(blank.pixels.length, last.pixels.length);
    }
  }
  return output;
}

test('acceptance case: page order and content of A,B,C,A', async () => {
  const inputs = {
    A: await makePdf('A', 3),
    B: await makePdf('B', 2),
    C: await makePdf('C', 1),
  };
  const output = await assertFaithful(inputs, 'A,B,C,A');
  assert.deepEqual(
    output.map((page) => page.text),
    ['A-p1', 'A-p2', 'A-p3', '', 'B-p1', 'B-p2', 'C-p1', '', 'A-p1', 'A-p2', 'A-p3', ''],
  );
});

test('single-sided output has the same pages without blanks', async () => {
  const inputs = { A: await makePdf('A', 3), B: await makePdf('B', [{ rotate: 90 }]) };
  const output = await assertFaithful(inputs, 'A,B,A', 'single');
  assert.deepEqual(
    output.map((page) => page.text),
    ['A-p1', 'A-p2', 'A-p3', 'B-p1', 'A-p1', 'A-p2', 'A-p3'],
  );
  assert.deepEqual((await prepare(inputs, 'A,B', 'single')).warnings, [], 'there are no backs to check');
});

test('the output and the advice suggest the matching print setting', async () => {
  const landscape: PageSpec = { size: [842, 595] };
  const cases: [PageSpec[], Sides, string, RegExp][] = [
    [[{}], 'duplex', 'DuplexFlipLongEdge', /long edge/],
    [[landscape, { rotate: 90 }], 'duplex', 'DuplexFlipShortEdge', /short edge/],
    [[{}, landscape], 'duplex', 'DuplexFlipLongEdge', /long edge/],
    [[landscape], 'single', 'Simplex', /single-sided/],
  ];
  for (const [pages, sides, setting, advice] of cases) {
    const job = await prepare({ A: await makePdf('A', pages) }, 'A', sides);
    const doc = await PDFDocument.load(await job.build());
    assert.equal(doc.catalog.getViewerPreferences()?.getDuplex(), setting);
    assert.match(printAdvice(job.plan, job.flipEdge), advice);
  }
});

test('a single copy, with an even and an odd page count', async () => {
  assert.equal((await assertFaithful({ A: await makePdf('A', 4) }, 'A')).length, 4);
  assert.equal((await assertFaithful({ A: await makePdf('A', 1) }, 'A')).length, 2);
});

const layouts: Record<string, PageSpec> = {
  'rotated 90': { rotate: 90 },
  'rotated 180': { rotate: 180 },
  'rotated 270': { rotate: 270 },
  landscape: { size: [842, 595] },
  'landscape, rotated 90': { size: [842, 595], rotate: 90 },
  cropped: { crop: [100, 150, 300, 400] },
  'cropped and rotated': { crop: [100, 150, 300, 400], rotate: 90 },
  'scaled by UserUnit': { size: A5, userUnit: 2 },
};
for (const [name, spec] of Object.entries(layouts)) {
  test(`keeps the layout, and pads to match: ${name}`, async () => {
    await assertFaithful({ A: await makePdf('A', [spec]) }, 'A,A');
  });
}

test('the blank matches the page before it, not the first page', async () => {
  const output = await assertFaithful({ A: await makePdf('A', [{}, {}, { size: A5, rotate: 90 }]) }, 'A');
  assert.match(output[3]!.size, /^420 x 595/);
  assert.equal(output[3]!.rotation, '90');
});

test('thirty copies stay about as small as one', async () => {
  const inputs = { A: await makePdf('A', 3), B: await makePdf('B', 4) };
  const order = Array.from({ length: 30 }, (_, i) => 'AB'[i % 2]).join(',');
  await assertFaithful(inputs, order);

  // Pseudo-random text barely compresses, so any duplication would show.
  let seed = 1;
  const noise = Array.from({ length: 40000 }, () => {
    seed = (seed * 48271) % 2147483647;
    return String.fromCharCode(65 + (seed % 26));
  });
  const heavy = await makePdf(noise.join(''), 1);
  assert.ok(heavy.length > 20000);
  const size = async (copies: number) =>
    (await (await prepare({ H: heavy }, Array(copies).fill('H').join(','))).build()).length;
  const [one, thirty] = [await size(1), await size(30)];
  assert.ok(thirty < one * 2, `one copy is ${one} bytes, thirty are ${thirty}`);
});

test('inputs are left untouched', async () => {
  const bytes = await makePdf('A', 3);
  const before = bytes.slice();
  await (await prepare({ A: bytes }, 'A,A')).build();
  assert.deepEqual(bytes, before);
});

test('encrypted PDFs are rejected, even if they open without a password', async () => {
  for (const passwords of [
    { userPassword: 'u', ownerPassword: 'o' },
    { ownerPassword: 'o' },
  ]) {
    await assert.rejects(prepare({ A: await encryptedPdf(passwords) }, 'A'), {
      name: 'ExamstackError',
      message: /Version A is encrypted/,
    });
  }
});

test('files that are empty or not PDFs are rejected', async () => {
  for (const text of ['', 'just some text', '%PDF-1.7\n', '%PDF-1.7\n%%EOF\n']) {
    await assert.rejects(prepare({ A: new TextEncoder().encode(text) }, 'A'), {
      name: 'ExamstackError',
      message: /Version A could not be read/,
    });
  }
});

test('a PDF cut short anywhere is rejected, never silently shortened', async () => {
  const whole = await makePdf('A', 3);
  // Stop before the end marker; losing only the final newline does no harm.
  const end = Buffer.from(whole).lastIndexOf('%%EOF');
  for (let length = 0; length <= end; length += 7) {
    await assert.rejects(
      prepare({ A: whole.slice(0, length) }, 'A'),
      { name: 'ExamstackError', message: /could not be read/ },
      `cut at ${length} of ${whole.length}`,
    );
  }
});

test('a PDF damaged in the middle is rejected, even with its ending intact', async () => {
  const doc = await makeDoc('A', 3);
  const text = Buffer.from(await doc.save({ useObjectStreams: false })).toString('latin1');
  // Break the start of each object in turn, keeping every other byte in place.
  const starts = [...text.matchAll(/\d+ 0 obj\n<</g)].map((match) => match.index + match[0].length - 2);
  assert.ok(starts.length > 5);
  for (const start of starts) {
    const damaged = Buffer.from(`${text.slice(0, start)}??${text.slice(start + 2)}`, 'latin1');
    await assert.rejects(
      prepare({ A: damaged }, 'A'),
      { name: 'ExamstackError', message: /could not be read/ },
      `damaged at ${start}`,
    );
  }
});

test('layers are rejected only if something hidden would be printed', async () => {
  const rejected = { name: 'ExamstackError', message: /hidden or non-printing layers/ };
  const off = await layeredPdf({ defaults: (layer) => ({ OFF: [layer] }) });
  const baseOff = await layeredPdf({ defaults: () => ({ BaseState: 'OFF' }) });
  const noPrint = await layeredPdf({ printState: 'OFF' });
  const noView = await layeredPdf({ viewState: 'OFF' });
  await assert.rejects(prepare({ A: noView }, 'A'), rejected);
  // Every layer is on, but a rule still hides content.
  for (const rule of [{ P: 'AllOff' }, { P: 'AnyOff' }, { VE: (l: PDFObject) => ['Not', l] }]) {
    for (const inline of [false, true]) {
      await assert.rejects(prepare({ A: await layeredPdf({ rule, inline }) }, 'A'), rejected);
    }
  }
  await assertFaithful({ A: await layeredPdf({ rule: { P: 'AllOn' } }) }, 'A');
  await assert.rejects(prepare({ A: off }, 'A'), rejected);
  await assert.rejects(prepare({ A: baseOff }, 'A'), rejected);
  await assert.rejects(prepare({ A: noPrint }, 'A'), rejected);
  await assertFaithful({ A: await layeredPdf({}) }, 'A');
});

test('a PDF that refers to something it does not contain is rejected', async () => {
  const losses: Record<string, (doc: PDFDocument, page: PDFPage) => PDFRef> = {
    page: (_, page) => page.ref,
    content: (_, page) => {
      const contents = page.node.Contents();
      return (contents instanceof PDFArray ? contents.get(0) : page.node.get(PDFName.of('Contents'))) as PDFRef;
    },
    font: (_, page) =>
      page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict).values()[0] as PDFRef,
    resources: (doc, page) => {
      const ref = doc.context.register(page.node.Resources()!);
      page.node.set(PDFName.of('Resources'), ref);
      return ref;
    },
  };
  for (const [what, lose] of Object.entries(losses)) {
    const doc = await PDFDocument.load(await makePdf('A', 3));
    await doc.flush();
    doc.context.delete(lose(doc, doc.getPage(1)));
    await assert.rejects(
      prepare({ A: await doc.save() }, 'A'),
      { name: 'ExamstackError', message: /could not be read/ },
      what,
    );
  }
});

test('a leftover reference to a deleted annotation does no harm', async () => {
  const doc = await PDFDocument.load(await formPdf());
  const deleted = doc.context.nextRef();
  doc.getPage(0).node.Annots()!.push(deleted);
  await assertFaithful({ F: await doc.save() }, 'F,F');
});

test('XFA forms are rejected', async () => {
  await assert.rejects(prepare({ A: await xfaPdf() }, 'A'), {
    name: 'ExamstackError',
    message: /XFA/,
  });
});

test('ordinary form fields keep their contents and give a warning', async () => {
  const inputs = { F: await formPdf() };
  assert.match((await prepare(inputs, 'F')).warnings.join(), /Version F has fillable form fields/);
  const [page] = await assertFaithful(inputs, 'F');
  assert.match(page!.text, /FIELDVALUE/);
});

test('warns about mixed sizes and orientations, but not rounding', async () => {
  const a4 = await makePdf('A', [{ size: A4 }]);
  const warnings = async (inputs: Inputs, order: string) => (await prepare(inputs, order)).warnings;

  assert.deepEqual(await warnings({ A: a4, B: await makePdf('B', [{ size: [595.32, 841.92] }]) }, 'A,B'), []);
  assert.deepEqual(await warnings({ A: a4, B: await makePdf('B', [{ size: A5 }]) }, 'A,B'), [
    'Page sizes are mixed: 210 × 297 mm (A); 148 × 210 mm (B).',
  ]);
  const landscape = await warnings({ A: a4, B: await makePdf('B', [{ rotate: 90 }]) }, 'A,B');
  assert.equal(landscape.length, 1);
  assert.match(landscape[0]!, /Portrait and landscape/);
});

test('a version missing from the order gives a warning, and only that', async () => {
  const inputs = { A: await makePdf('A', 2), B: await makePdf('B', [{ size: A5 }]) };
  assert.deepEqual((await prepare(inputs, 'A')).warnings, [
    'Version B is not in the order, so it will not be printed.',
  ]);
});

test('bad version names are rejected', async () => {
  const bytes = await makePdf('A', 1);
  await assert.rejects(prepare({}, 'A'), { name: 'ExamstackError', message: /at least one PDF/ });
  await assert.rejects(prepare({ A: bytes, a: bytes }, 'A'), { name: 'ExamstackError', message: /both called "a"/ });
  await assert.rejects(prepare({ 'A,B': bytes }, 'A'), { name: 'ExamstackError', message: /comma/ });
  await assert.rejects(prepare({ A: bytes }, 'A,Z'), { name: 'ExamstackError', message: /"Z"/ });
});
