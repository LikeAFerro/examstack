// The only module that knows about the PDF library, so it can be replaced.
import {
  Duplex,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFObject,
  type PDFPage,
} from '@cantoo/pdf-lib';
import { ExamstackError } from './errors.ts';
import { type Plan, versionKey } from './plan.ts';

/** Printed page size in points (1/72 inch), as the reader sees it. */
export interface PageSize {
  width: number;
  height: number;
}

export interface ExamVersion {
  name: string;
  pageCount: number;
  pageSizes: PageSize[];
  hasFormFields: boolean;
  doc: PDFDocument;
}

/**
 * Opens one version, refusing anything that might not print as it looks.
 * `subject` is what error messages call the file.
 */
export async function loadVersion(
  name: string,
  bytes: Uint8Array,
  subject = `Version ${name}`,
): Promise<ExamVersion> {
  const doc = await parse(subject, bytes);
  rejectUnsupported(subject, doc);
  try {
    const pages = doc.getPages();
    if (pages.length === 0) throw new Error('no pages');
    return {
      name,
      pageCount: pages.length,
      pageSizes: pages.map(visibleSize),
      hasFormFields: pages.some(hasFormField),
      doc,
    };
  } catch {
    throw unreadable(subject);
  }
}

/** Writes the planned copies, in order, into one new PDF. */
export async function buildPdf(plan: Plan, versions: ExamVersion[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();

  // All copies of a version are made in one copyPages call: pages copied
  // together share fonts and images, so 30 copies stay about as small as one.
  const pagesByVersion = new Map<string, PDFPage[]>();
  for (const version of versions) {
    const key = versionKey(version.name);
    const uses = plan.copies.filter((copy) => versionKey(copy.version) === key).length;
    const indices = Array.from(
      { length: uses * version.pageCount },
      (_, i) => i % version.pageCount,
    );
    pagesByVersion.set(key, await out.copyPages(version.doc, indices));
  }

  for (const copy of plan.copies) {
    const pages = pagesByVersion.get(versionKey(copy.version))!.splice(0, copy.pageCount);
    for (const page of pages) out.addPage(page);
    if (copy.blankAdded) addBlankLike(out, pages.at(-1)!);
  }

  // A hint only: some PDF readers preselect this in the print dialog.
  out.catalog
    .getOrCreateViewerPreferences()
    .setDuplex(plan.sides === 'duplex' ? Duplex.DuplexFlipLongEdge : Duplex.Simplex);
  return out.save();
}

async function parse(subject: string, bytes: Uint8Array): Promise<PDFDocument> {
  try {
    // By default the library skips damaged objects, which would silently drop
    // questions from an exam. Strict mode makes it fail instead.
    const doc = await PDFDocument.load(bytes, {
      throwOnInvalidObject: true,
      updateMetadata: false,
      ignoreEncryption: true,
    });
    if (doc.isEncrypted) throw encrypted(subject);
    // A file cut off exactly between two objects still parses, but has no end marker.
    if (!endsLikeAPdf(bytes)) throw unreadable(subject);
    return doc;
  } catch (error) {
    if (error instanceof ExamstackError) throw error;
    // Encryption also makes objects look damaged, so find out which it was.
    throw (await isEncrypted(bytes)) ? encrypted(subject) : unreadable(subject);
  }
}

async function isEncrypted(bytes: Uint8Array): Promise<boolean> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    return doc.isEncrypted;
  } catch {
    return false;
  }
}

function endsLikeAPdf(bytes: Uint8Array): boolean {
  return new TextDecoder('latin1').decode(bytes.subarray(-1024)).includes('%%EOF');
}

function rejectUnsupported(subject: string, doc: PDFDocument): void {
  const form = lookupDict(doc.catalog, 'AcroForm');
  if (form?.has(PDFName.of('XFA'))) {
    throw new ExamstackError(
      `${subject} is an Adobe XFA form, which is not supported. Print it to a new PDF and use that file.`,
    );
  }
  // Layer visibility is stored outside the pages and is lost when they are
  // copied, so a hidden layer (an answer key, say) would be printed.
  if (hasHiddenLayer(doc)) {
    throw new ExamstackError(
      `${subject} has hidden or non-printing layers, which would become visible. Print it to a new PDF and use that file.`,
    );
  }
}

function hasHiddenLayer(doc: PDFDocument): boolean {
  const layers = lookupDict(doc.catalog, 'OCProperties');
  if (!layers) return false;

  const defaults = lookupDict(layers, 'D');
  const baseState = defaults?.lookup(PDFName.of('BaseState'));
  if (baseState && baseState !== PDFName.of('ON')) return true;
  if ((lookupArray(defaults, 'OFF')?.size() ?? 0) > 0) return true;

  const groups = lookupArray(layers, 'OCGs');
  return items(groups).some((group) => {
    const print = lookupDict(lookupDict(group, 'Usage'), 'Print');
    return print?.lookup(PDFName.of('PrintState')) === PDFName.of('OFF');
  });
}

function hasFormField(page: PDFPage): boolean {
  return items(page.node.Annots()).some(
    (annotation) =>
      annotation instanceof PDFDict &&
      annotation.lookup(PDFName.of('Subtype')) === PDFName.of('Widget'),
  );
}

function visibleSize(page: PDFPage): PageSize {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  const unit = Number(page.node.lookup(PDFName.of('UserUnit'))?.toString() ?? 1);
  // The crop box only counts where it overlaps the media box.
  const width = overlap(media.x, media.width, crop.x, crop.width) * unit;
  const height = overlap(media.y, media.height, crop.y, crop.height) * unit;
  if (!(width > 0 && height > 0)) throw new Error('page without a size');
  const sideways = Math.abs(page.getRotation().angle) % 180 === 90;
  return sideways ? { width: height, height: width } : { width, height };
}

function overlap(startA: number, lengthA: number, startB: number, lengthB: number): number {
  return Math.min(startA + lengthA, startB + lengthB) - Math.max(startA, startB);
}

function addBlankLike(out: PDFDocument, page: PDFPage): void {
  const blank = out.addPage();
  for (const entry of ['MediaBox', 'CropBox', 'Rotate', 'UserUnit']) {
    const key = PDFName.of(entry);
    const value = page.node.get(key);
    if (value) blank.node.set(key, value);
    else blank.node.delete(key);
  }
}

function lookupDict(parent: PDFObject | undefined, key: string): PDFDict | undefined {
  const value = parent instanceof PDFDict ? parent.lookup(PDFName.of(key)) : undefined;
  return value instanceof PDFDict ? value : undefined;
}

function lookupArray(parent: PDFDict | undefined, key: string): PDFArray | undefined {
  const value = parent?.lookup(PDFName.of(key));
  return value instanceof PDFArray ? value : undefined;
}

function items(array: PDFArray | undefined): (PDFObject | undefined)[] {
  return Array.from({ length: array?.size() ?? 0 }, (_, i) => array!.lookup(i));
}

function encrypted(subject: string): ExamstackError {
  return new ExamstackError(
    `${subject} is encrypted or password-protected. Export it again without protection, including printing or editing restrictions.`,
  );
}

function unreadable(subject: string): ExamstackError {
  return new ExamstackError(
    `${subject} could not be read: it is damaged, incomplete or not a PDF. Export it again.`,
  );
}
