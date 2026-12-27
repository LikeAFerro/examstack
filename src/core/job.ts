import { ExamstackError } from './errors.ts';
import { buildPdf, type ExamVersion, loadVersion, type PageSize } from './pdf.ts';
import {
  type FlipEdge,
  parseOrder,
  type Plan,
  planCopies,
  repeatOrder,
  type Sides,
  versionKey,
} from './plan.ts';

/** What the user chose. Text is passed on exactly as typed. */
export interface Settings {
  order: string;
  /** How many times to go through the order. */
  repeat: string;
  sides: Sides;
}

export interface Job {
  plan: Plan;
  flipEdge: FlipEdge;
  warnings: string[];
  /** Creates the output. Until this is called, nothing has been produced. */
  build(): Promise<Uint8Array>;
}

/** Opens the PDFs and plans the job in one step. */
export async function prepareJob(
  inputs: { name: string; bytes: Uint8Array }[],
  settings: Settings,
): Promise<Job> {
  checkNames(inputs.map((input) => input.name));
  const versions: ExamVersion[] = [];
  for (const { name, bytes } of inputs) versions.push(await loadVersion(name, bytes));
  return planJob(versions, settings);
}

/** Checks the names and the order, and returns the summary to show the user. */
export function planJob(versions: ExamVersion[], settings: Settings): Job {
  checkNames(versions.map((version) => version.name));
  const order = repeatOrder(parseOrder(settings.order), settings.repeat);
  const plan = planCopies(order, versions, settings.sides);
  const usedKeys = new Set(order.map(versionKey));
  const used = versions.filter((version) => usedKeys.has(versionKey(version.name)));
  const unused = versions.filter((version) => !used.includes(version));
  // Landscape pages lie sideways on the paper, so their side edges are the short ones.
  const allLandscape = used.every((version) => version.pageSizes.every(isLandscape));
  const flipEdge = allLandscape ? 'short' : 'long';
  return {
    plan,
    flipEdge,
    warnings: [
      ...unused.map((v) => `Version ${v.name} is not in the order, so it will not be printed.`),
      ...pageWarnings(used, settings.sides),
    ],
    build: () => buildPdf(plan, used, flipEdge),
  };
}

function checkNames(names: string[]): void {
  if (names.length === 0) throw new ExamstackError('Add at least one PDF.');
  const seen = new Set<string>();
  for (const name of names) {
    const key = versionKey(name);
    if (key === '' || key.includes(',')) {
      throw new ExamstackError(
        `"${name}" cannot be used as a version name: it must not be empty or contain a comma.`,
      );
    }
    if (seen.has(key)) throw new ExamstackError(`Two PDFs are both called "${name}".`);
    seen.add(key);
  }
}

function pageWarnings(versions: ExamVersion[], sides: Sides): string[] {
  const warnings: string[] = [];

  const sizes: { size: PageSize; names: Set<string> }[] = [];
  for (const { name, pageSizes } of versions) {
    for (const size of pageSizes) {
      const known = sizes.find((entry) => samePaper(entry.size, size));
      if (known) known.names.add(name);
      else sizes.push({ size, names: new Set([name]) });
    }
  }
  if (sizes.length > 1) {
    const list = sizes.map(({ size, names }) => `${inMillimetres(size)} (${[...names].join(', ')})`);
    warnings.push(`Page sizes are mixed: ${list.join('; ')}.`);
  }

  const allPages = versions.flatMap((version) => version.pageSizes);
  if (sides === 'duplex' && allPages.some(isLandscape) && !allPages.every(isLandscape)) {
    warnings.push(
      'Portrait and landscape pages are mixed. Check on a test print that the backs are the right way up.',
    );
  }

  for (const { name, hasFormFields } of versions) {
    if (hasFormFields) {
      warnings.push(
        `Version ${name} has fillable form fields. Check in the output that their contents are visible.`,
      );
    }
  }
  return warnings;
}

/** Programs round A4 differently, so allow 3 points (about 1 mm). */
function samePaper(a: PageSize, b: PageSize): boolean {
  const [aShort, aLong] = [a.width, a.height].sort((x, y) => x - y) as [number, number];
  const [bShort, bLong] = [b.width, b.height].sort((x, y) => x - y) as [number, number];
  return Math.abs(aShort - bShort) <= 3 && Math.abs(aLong - bLong) <= 3;
}

function isLandscape(size: PageSize): boolean {
  return size.width > size.height;
}

function inMillimetres({ width, height }: PageSize): string {
  const mm = (points: number) => Math.round((points / 72) * 25.4);
  return `${mm(width)} × ${mm(height)} mm`;
}
