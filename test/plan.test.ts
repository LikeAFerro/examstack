import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOrder, planCopies, repeatOrder } from '../src/core/plan.ts';

const versions = [
  { name: 'A', pageCount: 3 },
  { name: 'B', pageCount: 2 },
  { name: 'C', pageCount: 1 },
];

test('acceptance case: A,B,C,A starts on 1, 5, 7, 9 and uses 6 sheets', () => {
  const plan = planCopies(parseOrder('A,B,C,A'), versions, 'duplex');
  assert.deepEqual(plan.copies.map((c) => c.startPage), [1, 5, 7, 9]);
  assert.deepEqual(plan.copies.map((c) => c.version), ['A', 'B', 'C', 'A']);
  assert.deepEqual(plan.copies.map((c) => c.blankAdded), [true, false, true, true]);
  assert.equal(plan.totalSheets, 6);
  assert.equal(plan.totalPages, 12);
});

test('single-sided: every page is a sheet, with no blanks', () => {
  const plan = planCopies(parseOrder('A,B,C,A'), versions, 'single');
  assert.deepEqual(plan.copies.map((c) => c.startPage), [1, 4, 6, 7]);
  assert.ok(plan.copies.every((c) => !c.blankAdded));
  assert.equal(plan.totalSheets, 9);
  assert.equal(plan.totalPages, 9);
});

test('repeat goes through the whole order again', () => {
  assert.deepEqual(repeatOrder(['A', 'B'], '3'), ['A', 'B', 'A', 'B', 'A', 'B']);
  assert.deepEqual(repeatOrder(['A', 'B', 'A'], ' 1 '), ['A', 'B', 'A']);
  const plan = planCopies(repeatOrder(['A', 'B'], '10'), versions, 'duplex');
  assert.equal(plan.copies.filter((c) => c.version === 'A').length, 10);
  assert.equal(plan.copies.filter((c) => c.version === 'B').length, 10);
  assert.equal(plan.totalSheets, 30);
});

test('a repeat that is not a sensible whole number is rejected', () => {
  for (const times of ['', '0', '-1', '1.5', '1e3', 'ten']) {
    assert.throws(() => repeatOrder(['A'], times), { name: 'ExamstackError', message: /whole number/ }, times);
  }
  assert.equal(repeatOrder(['A', 'B'], '1000').length, 2000);
  assert.throws(() => repeatOrder(['A', 'B'], '1001'), { name: 'ExamstackError', message: /2002 copies/ });
  assert.throws(() => repeatOrder(['A'], '9'.repeat(400)), { name: 'ExamstackError' });
});

test('a single copy', () => {
  const plan = planCopies(['B'], versions, 'duplex');
  assert.deepEqual(plan.copies, [
    { number: 1, version: 'B', startPage: 1, pageCount: 2, blankAdded: false, sheets: 1 },
  ]);
  assert.equal(plan.totalSheets, 1);
});

test('names ignore case and spaces, and are reported as the user labelled them', () => {
  const plan = planCopies(parseOrder(' a , B,b'), versions, 'duplex');
  assert.deepEqual(plan.copies.map((c) => c.version), ['A', 'B', 'B']);
});

test('an unknown version names the entry and the alternatives', () => {
  assert.throws(() => planCopies(parseOrder('A,D'), versions, 'duplex'), {
    name: 'ExamstackError',
    message: /Entry 2 .*"D".*Available: A, B, C/,
  });
});

test('empty orders and empty entries are rejected', () => {
  assert.throws(() => parseOrder('  '), { name: 'ExamstackError', message: /order is empty/ });
  assert.throws(() => parseOrder('A,,B'), { name: 'ExamstackError', message: /Entry 2/ });
  assert.throws(() => parseOrder('A,B,'), { name: 'ExamstackError', message: /Entry 3/ });
});
