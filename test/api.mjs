// Chạy máy chủ thật (wrangler dev + D1 cục bộ) với CSDL trống rồi kiểm tra nghiệp vụ
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const B = 'http://localhost:8799', dir = mkdtempSync(tmpdir() + '/tk-');
const w = spawn('npx', ['wrangler', 'dev', '--port', '8799', '--persist-to', dir, '--var', 'SETUP_KEY:test-key'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; w.stdout.on('data', d => log += d); w.stderr.on('data', d => log += d);
const client = () => { let c = ''; return async (p, body, h = {}) => { const r = await fetch(B + '/api/' + p, { method: body ? 'POST' : 'GET', headers: { cookie: c, ...(body ? { 'content-type': 'application/json' } : {}), ...h }, body: body && JSON.stringify(body) }); const s = r.headers.get('set-cookie'); if (s) c = s.split(';')[0]; return { s: r.status, ...(await r.json()) }; }; };
try {
  for (let i = 0; i < 60; i++) { try { await fetch(B); break; } catch { await new Promise(r => setTimeout(r, 500)); } }
  const ad = client(), kh = client(), s1 = client(), s2 = client(), out = client();
  let r = await out('state'); assert.equal(r.s, 401); assert.equal(r.setup, true); assert.equal(r.products, undefined);
  assert.equal((await out('setup', { key: 'x', name: 'A', code: '11112222' })).s, 403);
  assert.equal((await ad('setup', { key: 'test-key', name: 'Quản trị', code: '11112222' })).s, 200);
  assert.equal((await out('setup', { key: 'test-key', name: 'B', code: '99998888' })).s, 403);
  for (const [n, role, code] of [['Kho', 'kho', '22223333'], ['Lan', 'sale', '33334444'], ['Minh', 'sale', '44445555']]) assert.equal((await ad('user', { name: n, role, code })).s, 200);
  assert.equal((await ad('user', { name: 'X', role: 'sale', code: '33334444' })).s, 400);
  // mã 4 số cho nhân viên, quản trị vẫn cần 8 số
  assert.equal((await ad('user', { name: 'Bốn', role: 'xem', code: '0427' })).s, 200); assert.equal((await client()('login', { code: '0427' })).s, 200);
  assert.equal((await ad('user', { name: 'X', role: 'admin', code: '1234' })).s, 400);
  const bon = (await ad('state')).users.find(u => u.name === 'Bốn'); assert.equal((await ad('user', { ...bon, role: 'admin' })).s, 400); assert.equal((await ad('user', { ...bon, active: true })).s, 200);
  assert.equal((await ad('user', { name: 'X', role: 'sale', code: '123' })).s, 400);
  await kh('login', { code: '22223333' }); await s1('login', { code: '33334444' }); await s2('login', { code: '44445555' });
  r = await kh('import', { mode: 'set', rows: [{ sku: 'A1', name: "Áo <b>'x'</b>", unit: 'cái', stock: 100, min_stock: 20 }, { sku: 'B1', name: 'Vải', unit: 'm', stock: 0.3, min_stock: 0 }] }); assert.equal(r.s, 200, JSON.stringify(r));
  const get = async (c = kh) => { const s = await c('state'); return { ...s, A: s.products.find(p => p.sku === 'A1'), B: s.products.find(p => p.sku === 'B1') }; };
  let s = await get(s1); assert.equal(s.A.stock, 100); assert.deepEqual([s.moves, s.users], [[], []]);
  const A = s.A.id, V = s.B.id;
  // quyền của sale
  for (const [p, b] of [['move', { id: A, type: 'in', qty: 5 }], ['product', { sku: 'z', name: 'z', unit: 'z', min_stock: 0, stock: 0 }], ['import', { rows: [] }], ['user', { name: 'h', role: 'admin', code: '88887777' }], ['settings', { oversell: true }], ['product/delete', { id: A }]]) assert.equal((await s1(p, b)).s, 403, p);
  assert.equal((await kh('user', { name: 'h', role: 'admin', code: '88887777' })).s, 403);
  // vai trò chỉ xem: thấy số tồn, không thấy đơn, không ghi được gì
  assert.equal((await ad('user', { name: 'Xem', role: 'xem', code: '55556666' })).s, 200); const xm = client(); assert.equal((await xm('login', { code: '55556666' })).s, 200);
  for (const [p, b] of [['order', { uid: 'x', customer: 'K', items: [{ id: A, qty: 1 }] }], ['order/close', { id: 1, status: 'cancelled' }], ['move', { id: A, type: 'in', qty: 5 }], ['user', { name: 'h', role: 'admin', code: '88887777' }]]) assert.equal((await xm(p, b)).s, 403, p);
  // đặt hàng, giữ hàng, gửi trùng
  const o = await s1('order', { uid: 'u1', customer: 'K', items: [{ id: A, qty: 85 }] }); assert.equal(o.s, 200, JSON.stringify(o));
  assert.equal((await s1('order', { uid: 'u1', customer: 'K', items: [{ id: A, qty: 85 }] })).id, o.id);
  s = await get(xm); assert.deepEqual([s.A.reserved, s.orders, s.moves, s.users], [85, [], [], []]);
  s = await get(); assert.deepEqual([s.A.stock, s.A.reserved, s.A.available], [100, 85, 15]);
  r = await s2('order', { uid: 'u2', customer: 'K', items: [{ id: V, qty: 0.1 }, { id: A, qty: 16 }] }); assert.equal(r.s, 409); assert.match(r.error, /còn 15/);
  s = await get(); assert.equal(s.B.reserved, 0); assert.equal(s.orders.length, 1);
  // hai sale cùng giành số cuối
  const race = await Promise.all([s1, s2].map((c, i) => c('order', { uid: 'r' + i, customer: 'R', items: [{ id: A, qty: 10 }] }))); assert.deepEqual(race.map(x => x.s).sort(), [200, 409]);
  // sửa đơn: phần đang giữ của chính đơn được tính lại; người khác không sửa/hủy được
  assert.equal((await s2('order', { id: o.id, customer: 'K', items: [{ id: A, qty: 1 }] })).s, 403);
  // tên sale: không ghi thì lấy tên người đặt, sửa thì đổi, sửa mà không gửi thì giữ
  const sale = async () => (await s1('state')).orders.find(x => x.id === o.id); const first = await sale(); assert.equal(first.sale, first.seller);
  assert.equal((await s1('order', { id: o.id, customer: 'K', sale: 'Chị Mẫu', items: [{ id: A, qty: 85 }] })).s, 200); assert.equal((await sale()).sale, 'Chị Mẫu');
  assert.equal((await s1('order', { id: o.id, customer: 'K', items: [{ id: A, qty: 85 }] })).s, 200); assert.equal((await sale()).sale, 'Chị Mẫu');
  assert.equal((await s2('order/close', { id: o.id, status: 'cancelled' })).s, 403);
  assert.equal((await s1('order/close', { id: o.id, status: 'done' })).s, 403);
  assert.equal((await s1('order', { id: o.id, customer: 'K2', items: [{ id: A, qty: 90 }] })).s, 200);
  r = await s1('order', { id: o.id, customer: 'K2', items: [{ id: A, qty: 91 }] }); assert.equal(r.s, 409); assert.match(r.error, /còn 90/);
  s = await get(); assert.deepEqual([s.A.reserved, s.A.available], [100, 0]);
  // xuất kho đúng một lần dù bấm đồng thời
  const ship = await Promise.all([kh, ad].map(c => c('order/close', { id: o.id, status: 'done' }))); assert.deepEqual(ship.map(x => x.s).sort(), [200, 409]);
  s = await get(); assert.deepEqual([s.A.stock, s.A.reserved, s.A.available], [10, 10, 0]); assert.equal(s.moves[0].after, 10);
  assert.equal((await s1('order', { id: o.id, customer: 'K', items: [{ id: A, qty: 1 }] })).s, 409);
  // nhập/xuất/kiểm kê, hủy, số lẻ
  assert.equal((await kh('move', { id: A, type: 'out', qty: 11 })).s, 409);
  await kh('move', { id: A, type: 'count', qty: 4 }); const o2 = s.orders.find(x => x.status === 'open').id;
  r = await kh('order/close', { id: o2, status: 'done' }); assert.equal(r.s, 409); assert.match(r.error, /thực tế 4/);
  s = await get(); assert.equal(s.A.available, -6); assert.equal(s.orders.filter(x => x.status === 'open').length, 1);
  assert.equal((await kh('product/delete', { id: A })).s, 409);
  await kh('order/close', { id: o2, status: 'cancelled' }); s = await get(); assert.equal(s.A.available, 4);
  for (const [u, q] of [['f1', .1], ['f2', .2]]) assert.equal((await s1('order', { uid: u, customer: 'F', items: [{ id: V, qty: q }] })).s, 200);
  s = await get(); assert.equal(s.B.available, 0);
  await kh('import', { mode: 'add', rows: [{ sku: 'a1', name: 'Áo mới', stock: 6 }] }); s = await get(); assert.deepEqual([s.A.stock, s.A.name, s.A.min_stock], [10, 'Áo mới', 20]);
  // file Excel có tồn âm: nhập được, nhập bù được, không xuất được
  assert.equal((await kh('import', { mode: 'set', rows: [{ line: 9, sku: 'N1', name: 'Âm', unit: 'm', stock: -2.5 }] })).s, 200);
  const N = async () => (await kh('state')).products.find(p => p.sku === 'N1'); assert.equal((await N()).stock, -2.5);
  assert.equal((await kh('move', { id: (await N()).id, type: 'in', qty: 1 })).s, 200); assert.equal((await N()).stock, -1.5);
  assert.equal((await kh('move', { id: (await N()).id, type: 'out', qty: 1 })).s, 409);
  await ad('settings', { oversell: true }); assert.equal((await s1('order', { uid: 'ov', customer: 'F', items: [{ id: A, qty: 99 }] })).s, 200);
  assert.equal((await kh('state?rev=' + (await kh('state')).rev)).same, true);
  // khóa tài khoản có hiệu lực ngay; chặn trang khác gửi lệnh; chặn dò mã
  const lan = (await ad('state')).users.find(u => u.name === 'Lan'); await ad('user', { ...lan, active: false }); assert.equal((await s1('state')).s, 401); assert.equal((await out('login', { code: '33334444' })).s, 401);
  assert.equal((await ad('settings', { oversell: true }, { origin: 'https://evil.example' })).s, 403);
  const burst = await Promise.all(Array.from({ length: 30 }, (_, i) => out('login', { code: String(9000 + i) }))); assert.equal(burst.filter(x => x.s === 401).length <= 10, true); r = await out('login', { code: '9999' }); assert.equal(r.s, 429); assert.equal((await out('login', { code: '22223333' })).s, 429);
  console.log('Tất cả kiểm tra đều đạt');
} catch (e) { console.error(e, log.slice(-3000)); process.exitCode = 1; } finally { process.kill(-w.pid); }
