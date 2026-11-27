import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';
import { templates } from './plan.js';
// One-shot offline preparation tool; no network changes.
const [input, output] = process.argv.slice(2);
try {
  if (!input || !output || process.argv.length !== 4 || !isAbsolute(output)) throw Error('Usage: node cli.js PLAN.json /absolute/private/output');
  const directory = resolve(output), cwd = resolve(process.cwd());
  if (directory === cwd || directory.startsWith(cwd + sep)) throw Error('Output must be outside current project directory');
  const files = templates(JSON.parse(await readFile(input,'utf8')));
  await mkdir(directory, { mode:0o700, recursive:false });
  for (const [name, value] of Object.entries(files)) await writeFile(resolve(directory,name),value,{mode:0o600,flag:'wx'});
  console.log('Offline templates created; no network changes were made.');
} catch (error) {
  console.error(error instanceof Error && error.message.startsWith('Usage:') ? error.message : 'Template preparation failed. Check validated plan and use a new private output directory.');
  process.exitCode = 1;
}
