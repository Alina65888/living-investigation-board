// The page and all module imports share one cache version: otherwise a browser may combine a new
// app-v4.js with an old cached workspace-store.js and show a blank page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('module imports carry the same ?v= as index.html', () => {
  const dir = new URL('../docs/', import.meta.url);
  const v = readFileSync(new URL('index.html', dir), 'utf8').match(/app-v4\.js\?v=(\d+)/)[1];
  for (const f of readdirSync(dir).filter(f => f.endsWith('.js'))) {
    for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/from '(\.\/[^']+)'/g)) {
      assert.match(m[1], new RegExp(`\\.js\\?v=${v}$`), `${f} imports ${m[1]} without ?v=${v}`);
    }
  }
});

test('cache bump stays ahead of independently versioned entry pages', () => {
  const root = mkdtempSync(join(tmpdir(), 'living-assets-'));
  try {
    mkdirSync(join(root, 'scripts'));
    mkdirSync(join(root, 'docs'));
    copyFileSync(new URL('../scripts/bump-version.mjs', import.meta.url), join(root, 'scripts/bump-version.mjs'));
    const fixtures = {
      'index.html': '<link href="app-v20.css?v=106"><script src="app-v4.js?v=106"></script><script src="board-v8.js?v=106"></script>',
      'letters.html': '<link href="letters.css?v=109"><script src="letters.js?v=110"></script>',
      'app-v4.js': "import { value } from './workspace-store.js?v=106';\n",
      'letters.js': "import { value } from './workspace-store.js?v=106';\n",
      'workspace-store.js': 'export const value = 1;\n',
    };
    for (const [file, contents] of Object.entries(fixtures)) writeFileSync(join(root, 'docs', file), contents);
    execFileSync(process.execPath, [join(root, 'scripts/bump-version.mjs')], { cwd: root });
    for (const [file, contents] of Object.entries(fixtures)) {
      assert.equal(readFileSync(join(root, 'docs', file), 'utf8'), contents.replace(/\?v=\d+/g, '?v=111'), file);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
