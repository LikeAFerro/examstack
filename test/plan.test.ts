import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOrder, planCopies } from '../src/core/plan.ts';

const versions = [
  { name: 'A', pageCount: 3 },
  { name: 'B', pageCount: 2 },
  { name: 'C', pageCount: 1 },
];

test('acceptance case: A,B,C,A starts on 1, 5, 7, 9 and uses 6 sheets', () => {
  const plan = planCopies(parseOrder('A,B,C,A'), versions);
  assert.deepEqual(plan.copies.map((c) => c.startPage), [1, 5, 7, 9]);
  assert.deepEqual(plan.copies.map((c) => c.version), ['A', 'B', 'C', 'A']);
  assert.deepEqual(plan.copies.map((c) => c.blankAdded), [true, false, true, true]);
  assert.equal(plan.totalSheets, 6);
  assert.equal(plan.totalPages, 12);
});

test('a single copy', () => {
  const plan = planCopies(['B'], versions);
  assert.deepEqual(plan.copies, [
    { number: 1, version: 'B', startPage: 1, pageCount: 2, blankAdded: false, sheets: 1 },
  ]);
  assert.equal(plan.totalSheets, 1);
});

test('names ignore case and spaces, and are reported as the user labelled them', () => {
  const plan = planCopies(parseOrder(' a , B,b'), versions);
  assert.deepEqual(plan.copies.map((c) => c.version), ['A', 'B', 'B']);
});

test('an unknown version names the entry and the alternatives', () => {
  assert.throws(() => planCopies(parseOrder('A,D'), versions), {
    name: 'ExamstackError',
    message: /Entry 2 .*"D".*Available: A, B, C/,
  });
});

test('empty orders and empty entries are rejected', () => {
  assert.throws(() => parseOrder('  '), { name: 'ExamstackError', message: /order is empty/ });
  assert.throws(() => parseOrder('A,,B'), { name: 'ExamstackError', message: /Entry 2/ });
  assert.throws(() => parseOrder('A,B,'), { name: 'ExamstackError', message: /Entry 3/ });
});
