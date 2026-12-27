import { ExamstackError } from '../core/errors.ts';
import { type Job, planJob } from '../core/job.ts';
import { type ExamVersion, loadVersion } from '../core/pdf.ts';
import { type Sides, versionKey } from '../core/plan.ts';
import { pagesText, printAdvice, totalText } from '../core/summary.ts';

const OUTPUT_NAME = 'exams-to-print.pdf';

const drop = element('drop', HTMLElement);
const fileInput = element('files', HTMLInputElement);
const rejected = element('rejected', HTMLElement);
const versionList = element('versions', HTMLElement);
const orderInput = element('order', HTMLInputElement);
const repeatInput = element('repeat', HTMLInputElement);
const status = element('status', HTMLElement);
const warningList = element('warnings', HTMLElement);
const exportButton = element('export', HTMLButtonElement);
const result = element('result', HTMLElement);
const table = element('copies', HTMLTableElement);

let versions: ExamVersion[] = [];
let job: Job | undefined;

element('choose', HTMLElement).addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const files = [...(fileInput.files ?? [])];
  fileInput.value = ''; // so that choosing the same file again still counts
  void addFiles(files);
});

// Accept drops anywhere: outside a drop area the browser would open the PDF
// in place of this page.
document.addEventListener('dragover', (event) => {
  event.preventDefault();
  document.body.classList.add('dragging');
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dragging');
});
document.addEventListener('drop', (event) => {
  event.preventDefault();
  document.body.classList.remove('dragging');
  void addFiles([...(event.dataTransfer?.files ?? [])]);
});

orderInput.addEventListener('input', update);
repeatInput.addEventListener('input', update);
for (const radio of document.querySelectorAll('input[name=sides]')) {
  radio.addEventListener('change', update);
}
exportButton.addEventListener('click', () => void exportPdf());
update();

async function addFiles(files: File[]): Promise<void> {
  if (files.length === 0) return;
  rejected.replaceChildren();
  drop.setAttribute('aria-busy', 'true');
  // Browsers list dropped files in any order, so sort them to get A, B, C.
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const file of files) {
    try {
      const bytes = await readFile(file);
      const version = await loadVersion('', bytes, `“${file.name}”`);
      version.name = nextFreeName();
      versions.push(version);
      versionList.append(versionRow(version, file.name));
    } catch (error) {
      rejected.append(textElement('li', messageFor(error)));
    }
  }
  drop.removeAttribute('aria-busy');
  update();
}

async function readFile(file: File): Promise<Uint8Array> {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new ExamstackError(`“${file.name}” could not be opened. If it is a folder, drop the PDFs inside it.`);
  }
}

function nextFreeName(): string {
  const taken = new Set(versions.map((version) => versionKey(version.name)));
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  let number = letters.length;
  return letters.find((letter) => !taken.has(letter)) ?? nextNumber();

  function nextNumber(): string {
    do number++;
    while (taken.has(String(number)));
    return String(number);
  }
}

function versionRow(version: ExamVersion, fileName: string): HTMLElement {
  const name = document.createElement('input');
  name.type = 'text';
  name.value = version.name;
  name.autocomplete = 'off';
  name.setAttribute('aria-label', `Version name for ${fileName}`);
  name.addEventListener('input', () => {
    version.name = name.value.trim();
    update();
  });

  const remove = textElement('button', 'Remove');
  remove.setAttribute('type', 'button');
  remove.setAttribute('aria-label', `Remove ${fileName}`);
  remove.addEventListener('click', () => {
    versions = versions.filter((other) => other !== version);
    row.remove();
    element('choose', HTMLElement).focus();
    update();
  });

  const pages = textElement('span', `${version.pageCount} ${version.pageCount === 1 ? 'page' : 'pages'}`);
  pages.className = 'hint';
  const file = textElement('span', fileName);
  file.className = 'file';
  const row = document.createElement('li');
  row.append(name, file, pages, remove);
  return row;
}

/** Re-plans after every change, so the summary always matches the inputs. */
function update(): void {
  job = undefined;
  result.textContent = '';
  if (versions.length === 0 || orderInput.value.trim() === '') {
    status.textContent = 'Add your PDFs and the desk order to see how they will print.';
  } else {
    try {
      job = planJob(versions, {
        order: orderInput.value,
        repeat: repeatInput.value,
        sides: selectedSides(),
      });
      status.textContent = `${job.plan.copies.length} ${job.plan.copies.length === 1 ? 'copy' : 'copies'}: ${totalText(job.plan)}`;
    } catch (error) {
      status.textContent = messageFor(error);
    }
  }
  exportButton.disabled = !job;
  warningList.replaceChildren(...(job?.warnings ?? []).map((text) => textElement('li', text)));
  table.hidden = !job;
  table.tBodies[0]!.replaceChildren(
    ...(job?.plan.copies ?? []).map((copy) => {
      const row = document.createElement('tr');
      const cells = [copy.number, copy.version, copy.startPage, pagesText(copy), copy.sheets];
      row.append(...cells.map((cell) => textElement('td', String(cell))));
      return row;
    }),
  );
}

function selectedSides(): Sides {
  return document.querySelector('input[name=sides][value=single]:checked') ? 'single' : 'duplex';
}

async function exportPdf(): Promise<void> {
  const current = job;
  if (!current) return;
  exportButton.disabled = true;
  result.textContent = 'Creating the PDF…';
  let message: string;
  try {
    const bytes = await current.build();
    if (job !== current) return; // the inputs changed meanwhile
    download(bytes);
    message = `Created ${OUTPUT_NAME}. If your browser did not ask where to save it, look in your downloads. ${printAdvice(current.plan, current.flipEdge)}`;
  } catch (error) {
    message = messageFor(error);
  }
  if (job !== current) return;
  result.textContent = message;
  exportButton.disabled = false;
}

/** The browser saves it, and renames it if the file already exists. */
function download(bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = OUTPUT_NAME;
  link.click();
  // The browser may still be reading the data just after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function messageFor(error: unknown): string {
  if (error instanceof ExamstackError) return error.message;
  console.error(error);
  return 'Something went wrong inside Examstack. Reload the page and try again.';
}

function textElement(tag: string, text: string): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`#${id} is missing from the page`);
  return found;
}
