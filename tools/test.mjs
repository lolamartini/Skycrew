// Runs the checks of web/tests.html from the command line: node tools/test.mjs
// The pure modules need no browser, so the page's script is run here with a stand-in for the page.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const html = readFileSync(join(web, 'tests.html'), 'utf8');
const script = html.slice(html.indexOf('<script type="module">') + 22, html.lastIndexOf('</script>'));
const out = { textContent: '' };
globalThis.document = { getElementById: () => out };
globalThis.window = globalThis; const listen = () => {}; globalThis.addEventListener ??= listen; globalThis.removeEventListener ??= listen;
if (!Object.getOwnPropertyDescriptor(globalThis, 'localStorage')?.value) Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, configurable: true });
const file = join(web, '.tests-run.mjs');
writeFileSync(file, script);
try { await import(pathToFileURL(file).href); } finally { rmSync(file, { force: true }); }
const lines = out.textContent.split('\n'), bad = lines.filter((l) => l.startsWith('FAIL'));
if (process.argv.includes('--all')) console.log(out.textContent); else { for (const l of bad) console.log(l); console.log(lines[lines.length - 1]); }
process.exit(bad.length || !/PASSED/.test(lines[lines.length - 1]) ? 1 : 0);
