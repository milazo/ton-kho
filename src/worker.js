const PAGE = __PAGE__;
const CSS = __CSS__;
const JS = __JS__;
const SCHEMA = __SCHEMA__;

const DAY = 864e5, WINDOW = 15 * 60e3, MAX_IP_FAILS = 10, MAX_ALL_FAILS = 300;
const SEC = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};
class Err extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = m => { throw new Err(400, m); };
const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SEC, ...h } });
const asset = (body, type) => new Response(body, { headers: { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-cache', ...SEC } });
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const hashCode = async (pepper, code) => {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(code)));
};
const text = (v, label, max, need = true) => {
  v = typeof v === 'string' ? v.trim() : '';
  if (need && !v) bad(`Chưa nhập ${label}`);
  if (v.length > max) bad(`${label} quá dài (tối đa ${max} ký tự)`);
  return v;
};
const num = (v, label, min = 0) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > 1e9) bad(`${label} không hợp lệ`);
  return Math.round(v * 1000) / 1000;
};
const qty = v => { const n = num(v, 'Số lượng'); return n > 0 ? n : bad('Số lượng phải lớn hơn 0'); };
const id = v => Number.isSafeInteger(v) && v > 0 ? v : bad('Mã bản ghi không hợp lệ');
const codeOf = (v, admin) => (admin ? /^\d{8,12}$/ : /^\d{4,12}$/).test(v ?? '') ? v : bad(admin ? 'Mã số quản trị phải gồm 8–12 chữ số' : 'Mã số phải gồm ít nhất 4 chữ số');
const roleOf = v => ['admin', 'kho', 'sale', 'xem'].includes(v) ? v : bad('Vai trò không hợp lệ');

let ready;
// Kho dữ liệu tạo từ bản cũ chưa có cột sale: thêm vào, giữ nguyên đơn đã có
const addSale = async db => {
  if (await db.prepare("SELECT 1 x FROM pragma_table_info('orders') WHERE name='sale'").first()) return;
  await db.prepare("ALTER TABLE orders ADD COLUMN sale TEXT NOT NULL DEFAULT ''").run().catch(e => { if (!/duplicate column/i.test(e.message)) throw e; });
};
const init = db => ready ??= db.batch(SCHEMA.split('--;;').map(s => db.prepare(s.trim()))).then(() => addSale(db)).catch(e => { ready = null; throw e; });
const REV = "UPDATE settings SET value=value+1 WHERE key='rev'";

