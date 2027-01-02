import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const workflow = await readFile(new URL('../.github/workflows/deploy-hosting.yml',import.meta.url),'utf8');

test('manual hosting artifact excludes bootstrap configuration from the deployment tree',()=>{
  const artifact = workflow.match(/uses: actions\/upload-artifact@[^\n]+\n([\s\S]*?)(?=\n {6}- name:)/)?.[1];
  assert.ok(artifact,'a downloadable artifact is available for manual installations');
  assert.match(artifact,/path: \|\n\s+server\/dist\/site\/\n\s+!server\/dist\/site\/api\/config\.deploy\.php\s*$/m);
  assert.match(artifact,/include-hidden-files: true/,'manual installations include .htaccess');
  assert.equal((workflow.match(/local-dir: server\/dist\/site\//g)||[]).length,2,'both existing transport steps keep the full deployment tree');
});
