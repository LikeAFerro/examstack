import type { Copy, Plan } from './plan.ts';

/** For example "3 + 1 blank". */
export function pagesText(copy: Copy): string {
  return `${copy.pageCount}${copy.blankAdded ? ' + 1 blank' : ''}`;
}

export function totalText(plan: Plan): string {
  const kind = plan.sides === 'duplex' ? 'duplex' : 'single-sided';
  return `${count(plan.totalPages, 'page')} on ${count(plan.totalSheets, `${kind} sheet`)}`;
}

/** What to choose in the print dialog. */
export function printAdvice(plan: Plan): string {
  return plan.sides === 'duplex'
    ? 'Print 1 copy, double-sided, flipping on the long edge. Turn off any "skip blank pages" option.'
    : 'Print 1 copy, single-sided. Turn double-sided printing off, or two students may share a sheet.';
}

function count(amount: number, noun: string): string {
  return `${amount} ${noun}${amount === 1 ? '' : 's'}`;
}
