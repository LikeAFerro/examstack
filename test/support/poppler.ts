// Reads PDFs with Poppler, so the library under test does not check itself.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ReadPage {
  text: string;
  /** From pdfinfo, for example "595 x 842 pts (A4)". */
  size: string;
  rotation: string;
  /** Raw greyscale rendering, including its dimensions. */
  pixels: Buffer;
  isWhite: boolean;
}

export function readPages(pdf: Uint8Array): ReadPage[] {
  const dir = mkdtempSync(join(tmpdir(), 'examstack-test-'));
  try {
    const file = join(dir, 'in.pdf');
    writeFileSync(file, pdf);
    const info = run('pdfinfo', ['-f', '1', '-l', '-1', file]);
    // pdftotext ends every page with a form feed.
    const texts = run('pdftotext', [file, '-']).split('\f').slice(0, -1);
    run('pdftoppm', ['-r', '36', '-gray', '-cropbox', file, join(dir, 'page')]);
    const images = readdirSync(dir).filter((name) => name.endsWith('.pgm')).sort();
    if (images.length !== texts.length) throw new Error('Poppler tools disagree on page count');

    return texts.map((text, index) => {
      const field = (name: string) =>
        new RegExp(`^Page +${index + 1} ${name}: +(.*)$`, 'm').exec(info)?.[1] ?? 'missing';
      const pixels = readFileSync(join(dir, images[index]!));
      const [, width, height] = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(pixels.toString('latin1', 0, 40))!;
      const body = pixels.subarray(pixels.length - Number(width) * Number(height));
      return {
        text: text.trim(),
        size: field('size'),
        rotation: field('rot'),
        pixels,
        isWhite: body.every((value) => value === 255),
      };
    });
  } finally {
    rmSync(dir, { recursive: true });
  }
}

function run(command: string, args: string[]): string {
  // Poppler writes Windows line endings on Windows.
  return execFileSync(command, args, { encoding: 'utf8' }).replaceAll('\r\n', '\n');
}
