// Assembles the folder that goes into the site directory on the hosting (e.g. ~/www/zadachimantckd.ru):
//   the static app from ../docs + .htaccess + api/ (PHP). Run: node build.mjs  →  server/dist/site
// With ADMIN_EMAIL set in the environment it writes api/config.deploy.php as a first-install fallback. Existing api/config.php always wins.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const here = import.meta.dirname, out = resolve(here, 'dist/site');
rmSync(resolve(here, 'dist'), { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(resolve(here, '../docs'), out, { recursive: true, filter: src => !/\.md$/.test(src) });
cpSync(resolve(here, 'public'), out, { recursive: true, filter: src => !src.endsWith('/api/config.php') && !src.endsWith('/api/google-drive.local.php') && !/(?:^|\/)(?:living-hq-data|data|files|uploads|backups)(?:\/|$)/.test(src) && !/\.(?:sqlite|db)(?:-|$)/.test(src) });

const email = (process.env.ADMIN_EMAIL || '').trim();
if (email) {
  if (!/^[^@\s'\\]+@[^@\s'\\]+\.[^@\s'\\]+$/.test(email)) throw new Error('ADMIN_EMAIL does not look like an email');
  writeFileSync(resolve(out, 'api/config.deploy.php'), `<?php\n// First-install fallback only. Local api/config.php takes precedence.\nreturn ['admin_email' => '${email}', 'db' => ['driver' => 'sqlite'], 'data_dir' => ''];\n`);
}
for (const f of ['index.html', '.htaccess', 'api/index.php', 'api/lib.php', 'app-v4.js']) if (!existsSync(resolve(out, f))) throw new Error('Missing ' + f);
console.log(`Site folder ready: ${out}${email ? ' (with first-install config.deploy.php)' : ' (copy api/config.sample.php to api/config.php on the hosting)'}`);
