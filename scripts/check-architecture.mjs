/**
 * Enforces runtime-boundary rules for the source tree:
 * - host/ may use Node + vscode APIs, but must not import webview/ modules.
 * - webview/ must not import vscode, Node builtins, or host/ modules.
 * - shared/ must remain runtime-agnostic (no vscode, Node builtins, host/ or webview/).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const srcRoot = path.join(repoRoot, 'src');

const IMPORT_RE = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const NODE_BUILTIN_RE = /^(?:node:|fs$|path$|crypto$|url$|os$|util$|events$|stream$|buffer$|child_process$|worker_threads$|module$)/;

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full));
    } else if (entry.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

function toPosix(filePath) {
  return filePath.split(path.sep).join('/');
}

function classifyTarget(filePath, specifier) {
  if (!specifier.startsWith('.')) {
    return undefined;
  }
  const resolved = path.resolve(path.dirname(filePath), specifier);
  const rel = toPosix(path.relative(srcRoot, resolved));
  if (rel.startsWith('host/')) return 'host';
  if (rel.startsWith('webview/')) return 'webview';
  if (rel.startsWith('shared/')) return 'shared';
  return undefined;
}

const violations = [];

for (const file of walk(srcRoot)) {
  const relFile = toPosix(path.relative(srcRoot, file));
  const boundary = relFile.split('/')[0];
  if (!['host', 'webview', 'shared'].includes(boundary) && relFile !== 'extension.ts') {
    continue;
  }
  const content = fs.readFileSync(file, 'utf8');
  for (const match of content.matchAll(IMPORT_RE)) {
    const specifier = match[1];
    if (!specifier) continue;

    const line = content.slice(0, match.index).split(/\r?\n/).length;
    const location = `src/${relFile}:${line}`;

    if (boundary === 'host' && relFile !== 'extension.ts') {
      if (classifyTarget(file, specifier) === 'webview') {
        violations.push(`${location}: host/ must not import webview/ (${specifier})`);
      }
    }

    if (boundary === 'webview') {
      if (specifier === 'vscode' || specifier.startsWith('vscode/')) {
        violations.push(`${location}: webview/ must not import vscode (${specifier})`);
      }
      if (NODE_BUILTIN_RE.test(specifier)) {
        violations.push(`${location}: webview/ must not import Node builtins (${specifier})`);
      }
      if (classifyTarget(file, specifier) === 'host') {
        violations.push(`${location}: webview/ must not import host/ (${specifier})`);
      }
    }

    if (boundary === 'shared') {
      if (specifier === 'vscode' || specifier.startsWith('vscode/')) {
        violations.push(`${location}: shared/ must not import vscode (${specifier})`);
      }
      if (NODE_BUILTIN_RE.test(specifier)) {
        violations.push(`${location}: shared/ must not import Node builtins (${specifier})`);
      }
      const target = classifyTarget(file, specifier);
      if (target === 'host' || target === 'webview') {
        violations.push(`${location}: shared/ must not import ${target}/ (${specifier})`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error('Architecture boundary violations:\n' + violations.join('\n'));
  process.exit(1);
}

console.log('Architecture boundary check passed.');
