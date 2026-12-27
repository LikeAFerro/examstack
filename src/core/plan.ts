import { ExamstackError } from './errors.ts';

/** Duplex puts two pages on each sheet; single leaves every back empty. */
export type Sides = 'duplex' | 'single';

/** One student's copy, as it will sit in the output. Page numbers start at 1. */
export interface Copy {
  number: number;
  version: string;
  startPage: number;
  /** Pages in the version itself, without the blank. */
  pageCount: number;
  blankAdded: boolean;
  sheets: number;
}

export interface Plan {
  sides: Sides;
  copies: Copy[];
  totalPages: number;
  totalSheets: number;
}

/** Version names ignore case and surrounding spaces, so "a" finds "A". */
export function versionKey(name: string): string {
  return name.trim().toUpperCase();
}

/** Splits "A,B,C,A". An empty entry is an error: it may be a forgotten desk. */
export function parseOrder(text: string): string[] {
  if (text.trim() === '') {
    throw new ExamstackError('The order is empty. Write it like this: A,B,C,A');
  }
  const names = text.split(',').map((name) => name.trim());
  const empty = names.indexOf('');
  if (empty !== -1) {
    throw new ExamstackError(
      `Entry ${empty + 1} of the order is empty. Check for an extra comma in "${text.trim()}".`,
    );
  }
  return names;
}

/** Works out where every copy starts. `versions` are the available PDFs. */
export function planCopies(
  order: string[],
  versions: { name: string; pageCount: number }[],
  sides: Sides,
): Plan {
  const pagesPerSheet = sides === 'duplex' ? 2 : 1;
  const byKey = new Map(versions.map((version) => [versionKey(version.name), version]));
  const copies: Copy[] = [];
  let totalSheets = 0;

  for (const [index, name] of order.entries()) {
    const version = byKey.get(versionKey(name));
    if (!version) {
      const available = versions.map((v) => v.name).join(', ');
      throw new ExamstackError(
        `Entry ${index + 1} of the order is "${name}", but there is no version with that name. Available: ${available}.`,
      );
    }
    const sheets = Math.ceil(version.pageCount / pagesPerSheet);
    copies.push({
      number: index + 1,
      version: version.name,
      startPage: totalSheets * pagesPerSheet + 1,
      pageCount: version.pageCount,
      blankAdded: version.pageCount % pagesPerSheet !== 0,
      sheets,
    });
    totalSheets += sheets;
  }

  return { sides, copies, totalPages: totalSheets * pagesPerSheet, totalSheets };
}
