// Root-cause guard: catches broken syntax AND the heredoc/escape artifacts that
// previously slipped through (code written via shell/heredoc or code-gen tools
// gets double-escaped, producing files that browsers refuse to execute).
// Usage: node site/check-syntax.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const SKIP_DIRS = new Set(['fonts', 'assets', 'node_modules', '.github']);
const VENDOR_DIRS = new Set(['vendor']); // syntax-checked, but skipped by the artifact scan (minified code)
const TARGETS = ['.js', '.mjs'];

function collect(dir, underVendor = false) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const isVendor = underVendor || VENDOR_DIRS.has(entry.name);
    if (entry.isDirectory()) {
      if (!underVendor && SKIP_DIRS.has(entry.name)) continue;
      files.push(...collect(full, isVendor));
    } else if (TARGETS.some(ext => entry.name.endsWith(ext))) {
      files.push({ path: full, vendor: isVendor });
    }
  }
  return files;
}

// Signatures of escaped-code bugs: the file bytes contain TWO or more backslash
// characters right before n/r/t/f/u or a unicode escape, or HTML entities leak
// into JS source. A single-backslash escape (such as a normal string literal
// newline) is legitimate and ignored. Any multi-backslash hit means the file
// passed through an escaping layer and must not be shipped.
const ARTIFACT_PATTERNS = [
  { re: /\\{2,}[nrtfu]/, label: 'doubled backslash before a control-char escape' },
  { re: /\\{2,}u[0-9a-fA-F]{4}/, label: 'doubled backslash before a unicode escape' },
  { re: new RegExp('&' + '(amp|lt|gt|quot|#\\d+);'), label: 'HTML entity inside JS source' },
];

const files = collect(root);
let failed = false;

for (const { path: file, vendor } of files) {
  const rel = file.slice(root.length + 1);
  const source = readFileSync(file, 'utf8');

  // 1) Real syntax check: parse every file as ESM through the current Node.
  const check = spawnSync(process.execPath, ['--input-type=module', '--check'], {
    input: source,
    encoding: 'utf8',
  });
  if (check.status !== 0) {
    failed = true;
    console.error(`SYNTAX FAIL  ${rel}`);
    console.error(String(check.stderr).trim());
    continue;
  }

  // 2) Artifact scan (first-party code only — minified vendor code legitimately
  //    contains multi-backslash sequences): catch escape bugs while they parse.
  const lines = source.split('\n');
  const hits = [];
  if (!vendor) {
    lines.forEach((line, i) => {
      for (const { re, label } of ARTIFACT_PATTERNS) {
        if (re.test(line)) hits.push(`  line ${i + 1}: ${label} -> ${line.trim().slice(0, 90)}`);
      }
    });
  }
  if (hits.length) {
    failed = true;
    console.error(`ARTIFACT FAIL ${rel} (file was written through an escaping layer)`);
    console.error(hits.join('\n'));
    continue;
  }

  console.log(`OK            ${rel}${vendor ? ' (syntax only, vendor)' : ''}`);
}

if (failed) {
  console.error('check-syntax: FAILED — do not deploy. Files must be written directly (Write tool / editor), never through shell heredocs.');
  process.exit(1);
}
console.log(`check-syntax: all ${files.length} files clean (syntax + escape artifacts).`);
