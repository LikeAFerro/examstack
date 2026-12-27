#!/usr/bin/env node
import { readFile, rm, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { ExamstackError } from './core/errors.ts';
import { type Job, prepareJob } from './core/job.ts';
import type { Plan } from './core/plan.ts';
import { pagesText, printAdvice, totalText } from './core/summary.ts';

const USAGE = `Combine exam versions into one PDF, printed in desk order.

Usage:
  examstack A=a.pdf B=b.pdf --order A,B,A --out print.pdf
  examstack A=a.pdf B=b.pdf --order A,B,A --preview

Options:
  --order         Versions in desk order, separated by commas
  --repeat        Go through the order this many times (default 1)
  --out           PDF to create; an existing file is never overwritten
  --single-sided  For printers without duplex: no blank pages are added
  --preview       Show the summary without writing anything
  --help          Show this text
`;

async function main(args: string[]): Promise<void> {
  const { values, positionals } = readArguments(args);
  if (values.help || args.length === 0) {
    process.stdout.write(USAGE);
    return;
  }
  if (!values.order) throw new ExamstackError('Add the order, for example: --order A,B,A');
  if (!values.out && !values.preview) {
    throw new ExamstackError('Add --out print.pdf to create the file, or --preview to only see the summary.');
  }

  const inputs = [];
  for (const { name, path } of positionals.map(splitInput)) {
    inputs.push({ name, bytes: await readInput(name, path) });
  }

  const job = await prepareJob(inputs, {
    order: values.order,
    repeat: values.repeat ?? '1',
    sides: values['single-sided'] ? 'single' : 'duplex',
  });
  for (const warning of job.warnings) console.error(`Warning: ${warning}`);
  console.log(formatSummary(job.plan));
  if (values.preview) {
    console.log('\nPreview only: no file was written.');
  } else {
    await writeOutput(values.out!, job);
    console.log(`\nCreated ${values.out}. ${printAdvice(job.plan, job.flipEdge)}`);
  }
}

function readArguments(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        order: { type: 'string' },
        repeat: { type: 'string' },
        out: { type: 'string' },
        'single-sided': { type: 'boolean' },
        preview: { type: 'boolean' },
        help: { type: 'boolean' },
      },
    });
  } catch (error) {
    throw new ExamstackError(`${(error as Error).message}\nRun with --help to see the options.`);
  }
}

function splitInput(argument: string): { name: string; path: string } {
  const equals = argument.indexOf('=');
  const name = argument.slice(0, equals);
  const path = argument.slice(equals + 1);
  if (equals < 1 || path === '') {
    throw new ExamstackError(`"${argument}" should name a version and its file, for example A=exam-a.pdf`);
  }
  return { name, path };
}

async function readInput(name: string, path: string): Promise<Uint8Array> {
  try {
    return await readFile(path);
  } catch (error) {
    throw new ExamstackError(`Cannot open the file for version ${name}: ${reason(error)}`);
  }
}

async function writeOutput(path: string, job: Job): Promise<void> {
  const bytes = await job.build();
  try {
    // "wx" makes the system refuse if the file exists, inputs included.
    await writeFile(path, bytes, { flag: 'wx' });
  } catch (error) {
    if (code(error) === 'EEXIST') {
      throw new ExamstackError(`${path} already exists, so nothing was written. Choose another name for --out.`);
    }
    // These mean the file was created but not finished, so it is ours to remove.
    if (['ENOSPC', 'EDQUOT', 'EFBIG', 'EIO'].includes(code(error) ?? '')) await rm(path, { force: true });
    throw new ExamstackError(`Cannot write the output: ${reason(error)}`);
  }
}

function formatSummary(plan: Plan): string {
  const rows = [
    ['Copy', 'Version', 'Starts on page', 'Pages', 'Sheets'],
    ...plan.copies.map((copy) => [
      String(copy.number),
      copy.version,
      String(copy.startPage),
      pagesText(copy),
      String(copy.sheets),
    ]),
  ];
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  const table = rows.map((row) =>
    row.map((cell, column) => cell.padEnd(widths[column]!)).join('  ').trimEnd(),
  );
  return [...table, '', `Total: ${totalText(plan)}`].join('\n');
}

function code(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof ExamstackError)) throw error;
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
}
