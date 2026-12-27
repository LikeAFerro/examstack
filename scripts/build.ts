// Packs src/web and its libraries into one HTML file that works offline.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const root = join(import.meta.dirname, '..');

const bundle = await build({
  absWorkingDir: root,
  entryPoints: ['src/web/main.ts'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['chrome109', 'edge109', 'firefox115'],
  legalComments: 'none', // the full licences are added below
  metafile: true,
  write: false,
});
// "<!--" can change where the browser ends a script. The libraries only have it
// in strings and regular expressions, where the escaped form means the same.
const script = bundle.outputFiles[0]!.text.replaceAll('<!--', '\\x3C!--');
if (/<\/script/i.test(script)) throw new Error('The script would end its HTML element early');

// The security policy below cannot block WebRTC or moving to another address,
// so also refuse any code, ours or a library's, that could contact the network.
const forbidden =
  /\b(fetch|XMLHttpRequest|WebSocket|WebTransport|EventSource|sendBeacon|RTCPeerConnection|importScripts|location|eval)\b|window\.open|new Function/;
const found = forbidden.exec(script);
if (found) throw new Error(`The page must not contain "${found[0]}": it could send files away`);

const style = readText('src/web/style.css');

// The drawing has a wide margin; trim it, or it is too small in a browser tab.
const drawing = readText('src/web/logo.svg');
const trimmed = drawing.replace('viewBox="0 0 128 128"', 'viewBox="11 13.5 102 102"');
if (trimmed === drawing) throw new Error('The logo changed: set its trimmed viewBox again');
const logo = `data:image/svg+xml;base64,${Buffer.from(trimmed).toString('base64')}`;

const values: Record<string, string> = {
  // default-src 'none' blocks requests, and the hashes allow only our own code.
  // Images may only come from the page itself, which is what data: means.
  csp: `default-src 'none'; script-src '${hash(script)}'; style-src '${hash(style)}'; img-src data:; base-uri 'none'; form-action 'none'`,
  version: JSON.parse(readText('package.json')).version,
  logo,
  style,
  script,
  licences: escapeHtml(licences(Object.keys(bundle.metafile.inputs))),
};
const html = readText('src/web/index.html').replace(
  /\{\{(\w+)\}\}/g,
  (_, key: string) => values[key]!,
);
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/examstack.html'), html);
console.log(`dist/examstack.html: ${Math.round(Buffer.byteLength(html) / 1024)} KB`);

/**
 * Every notice that must travel with the bundle: our licence, all licence files
 * in the bundled packages, and copyright comments in the bundled source, since
 * the packages contain code ported from other projects.
 */
function licences(files: string[]): string {
  const packages = new Set(
    files.flatMap((file) => /^node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(file)?.[1] ?? []),
  );
  const texts = [`Examstack\n\n${readText('LICENSE')}`];
  for (const name of [...packages].sort()) {
    const folder = `node_modules/${name}`;
    const found = readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
      .filter((path) => /(^|[\\/])licen[cs]e[^\\/]*$/i.test(path))
      .sort();
    if (found.length === 0) throw new Error(`${name} has no licence file`);
    for (const path of found) texts.push(`${name}\n\n${readText(`${folder}/${path}`)}`);
  }

  const notices = new Set<string>();
  for (const file of files.filter((path) => path.endsWith('.js'))) {
    for (const [comment] of readText(file).matchAll(/\/\*[^]*?\*\/|(?:^\/\/.*\n)+/gm)) {
      if (/copyright/i.test(comment)) notices.add(comment.replace(/^\s*(\/\*|\*\/|\*|\/\/) ?/gm, '').trim());
    }
  }
  // The font data is compressed in the bundle; its notices are in the original
  // files. Adobe asks for this paragraph and for modifications to be stated.
  const fonts = 'node_modules/@cantoo/pdf-lib/src/packages/standard-fonts/font_metrics';
  const terms = readText(`${fonts}/MustRead.html`).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  notices.add(`${terms}\n(Modified: pdf-lib converted these files to compressed JSON.)`);
  for (const file of readdirSync(join(root, fonts)).filter((name) => name.endsWith('.afm'))) {
    const line = /^Comment (Copyright.*)$/m.exec(readText(`${fonts}/${file}`))?.[1];
    if (line) notices.add(`Font metrics: ${line.trim()}`);
  }
  texts.push(`Other code and data inside these packages\n\n${[...notices].join('\n\n')}`);
  texts.push(readText('licences/Apache-2.0.txt'));
  return texts.map((text) => text.trim()).join('\n\n----------\n\n');
}

function readText(path: string): string {
  // Browsers hash inline code with Unix line endings, but Git on Windows may
  // check files out with CRLF. A mismatch would make the page block itself.
  return readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n');
}

function hash(text: string): string {
  return `sha256-${createHash('sha256').update(text).digest('base64')}`;
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
}
