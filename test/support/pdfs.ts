// Synthetic input PDFs. Every page carries a unique label such as "A-p1".
import {
  degrees,
  PDFDocument,
  PDFName,
  type PDFObject,
  PDFString,
  rgb,
  StandardFonts,
} from '@cantoo/pdf-lib';

export const A4: [number, number] = [595, 842];
export const A5: [number, number] = [420, 595];

export interface PageSpec {
  size?: [number, number];
  rotate?: number;
  /** x, y, width, height */
  crop?: [number, number, number, number];
  userUnit?: number;
}

export async function makeDoc(label: string, pages: number | PageSpec[]): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const specs = typeof pages === 'number' ? Array.from({ length: pages }, () => ({})) : pages;
  for (const [index, spec] of (specs as PageSpec[]).entries()) {
    const page = doc.addPage(spec.size ?? A4);
    page.drawText(`${label}-p${index + 1}`, { x: 120, y: 200, size: 30, font });
    // An off-centre box makes any wrong rotation or shift visible in pixels.
    page.drawRectangle({ x: 130, y: 300, width: 60, height: 20 + index * 10, color: rgb(0, 0, 0) });
    if (spec.rotate) page.setRotation(degrees(spec.rotate));
    if (spec.crop) page.setCropBox(...spec.crop);
    if (spec.userUnit) page.node.set(PDFName.of('UserUnit'), doc.context.obj(spec.userUnit));
  }
  return doc;
}

export async function makePdf(label: string, pages: number | PageSpec[]): Promise<Uint8Array> {
  return (await makeDoc(label, pages)).save();
}

export async function encryptedPdf(passwords: {
  ownerPassword: string;
  userPassword?: string;
}): Promise<Uint8Array> {
  const doc = await makeDoc('SECRET', 2);
  doc.encrypt(passwords);
  return doc.save();
}

/** Two pages with a "LAYERTEXT" layer whose visibility settings are given. */
export async function layeredPdf(settings: {
  defaults?: (layer: PDFObject) => Record<string, PDFObject | PDFObject[] | string>;
  printState?: string;
  viewState?: string;
  /** A visibility rule (OCMD) over the layer, as its own object or inline. */
  rule?: { P?: string; VE?: (layer: PDFObject) => unknown };
  inline?: boolean;
}): Promise<Uint8Array> {
  const doc = await makeDoc('L', 2);
  const layer = doc.context.register(
    doc.context.obj({
      Type: 'OCG',
      Name: PDFString.of('Answers'),
      Usage: {
        ...(settings.printState && { Print: { PrintState: settings.printState } }),
        ...(settings.viewState && { View: { ViewState: settings.viewState } }),
      },
    }),
  );
  if (settings.rule) {
    const { P, VE } = settings.rule;
    const rule = doc.context.obj({
      Type: 'OCMD',
      OCGs: [layer],
      ...(P && { P }),
      ...(VE && { VE: VE(layer) }),
    } as never);
    const entry = settings.inline ? rule : doc.context.register(rule);
    doc.getPage(0).node.Resources()!.set(PDFName.of('Properties'), doc.context.obj({ R: entry }));
  }
  const defaults = settings.defaults?.(layer) ?? {};
  doc.catalog.set(
    PDFName.of('OCProperties'),
    doc.context.obj({ OCGs: [layer], D: defaults } as never),
  );
  return doc.save();
}

export async function xfaPdf(): Promise<Uint8Array> {
  const doc = await makeDoc('X', 1);
  doc.catalog.set(
    PDFName.of('AcroForm'),
    doc.context.obj({ Fields: [], XFA: PDFString.of('<xdp/>') } as never),
  );
  return doc.save();
}

export async function formPdf(): Promise<Uint8Array> {
  const doc = await makeDoc('F', 1);
  const field = doc.getForm().createTextField('name');
  field.setText('FIELDVALUE');
  field.addToPage(doc.getPage(0), { x: 100, y: 500, width: 200, height: 30 });
  return doc.save();
}
