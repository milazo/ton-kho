// Gộp giao diện + lược đồ dữ liệu vào một file duy nhất: dist/worker.js
import { readFileSync as r, writeFileSync, mkdirSync } from 'node:fs';
const f = n => r(new URL('src/' + n, import.meta.url), 'utf8');
let out = f('worker.js');
for (const [k, n] of [['__PAGE__', 'page.html'], ['__CSS__', 'app.css'], ['__JS__', 'app.js'], ['__SCHEMA__', 'schema.sql']])
  out = out.replace(k, () => JSON.stringify(f(n)));
mkdirSync(new URL('dist', import.meta.url), { recursive: true });
writeFileSync(new URL('dist/worker.js', import.meta.url), out);
