// Bumps the cache version of the page and of every module import at once: node scripts/bump-version.mjs
// Browsers cache modules by URL; one shared ?v= keeps old and new files from being mixed after an update.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const dir = new URL('../docs/', import.meta.url);
const modules = readdirSync(dir).filter(f => f.endsWith('.js'));
const sources = new Map(['index.html', 'letters.html', ...modules].map(f => [f, readFileSync(new URL(f, dir), 'utf8')]));
const html = sources.get('index.html');
// Every entry page and module can already have a newer URL cached by browsers.
const next = Math.max(0, ...[...sources.values()].flatMap(src => [...src.matchAll(/\?v=(\d+)/g)].map(m => +m[1]))) + 1;
writeFileSync(new URL('index.html', dir), html.replace(/(app-v4\.js|board-v8\.js|investigation-board\.css|app-v20\.css|theme-v1\.css|window-controls\.css|action-buttons\.css|project-workspace\.css)\?v=\d+/g, `$1?v=${next}`));
for (const f of modules) {
  const src = sources.get(f);
  writeFileSync(new URL(f, dir), src.replace(/(from |import\()'\.\/([a-z0-9-]+)\.js(\?v=\d+)?'/g, `$1'./$2.js?v=${next}'`));
}
for (const f of ['letters.html']) {
  const path=new URL(f,dir);
  writeFileSync(path,sources.get(f).replace(/(letters\.(?:js|css)|window-controls\.css|action-buttons\.css)\?v=\d+/g, `$1?v=${next}`));
}
console.log('version', next);