async function api(req, env, path) {
  const db = env.DB, q = (s, ...a) => db.prepare(s).bind(...a);
  const write = async (...st) => { const r = await db.batch([...st, q(REV)]); return r; };
  const now = Date.now();
  const pepper = () => q("SELECT value FROM settings WHERE key='pepper'").first('value');
  let body = {};
  if (req.method === 'POST') {
    const origin = req.headers.get('origin');
    if (origin && origin !== new URL(req.url).origin) throw new Err(403, 'Yêu cầu bị từ chối');
    if (!(req.headers.get('content-type') || '').startsWith('application/json')) bad('Yêu cầu không hợp lệ');
    const raw = await req.text();
    if (raw.length > 1e6) bad('Dữ liệu quá lớn, hãy chia nhỏ');
    try { body = JSON.parse(raw); } catch { bad('Yêu cầu không hợp lệ'); }
    if (!body || typeof body !== 'object') bad('Yêu cầu không hợp lệ');
  } else if (req.method !== 'GET' || path !== 'state') throw new Err(404, 'Không tìm thấy');

  const cookie = (v, age) => ({ 'set-cookie': `s=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}` });
  const token = /(?:^|;\s*)s=([0-9a-f]{64})/.exec(req.headers.get('cookie') || '')?.[1];
  const startSession = async uid => {
    const t = hex(crypto.getRandomValues(new Uint8Array(32)));
    await db.batch([q('DELETE FROM sessions WHERE expires<?', now), q('INSERT INTO sessions VALUES(?,?,?)', await sha(t), uid, now + 30 * DAY)]);
    return json({ ok: true }, 200, cookie(t, 30 * 86400));
  };
  // Chống dò mã: ghi lượt thử trước khi kiểm tra, đúng thì xóa, để gửi dồn cùng lúc cũng không vượt giới hạn.
  // Mã ngắn (nhân viên) dễ đoán nên có thêm giới hạn theo ngày.
  const guard = async short => {
    const raw = req.headers.get('cf-connecting-ip') || 'local';
    const ip = raw.includes(':') ? raw.split(':').slice(0, 4).join(':') : raw;
    const [, r] = await db.batch([q('DELETE FROM login_fails WHERE at<?', now - DAY),
      q(`INSERT INTO login_fails SELECT ?1,?2 FROM (SELECT COUNT(*) dn, COALESCE(SUM(ip=?1),0) dm, COALESCE(SUM(at>?3),0) n, COALESCE(SUM(ip=?1 AND at>?3),0) mine FROM login_fails)
        WHERE mine<${MAX_IP_FAILS} AND n<${short ? 100 : MAX_ALL_FAILS}${short ? ' AND dm<30 AND dn<500' : ''} RETURNING rowid AS rid`, ip, now, now - WINDOW)]);
    const rid = r.results[0]?.rid;
    if (!rid) throw new Err(429, 'Nhập sai quá nhiều lần. Hãy thử lại sau 15 phút, nếu vẫn không được thì báo quản trị.');
    return () => q('DELETE FROM login_fails WHERE rowid=? AND ip=? AND at=?', rid, ip, now).run();
  };

  if (path === 'setup') {
    if (await q('SELECT 1 FROM users').first()) throw new Err(403, 'Phần mềm đã được thiết lập');
    if (!env.SETUP_KEY) throw new Err(403, 'Chưa cấu hình SETUP_KEY trên máy chủ');
    const ok = await guard();
    if (await sha(String(body.key)) !== await sha(env.SETUP_KEY)) throw new Err(403, 'Khóa thiết lập không đúng');
    const name = text(body.name, 'tên', 80), h = await hashCode(await pepper(), codeOf(body.code, true));
    const u = await q("INSERT INTO users(name,role,code_hash) SELECT ?,'admin',? WHERE NOT EXISTS(SELECT 1 FROM users) RETURNING id", name, h).first();
    if (!u) throw new Err(403, 'Phần mềm đã được thiết lập');
    await ok();
    return startSession(u.id);
  }
  if (path === 'login') {
    const code = String(body.code ?? ''), ok = await guard(code.length < 8);
    const u = /^\d{4,12}$/.test(code) && await q('SELECT id FROM users WHERE code_hash=? AND active=1', await hashCode(await pepper(), code)).first();
    if (!u) throw new Err(401, 'Mã số không đúng');
    await ok();
    return startSession(u.id);
  }
  if (path === 'logout') {
    if (token) await q('DELETE FROM sessions WHERE token_hash=?', await sha(token)).run();
    return json({ ok: true }, 200, cookie('', 0));
  }

  const me = token && await q("SELECT u.id,u.name,u.role,(SELECT value FROM settings WHERE key='rev') rev FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>? AND u.active=1", await sha(token), now).first();
  if (!me) return json({ error: 'Hãy đăng nhập', setup: !await q('SELECT 1 FROM users').first() }, 401);
  const admin = me.role === 'admin', kho = admin || me.role === 'kho', sell = kho || me.role === 'sale';
  const need = ok => { if (!ok) throw new Err(403, 'Bạn không có quyền làm việc này'); };

  if (path === 'state') {
    if (new URL(req.url).searchParams.get('rev') === String(me.rev)) return json({ same: true });
    const ORD = `SELECT o.*, u.name AS seller, c.name AS closer, (SELECT json_group_array(json_object('id',i.product_id,'qty',i.qty,'sku',p.sku,'name',p.name,'unit',p.unit)) FROM order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=o.id) AS items FROM orders o LEFT JOIN users u ON u.id=o.user_id LEFT JOIN users c ON c.id=o.closed_by`;
    const [p, open, closed, s, mv, us, sl] = await db.batch([
      q('SELECT id,sku,name,unit,min_stock,stock,reserved,available FROM stock_view WHERE active=1 ORDER BY name'),
      q(`${ORD} WHERE ${sell ? 1 : 0} AND o.status='open' ORDER BY o.id DESC`),
      q(`${ORD} WHERE ${sell ? 1 : 0} AND o.status IN('done','cancelled') ORDER BY o.closed_at DESC LIMIT 100`),
      q("SELECT key,value FROM settings WHERE key IN('rev','oversell')"),
      q(`SELECT m.*, p.sku,p.name,p.unit,u.name AS who FROM movements m JOIN products p ON p.id=m.product_id LEFT JOIN users u ON u.id=m.user_id WHERE ${kho ? 1 : 0} ORDER BY m.id DESC LIMIT 200`),
      q(`SELECT id,name,role,active FROM users WHERE ${admin ? 1 : 0} ORDER BY active DESC,name`),
      q(`SELECT name FROM users WHERE ${sell ? 1 : 0} AND active=1 AND role='sale' ORDER BY name`),
    ]);
    const set = Object.fromEntries(s.results.map(r => [r.key, r.value]));
    return json({
      me: { id: me.id, name: me.name, role: me.role }, rev: set.rev, oversell: !!set.oversell, products: p.results,
      orders: [...open.results, ...closed.results].map(({ uid, ...o }) => ({ ...o, items: JSON.parse(o.items) })), moves: mv.results, users: us.results, sellers: sl.results.map(r => r.name),
    });
  }

  need(sell);
  if (path === 'order') {
    const customer = text(body.customer, 'tên khách hàng', 120), note = text(body.note, 'Ghi chú', 500, false), sale = text(body.sale, 'tên sale', 80, false);
    if (!Array.isArray(body.items) || !body.items.length) bad('Đơn hàng chưa có sản phẩm');
    if (body.items.length > 200) bad('Đơn hàng tối đa 200 dòng');
    const items = body.items.map(i => ({ id: id(i?.id), qty: qty(i?.qty) }));
    if (new Set(items.map(i => i.id)).size < items.length) bad('Có sản phẩm bị lặp trong đơn');
    const list = JSON.stringify(items);
    const found = await q("SELECT COUNT(*) n FROM products WHERE active=1 AND id IN(SELECT json_extract(value,'$.id') FROM json_each(?))", list).first('n');
    if (found < items.length) bad('Có sản phẩm không còn trong danh mục');
    const add = (where, arg) => q(`INSERT INTO order_items(order_id,product_id,qty) SELECT o.id,json_extract(j.value,'$.id'),json_extract(j.value,'$.qty') FROM orders o, json_each(?) j WHERE ${where} AND o.status='open'`, list, arg);
    let old = 0;
    try {
      if (body.id) {
        old = id(body.id);
        const o = await q('SELECT user_id,status FROM orders WHERE id=?', old).first();
        if (!o) throw new Err(404, 'Không tìm thấy đơn');
        need(kho || o.user_id === me.id);
        const r = await write(q("UPDATE orders SET customer=?,note=?,sale=COALESCE(NULLIF(?,''),sale) WHERE id=? AND status='open'", customer, note, sale, old),
          q("DELETE FROM order_items WHERE order_id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND status='open')", old, old), add('o.id=?', old));
        if (!r[0].meta.changes) throw new Err(409, 'Đơn này đã xuất kho hoặc đã hủy, không sửa được');
        return json({ ok: true, id: old });
      }
      const uid = text(body.uid, 'mã phiên', 60);
      // Gửi lại cùng uid (mất mạng, bấm hai lần) không tạo đơn trùng
      const dup = await q('SELECT id FROM orders WHERE uid=?', uid).first('id');
      if (dup) return json({ ok: true, id: dup });
      await write(q('INSERT INTO orders(uid,customer,note,sale,user_id,created_at) VALUES(?,?,?,?,?,?)', uid, customer, note, sale || me.name, me.id, now), add('o.uid=?', uid));
      return json({ ok: true, id: await q('SELECT id FROM orders WHERE uid=?', uid).first('id') });
    } catch (e) {
      if (!/OVERSELL/.test(e.message)) throw e;
      const lack = await q(`SELECT v.name,v.unit,ROUND(v.available+COALESCE((SELECT qty FROM order_items WHERE order_id=? AND product_id=v.id),0),3) a FROM json_each(?) j JOIN stock_view v ON v.id=json_extract(j.value,'$.id') WHERE a<json_extract(j.value,'$.qty')`, old, list).all();
      throw new Err(409, 'Không đủ hàng: ' + lack.results.map(x => `${x.name} (còn ${x.a.toLocaleString('vi-VN')} ${x.unit})`).join(', '));
    }
  }
  if (path === 'order/close') {
    const oid = id(body.id), done = body.status === 'done';
    if (!done && body.status !== 'cancelled') bad('Trạng thái không hợp lệ');
    const o = await q('SELECT user_id FROM orders WHERE id=?', oid).first();
    if (!o) throw new Err(404, 'Không tìm thấy đơn');
    need(kho || (!done && o.user_id === me.id));
    let r;
    try { r = await write(q("UPDATE orders SET status=?,closed_at=?,closed_by=? WHERE id=? AND status='open'", body.status, now, me.id, oid)); }
    catch (e) {
      if (!/stock_not_negative|CHECK/.test(e.message)) throw e;
      const l = await q('SELECT p.name,p.stock,p.unit FROM order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=? AND p.stock<i.qty', oid).all();
      throw new Err(409, 'Kho không đủ hàng để xuất: ' + l.results.map(x => `${x.name} (thực tế ${x.stock.toLocaleString('vi-VN')} ${x.unit})`).join(', '));
    }
    if (!r[0].meta.changes) throw new Err(409, 'Đơn này đã được xử lý trước đó');
    return json({ ok: true });
  }

  need(kho);
  if (path === 'product') {
    const sku = text(body.sku, 'mã hàng', 60), name = text(body.name, 'tên hàng', 200), unit = text(body.unit, 'đơn vị tính', 20), min = num(body.min_stock, 'Mức cảnh báo');
    try {
      if (body.id) await write(q('UPDATE products SET sku=?,name=?,unit=?,min_stock=? WHERE id=?', sku, name, unit, min, id(body.id)));
      else {
        const st = num(body.stock, 'Tồn ban đầu');
        const gone = await q('SELECT active FROM products WHERE sku=?', sku).first();
        if (gone) bad(gone.active ? 'Mã hàng này đã có' : 'Mã hàng này từng bị xóa. Dùng "Nhập từ Excel" với mã đó để khôi phục.');
        await write(q('INSERT INTO products(sku,name,unit,min_stock) VALUES(?,?,?,?)', sku, name, unit, min),
          q("INSERT INTO movements(product_id,type,delta,note,user_id,at) SELECT id,'count',?,'Tồn ban đầu',?,? FROM products WHERE sku=? AND ?>0", st, me.id, now, sku, st));
      }
    } catch (e) { if (/UNIQUE/.test(e.message)) bad('Mã hàng này đã có'); throw e; }
    return json({ ok: true });
  }
  if (path === 'product/delete') {
    const r = await write(q('UPDATE products SET active=0 WHERE id=?1 AND (SELECT reserved FROM stock_view WHERE id=?1)=0', id(body.id)));
    if (!r[0].meta.changes) throw new Err(409, 'Sản phẩm đang có trong đơn chờ xuất, chưa xóa được');
    return json({ ok: true });
  }
  if (path === 'move') {
    const pid = id(body.id), note = text(body.note, 'Ghi chú', 300, false), t = body.type;
    if (!['in', 'out', 'count'].includes(t)) bad('Loại phiếu không hợp lệ');
    const n = t === 'count' ? num(body.qty, 'Số lượng') : qty(body.qty);
    const delta = t === 'in' ? '?' : t === 'out' ? '-?' : 'ROUND(?-stock,3)';
    try { await write(q(`INSERT INTO movements(product_id,type,delta,note,user_id,at) SELECT id,?,${delta},?,?,? FROM products WHERE id=? AND active=1`, t, n, note, me.id, now, pid)); }
    catch (e) { if (/stock_not_negative|CHECK/.test(e.message)) throw new Err(409, 'Xuất nhiều hơn tồn thực tế'); throw e; }
    return json({ ok: true });
  }
  if (path === 'import') {
    if (!Array.isArray(body.rows) || !body.rows.length) bad('Không có dòng nào');
    if (body.rows.length > 3000) bad('Tối đa 3.000 dòng mỗi lần');
    const seen = new Set(), rows = body.rows.map((r, i) => {
      const w = `Dòng ${r?.line || i + 1}: `;
      try {
        const sku = text(r?.sku, 'mã hàng', 60), k = sku.toLowerCase();
        if (seen.has(k)) bad(`mã ${sku} bị lặp`); seen.add(k);
        return { sku, name: text(r.name, 'tên hàng', 200), unit: text(r.unit, 'đơn vị tính', 20, false) || null, stock: r.stock == null ? null : num(r.stock, 'Tồn', -1e9), min: r.min_stock == null ? null : num(r.min_stock, 'Mức cảnh báo') };
      } catch (e) { bad(w + e.message); }
    });
    const j = JSON.stringify(rows), g = k => `json_extract(j.value,'$.${k}')`;
    await write(
      q(`INSERT OR IGNORE INTO products(sku,name) SELECT ${g('sku')},${g('name')} FROM json_each(?) j`, j),
      q(`UPDATE products SET active=1,name=${g('name')},unit=COALESCE(${g('unit')},unit),min_stock=COALESCE(${g('min')},min_stock) FROM json_each(?) j WHERE products.sku=${g('sku')}`, j),
      q(`INSERT INTO movements(product_id,type,delta,note,user_id,at) SELECT p.id,?2,CASE WHEN ?2='in' THEN ${g('stock')} ELSE ROUND(${g('stock')}-p.stock,3) END,'Nhập từ Excel',?3,?4 FROM json_each(?1) j JOIN products p ON p.sku=${g('sku')} WHERE ${g('stock')} IS NOT NULL AND CASE WHEN ?2='in' THEN ${g('stock')}<>0 ELSE ${g('stock')}<>p.stock END`, j, body.mode === 'add' ? 'in' : 'count', me.id, now));
    return json({ ok: true, n: rows.length });
  }

  need(admin);
  if (path === 'settings') {
    await write(q("UPDATE settings SET value=? WHERE key='oversell'", body.oversell ? 1 : 0));
    return json({ ok: true });
  }
  if (path === 'user') {
    const name = text(body.name, 'tên', 80), role = roleOf(body.role), h = body.code ? await hashCode(await pepper(), codeOf(body.code, role === 'admin')) : null;
    try {
      if (body.id) {
        const uid = id(body.id), active = body.active ? 1 : 0;
        if (uid === me.id && (role !== 'admin' || !active)) bad('Không thể tự khóa hoặc hạ quyền chính mình');
        // Mã cũ có thể chỉ 4 số, nên lên quản trị phải đặt mã mới
        if (role === 'admin' && !h && await q("SELECT 1 FROM users WHERE id=? AND role<>'admin'", uid).first()) bad('Lên quản trị cần đặt mã số mới, 8–12 chữ số');
        const st = [q('UPDATE users SET name=?,role=?,active=?,code_hash=COALESCE(?,code_hash) WHERE id=?', name, role, active, h, uid)];
        // Đổi mã hoặc khóa tài khoản: đăng xuất mọi thiết bị khác của người đó
        if (h || !active) st.push(q('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', uid, await sha(token)));
        await write(...st);
      } else {
        if (!h) bad('Chưa nhập mã số');
        await write(q('INSERT INTO users(name,role,code_hash) VALUES(?,?,?)', name, role, h));
      }
    } catch (e) { if (/UNIQUE/.test(e.message)) bad('Mã số này không dùng được, hãy chọn mã khác'); throw e; }
    return json({ ok: true });
  }
  throw new Err(404, 'Không tìm thấy');
}

export default {
  async fetch(req, env) {
    const { pathname: p } = new URL(req.url);
    if (p === '/') return asset(PAGE, 'text/html');
    if (p === '/app.css') return asset(CSS, 'text/css');
    if (p === '/app.js') return asset(JS, 'text/javascript');
    if (!p.startsWith('/api/')) return new Response('Không tìm thấy', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    try { await init(env.DB); return await api(req, env, p.slice(5)); }
    catch (e) {
      if (e instanceof Err) return json({ error: e.message }, e.status);
      console.error(e.stack || e);
      return json({ error: 'Máy chủ gặp lỗi, hãy thử lại' }, 500);
    }
  },
};
