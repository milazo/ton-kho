'use strict';
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const f = n => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const when = t => new Date(t).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
const plain = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
const ROLE = { admin: 'Quản trị', kho: 'Thủ kho', sale: 'Sale', xem: 'Chỉ xem' };
const no = id => 'DH' + String(id).padStart(5, '0');
const r3 = n => Math.round(n * 1000) / 1000;
// Đọc số kiểu Việt Nam lẫn quốc tế: 1.200 → 1200; 1,5 → 1.5; 1.200,5 → 1200.5
function parseNum(s) {
  s = String(s ?? '').replace(/\s/g, '');
  if (!s) return null;
  const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c >= 0 && d >= 0) s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (/^-?[1-9]\d{0,2}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  else s = s.replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}
let S = null, tab = 'stock', filter = 'all', ofilter = 'open', setup = false, seq = 0;
const kho = () => admin() || S.me.role === 'kho', sell = () => S.me.role !== 'xem', admin = () => S.me.role === 'admin';
const P = id => S.products.find(p => p.id === id);
const level = p => p.available <= 0 ? 'out' : p.available <= p.min_stock ? 'low' : 'ok';

async function call(path, body) {
  let r, d;
  try {
    r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    d = await r.json();
  } catch { throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'); }
  if (r.status === 401 && path !== 'login') { gate(d.setup); throw new Error('Phiên đăng nhập đã hết'); }
  if (!r.ok) throw new Error(d.error);
  return d;
}
async function load() {
  const my = ++seq;
  try {
    const d = await call('state' + (S ? '?rev=' + S.rev : ''));
    if (my !== seq) return;
    $('offline').hidden = true;
    if (!d.same) { S = d; $('gate').hidden = true; $('app').hidden = false; draw(); }
  } catch { if (S) $('offline').hidden = false; else if ($('gate').hidden) { gate(false); $('gateErr').textContent = 'Không kết nối được máy chủ. Tải lại trang để thử lại.'; } }
}
function gate(first) {
  S = null; seq++; setup = !!first; if ($('dlg').open) $('dlg').close();
  $('app').hidden = true; $('gate').hidden = false; $('setupBox').hidden = !setup;
  $('gateNote').textContent = setup ? 'Lần đầu sử dụng: tạo tài khoản quản trị.' : 'Nhập mã số nhân viên để xem hàng.';
  $('codeLabel').textContent = setup ? 'Đặt mã số của bạn (8–12 chữ số)' : 'Mã số';
  $('login').querySelector('button').textContent = setup ? 'Tạo và đăng nhập' : 'Đăng nhập';
}
$('login').onsubmit = async e => {
  e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true; $('gateErr').textContent = '';
  try {
    const code = $('code').value.trim();
    await call(setup ? 'setup' : 'login', setup ? { key: $('sKey').value, name: $('sName').value, code } : { code });
    e.target.reset(); tab = 'stock'; await load();
  } catch (x) { $('gateErr').textContent = x.message; } b.disabled = false;
};
$('logout').onclick = async () => { try { await call('logout', {}); gate(false); } catch (e) { toast(e.message); } };
let tt; const toast = m => { $('toast').textContent = m; clearTimeout(tt); tt = setTimeout(() => $('toast').textContent = '', 4500); };

function draw() {
  const tabs = [['stock', 'Tồn kho'], ...(sell() ? [['orders', 'Đơn hàng']] : []), ...(kho() ? [['moves', 'Nhật ký']] : []), ...(admin() ? [['users', 'Nhân viên']] : [])];
  if (!tabs.some(t => t[0] === tab)) tab = 'stock';
  $('tabs').innerHTML = tabs.map(([k, l]) => `<button data-a="tab" data-v="${k}" ${k === tab ? 'aria-current="page"' : ''}>${l}</button>`).join('');
  for (const k of ['stock', 'orders', 'moves', 'users']) $('v-' + k).hidden = k !== tab;
  $('who').textContent = `${S.me.name} · ${ROLE[S.me.role]}`;
  drawStock(); drawOrders(); if (kho()) drawMoves(); if (admin()) drawUsers();
}
const chips = (el, list, cur, a) => $(el).innerHTML = list.map(([k, l, n]) => `<button data-a="${a}" data-v="${k}" aria-pressed="${k === cur}">${l} ${n}</button>`).join('');
function drawStock() {
  const all = S.products, c = { out: 0, low: 0 }; all.forEach(p => { const l = level(p); if (l in c) c[l]++; });
  $('headline').textContent = !all.length ? 'Chưa có mặt hàng nào' : c.out + c.low ? [c.out && `${c.out} mặt hàng đã hết`, c.low && `${c.low} sắp hết`].filter(Boolean).join(', ') : 'Mọi mặt hàng còn đủ';
  $('stockActs').innerHTML = (kho() ? '<button data-a="newProduct">Thêm hàng</button><button data-a="import">Tải file Excel lên</button>' : '') + (all.length ? '<button data-a="export">Tải CSV</button>' : '') + (sell() ? '<button class="pri" data-a="newOrder">Tạo đơn</button>' : '');
  chips('chips', [['all', 'Tất cả', all.length], ['low', 'Sắp hết', c.low], ['out', 'Hết hàng', c.out]], filter, 'filter');
  const k = plain($('find').value.trim()), rank = { out: 0, low: 1, ok: 2 };
  const L = all.filter(p => (filter === 'all' || level(p) === filter) && plain(p.sku + ' ' + p.name).includes(k)).sort((a, b) => rank[level(a)] - rank[level(b)]);
  if (!L.length) { $('stock').innerHTML = `<div class="empty">${all.length ? 'Không có mặt hàng phù hợp.' : kho() ? 'Đưa danh mục và số tồn vào từ file Excel của bạn.<p><button class="pri" data-a="import">Chọn file Excel</button></p>' : 'Thủ kho chưa nhập danh mục hàng.'}</div>`; return; }
  $('stock').innerHTML = `<p class="key"><i></i>Còn bán được<i class="y"></i>Đã có đơn đặt</p><table><thead><tr><th>Hàng hóa</th><th></th><th class="n">Tồn thực tế</th><th class="n">Đã đặt</th><th class="n">Còn bán được</th><th>Tình trạng</th><th></th></tr></thead><tbody>${L.slice(0, 500).map(p => {
    const l = level(p), max = Math.max(p.stock, p.reserved, p.min_stock * 2, 1), a = Math.max(p.available, 0), res = Math.max(0, Math.min(p.reserved, p.stock));
    return `<tr><td class="full"><span class="name">${esc(p.name)}</span><small class="mut">${esc(p.sku)} · ${esc(p.unit)}</small></td>
    <td class="full bar" style="width:20%"><div class="track ${l}"><i style="width:${a / max * 100}%"></i><u style="width:${res / max * 100}%"></u></div></td>
    <td class="n" data-l="Thực tế">${f(p.stock)}</td><td class="n" data-l="Đã đặt">${f(p.reserved)}</td><td class="n av ${l}" data-l="Còn bán được">${f(p.available)}</td>
    <td class="full st ${l}">${p.available < 0 ? 'Thiếu ' + f(-p.available) : l === 'out' ? 'Hết hàng' : l === 'low' ? `Sắp hết (mức ${f(p.min_stock)})` : 'Còn hàng'}</td>
    <td class="full"><div class="rb">${kho() ? `<button data-a="move" data-v="${p.id}">Nhập/xuất</button><button data-a="editProduct" data-v="${p.id}">Sửa</button>` : ''}${sell() ? `<button data-a="newOrder" data-v="${p.id}">Đặt</button>` : ''}</div></td></tr>`;
  }).join('')}</tbody></table>${L.length > 500 ? `<p class="mut">Đang hiện 500 trong ${f(L.length)} mặt hàng. Hãy tìm để thu hẹp.</p>` : ''}`;
}
const OST = { open: 'Chờ xuất kho', done: 'Đã xuất kho', cancelled: 'Đã hủy' };
const saleOf = o => o.sale || o.seller || '';
function drawOrders() {
  const cnt = s => S.orders.filter(o => o.status === s).length;
  chips('ochips', [['open', 'Chờ xuất', cnt('open')], ['done', 'Đã xuất', cnt('done')], ['cancelled', 'Đã hủy', cnt('cancelled')]], ofilter, 'ofilter');
  const k = plain($('findO').value.trim()), L = S.orders.filter(o => o.status === ofilter && plain(`${no(o.id)} ${o.customer} ${saleOf(o)} ${o.seller}`).includes(k));
  $('orders').innerHTML = L.length ? L.map(o => {
    const mine = kho() || o.user_id === S.me.id;
    return `<div class="order"><div><span class="name">${esc(o.customer)}</span><span class="sale">Sale: <b>${esc(saleOf(o))}</b></span><small class="mut">${no(o.id)}<br>Đặt ${when(o.created_at)}${o.seller && saleOf(o) !== o.seller ? `, ${esc(o.seller)} nhập` : ""}${o.closed_at ? `<br>${OST[o.status]} ${when(o.closed_at)}, ${esc(o.closer)}` : ''}</small>${o.note ? `<br>${esc(o.note)}` : ''}</div>
    <ul>${o.items.map(i => `<li><span>${esc(i.name)}</span><b>${f(i.qty)} ${esc(i.unit)}</b></li>`).join('')}</ul>
    <div class="rb">${o.status === 'open' && mine ? `<button data-a="cancel" data-v="${o.id}">Hủy đơn</button><button data-a="editOrder" data-v="${o.id}">Sửa</button>${kho() ? `<button class="pri" data-a="ship" data-v="${o.id}">Xuất kho</button>` : ''}` : ''}</div></div>`;
  }).join('') + (ofilter === 'open' ? '' : '<p class="mut">Chỉ hiện trong 100 đơn đã xử lý gần nhất.</p>') : `<p class="empty">${k ? 'Không tìm thấy đơn phù hợp.' : 'Chưa có đơn nào ở mục này.'}</p>`;
}
const MT = { in: 'Nhập kho', out: 'Xuất kho', count: 'Kiểm kê', order: 'Xuất theo đơn' };
function drawMoves() {
  $('moves').innerHTML = S.moves.length ? `<table><thead><tr><th>Thời gian</th><th>Hàng hóa</th><th>Loại</th><th class="n">Thay đổi</th><th class="n">Tồn sau đó</th><th>Người làm</th><th>Ghi chú</th></tr></thead><tbody>${S.moves.map(m => `<tr><td>${when(m.at)}</td><td><b>${esc(m.name)}</b></td><td>${MT[m.type]}${m.order_id ? ' ' + no(m.order_id) : ''}</td><td class="n">${m.delta > 0 ? '+' : ''}${f(m.delta)} ${esc(m.unit)}</td><td class="n">Còn ${f(m.after)}</td><td>${esc(m.who)}</td><td>${esc(m.note)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Chưa có thay đổi nào.</p>';
}
function drawUsers() {
  $('users').innerHTML = `<table><thead><tr><th>Tên</th><th>Vai trò</th><th>Trạng thái</th><th></th></tr></thead><tbody>${S.users.map(u => `<tr><td><b>${esc(u.name)}</b></td><td>${ROLE[u.role]}</td><td>${u.active ? 'Đang dùng' : 'Đã khóa'}</td><td><div class="rb"><button data-a="editUser" data-v="${u.id}">Sửa hoặc đổi mã</button></div></td></tr>`).join('')}</tbody></table>`;
  $('oversell').checked = S.oversell;
}
$('oversell').onchange = async e => { try { await call('settings', { oversell: e.target.checked }); toast('Đã lưu'); } catch (x) { toast(x.message); e.target.checked = !e.target.checked; } load(); };

// Hộp thoại dùng chung
let submit;
function dialog(title, html, ok, fn, extra = '') {
  $('form').innerHTML = `<h2>${esc(title)}</h2>${html}<p class="err" id="dErr" role="alert"></p><div class="foot">${extra}<button type="button" data-a="close">Đóng</button><button class="pri" id="dOk">${ok}</button></div>`;
  submit = fn; if (!$('dlg').open) $('dlg').showModal();
}
$('form').onsubmit = async e => {
  e.preventDefault(); const b = $('dOk'); if (b.disabled) return; b.disabled = true; $('dErr').textContent = '';
  try { const m = await submit(); $('dlg').close(); if (m) toast(m); await load(); }
  catch (x) { if ($('dErr')) $('dErr').textContent = x.message; load(); } b.disabled = false;
};
const field = (id, label, v = '', at = '') => `<div><label for="${id}">${label}</label><input id="${id}" value="${esc(v)}" autocomplete="off" ${at}></div>`;
const newId = () => crypto.randomUUID ? crypto.randomUUID() : ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
// iPhone trước iOS 15.4 và trình duyệt cũ chưa có <dialog>
if (!$('dlg').showModal) {
  const d = $('dlg'); d.classList.add('old');
  Object.defineProperty(d, 'open', { get: () => d.hasAttribute('open') });
  d.showModal = () => d.setAttribute('open', ''); d.close = () => { d.removeAttribute('open'); d.dispatchEvent(new Event('close')); };
}
const NUM = 'inputmode="decimal"', val = i => $(i).value.trim();
const need = (i, label) => { const n = parseNum(val(i)); if (n === null || Number.isNaN(n)) throw new Error(`${label} phải là số`); return n; };

function orderForm(o, pid) {
  const uid = newId(), own = Object.fromEntries((o?.items || []).map(i => [i.id, i.qty]));
  const lines = (o?.items || []).map(i => ({ id: i.id, qty: f(i.qty) })); if (pid) lines.push({ id: pid, qty: '1' });
  const sales = [...new Set([...(S.sellers || []), ...S.orders.map(saleOf)].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  const free = id => r3((P(id)?.available ?? 0) + (own[id] || 0));
  dialog(o ? `Sửa đơn ${no(o.id)}` : 'Tạo đơn hàng', `${field('oCus', 'Khách hàng', o?.customer, 'maxlength="120"')}${field('oSale', 'Đơn của sale', o ? saleOf(o) : S.me.role === 'sale' ? S.me.name : '', 'maxlength="80" list="oSales" placeholder="Gõ hoặc chọn tên sale" autocomplete="off"')}<datalist id="oSales">${sales.map(n => `<option value="${esc(n)}">`).join('')}</datalist><label for="oFind">Thêm hàng</label><input id="oFind" type="search" placeholder="Gõ tên hoặc mã hàng" autocomplete="off"><div class="pick" id="oPick"></div><ul class="lines" id="oLines"></ul>${field('oNote', 'Ghi chú (không bắt buộc)', o?.note, 'maxlength="500"')}`, o ? 'Lưu đơn' : 'Đặt hàng', async () => {
    const items = lines.map(l => { const q = parseNum(l.qty); if (!(q > 0)) throw new Error(`Số lượng của ${P(l.id)?.name} chưa đúng`); return { id: l.id, qty: q }; });
    if (!val('oSale')) throw new Error('Chưa ghi tên sale');
    const r = await call('order', { id: o?.id, uid, customer: val('oCus'), sale: val('oSale'), note: val('oNote'), items });
    return (o ? 'Đã lưu đơn ' : 'Đã đặt đơn ') + no(r.id);
  });
  const hint = l => { const q = parseNum(l.qty) || 0, a = free(l.id), u = esc(P(l.id)?.unit); return q > a ? `<span class="out">Vượt ${f(r3(q - a))} ${u}, chỉ còn ${f(a)}</span>` : `Còn ${f(a)}, sau đơn này ${f(r3(a - q))} ${u}`; };
  const show = () => {
    $('oLines').innerHTML = lines.map((l, i) => `<li><div>${esc(P(l.id)?.name ?? 'Hàng đã xóa')}<small class="mut" id="h${i}">${hint(l)}</small></div><input ${NUM} data-i="${i}" value="${esc(l.qty)}" aria-label="Số lượng"><button type="button" data-x="${i}" aria-label="Bỏ dòng này">×</button></li>`).join('');
  };
  $('oLines').oninput = e => { const i = e.target.dataset.i; lines[i].qty = e.target.value; $('h' + i).innerHTML = hint(lines[i]); };
  $('oLines').onclick = e => { const b = e.target.closest('[data-x]'); if (b) { lines.splice(b.dataset.x, 1); show(); } };
  $('oFind').oninput = () => { const k = plain(val('oFind')); $('oPick').innerHTML = !k ? '' : S.products.filter(p => !lines.some(l => l.id === p.id) && plain(p.sku + ' ' + p.name).includes(k)).slice(0, 20).map(p => `<button type="button" data-p="${p.id}"><span>${esc(p.name)} <small class="mut">${esc(p.sku)}</small></span><b class="${level(p)}">${f(p.available)}</b></button>`).join('') || '<p class="mut" style="margin:10px 14px">Không tìm thấy</p>'; };
  $('oFind').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('oPick').querySelector('button')?.click(); } };
  $('oPick').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; lines.push({ id: +b.dataset.p, qty: '1' }); $('oFind').value = ''; $('oPick').innerHTML = ''; show(); const x = $('oLines').querySelectorAll('input'); x[x.length - 1].select(); };
  show(); $('oCus').focus();
}
function productForm(p) {
  dialog(p ? 'Sửa hàng hóa' : 'Thêm hàng hóa', `${field('pName', 'Tên hàng', p?.name)}<div class="two">${field('pSku', 'Mã hàng', p?.sku)}${field('pUnit', 'Đơn vị tính', p?.unit ?? 'm²')}${field('pMin', 'Báo sắp hết khi còn', p ? f(p.min_stock) : '10', NUM)}${p ? '' : field('pStock', 'Tồn ban đầu', '0', NUM)}</div>`, 'Lưu', async () => {
    await call('product', { id: p?.id, name: val('pName'), sku: val('pSku'), unit: val('pUnit'), min_stock: need('pMin', 'Mức cảnh báo'), stock: p ? undefined : need('pStock', 'Tồn ban đầu') }); return 'Đã lưu';
  }, p ? `<button type="button" class="del" data-a="delProduct" data-v="${p.id}">Xóa hàng</button>` : '');
}
function moveForm(p) {
  dialog(p.name, `<p class="mut">Tồn thực tế ${f(p.stock)} ${esc(p.unit)}, đã đặt ${f(p.reserved)}.</p><label for="mType">Việc cần làm</label><select id="mType"><option value="in">Nhập thêm hàng</option><option value="out">Xuất khỏi kho (hỏng, mẫu, dùng nội bộ)</option><option value="count">Kiểm kê: ghi lại đúng số đếm được</option></select>${field('mQty', 'Số lượng', '', NUM)}${field('mNote', 'Ghi chú (không bắt buộc)')}`, 'Ghi vào kho', async () => {
    await call('move', { id: p.id, type: val('mType'), qty: need('mQty', 'Số lượng'), note: val('mNote') }); return 'Đã ghi vào kho';
  });
}
function userForm(u) {
  dialog(u ? 'Sửa nhân viên' : 'Thêm nhân viên', `${field('uName', 'Tên', u?.name)}<label for="uRole">Vai trò</label><select id="uRole">${[['xem', 'Chỉ xem: xem số tồn, không tạo đơn'], ['sale', 'Sale: xem tồn, tạo đơn'], ['kho', 'Thủ kho: thêm quyền nhập xuất, quản lý hàng'], ['admin', 'Quản trị: toàn quyền']].map(([k, l]) => `<option value="${k}" ${u?.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
  ${field('uCode', u ? 'Mã số mới (để trống nếu giữ mã cũ)' : 'Mã số (4 chữ số)', '', 'inputmode="numeric" maxlength="12"')}<p><button type="button" data-a="gen">Tạo mã ngẫu nhiên</button></p><p class="mut">Riêng quản trị phải dùng mã 8–12 chữ số. Ghi lại mã để đưa cho nhân viên. Sau khi lưu, phần mềm không hiện lại mã.</p>${u ? `<label class="chk"><input type="checkbox" id="uAct" ${u.active ? 'checked' : ''}> Được phép đăng nhập</label>` : ''}`, 'Lưu', async () => {
    await call('user', { id: u?.id, name: val('uName'), role: val('uRole'), code: val('uCode'), active: u ? $('uAct').checked : true }); return 'Đã lưu nhân viên';
  });
}
const plainKey = s => String(s).toLowerCase();
const XLS = '/xlsx.js';
const loadXls = () => window.XLSX ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = XLS; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('Không tải được bộ đọc Excel. Kiểm tra mạng rồi chọn lại file.')); }; document.head.append(s); });
const COLS = [['sku', 'Mã hàng', /^(ma|sku|code)\b/], ['name', 'Tên hàng', /^(ten|san pham|hang hoa|mat hang|name|dien giai)/], ['unit', 'Đơn vị', /^(don vi|dvt|unit)/], ['spec', 'Quy cách (ghép vào tên)', /^(quy cach|kich thuoc|size|mau sac|mo ta)/], ['stock', 'Số tồn', /ton (thuc|cuoi|kho|hien)|^ton$|^(so luong|sl)\b|^so ton|stock|cuoi ky/], ['min_stock', 'Mức cảnh báo', /^muc\b|canh bao|bao khi|toi thieu|dinh muc|^min/]];
function importForm() {
  let grid = [], head = -1, map = {}, rows = [], skip = 0, book = null, clash = [];
  dialog('Nhập từ Excel', `<label for="iFile" id="iDrop" class="drop"><b>Bấm để chọn file Excel</b><small class="mut" id="iName">File .xlsx, .xls hoặc .csv trên máy hoặc điện thoại</small><input id="iFile" type="file" accept=".xlsx,.xls,.xlsm,.csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"></label>
  <div id="iSheetBox" hidden><label for="iSheet">Trang tính</label><select id="iSheet"></select></div>
  <div id="iMap" hidden><p class="mut" style="margin:16px 0 0">Kiểm tra cột nào chứa thông tin gì:</p><div class="two">${COLS.map(([k, l]) => `<div><label for="m_${k}">${l}</label><select id="m_${k}" data-m="${k}"></select></div>`).join('')}
  <div><label for="iMode">Số tồn trong file là</label><select id="iMode"><option value="set">Tồn hiện có (thay số cũ)</option><option value="add">Hàng mới về (cộng thêm)</option></select></div></div></div>
  <div id="iPrev"></div><details><summary>Hoặc dán từ Excel</summary><textarea id="iTxt" rows="5" aria-label="Dữ liệu dán từ Excel" placeholder="Copy các dòng trong Excel rồi dán vào đây"></textarea></details>`, 'Nhập', async () => {
    if (!grid.length) throw new Error('Hãy chọn file Excel trước');
    if (clash.length) throw new Error(`Mã ${clash[0]} nằm ở nhiều dòng nhưng tên hàng khác nhau. Sửa trong file rồi chọn lại.`);
    if (map.name < 0) throw new Error('Hãy chọn cột Tên hàng');
    if (!rows.length) throw new Error('Không đọc được dòng hàng nào. Kiểm tra lại các cột đã chọn.');
    const i = rows.find(r => Number.isNaN(r.stock) || Number.isNaN(r.min_stock)); if (i) throw new Error(`Dòng ${i.line} (${i.name}): số không đọc được`);
    const r = await call('import', { mode: val('iMode'), rows }); return `Đã nhập ${f(r.n)} mặt hàng`;
  });
  const str = v => String(v ?? '').trim(), n = v => typeof v === 'number' ? r3(v) : /^[-–]$/.test(str(v)) ? 0 : parseNum(str(v).replace(/^\((.+)\)$/, '-$1'));
  const calc = () => {
    const at = (r, k) => map[k] >= 0 ? r[map[k]] : null; skip = 0; rows = []; clash = []; let merged = 0; const by = {};
    grid.forEach((r, i) => {
      if (i <= head) return; const base = str(at(r, 'name')), spec = str(at(r, 'spec')).replace(/^0$/, ''), name = base && spec && !base.includes(spec) ? base + ' ' + spec : base, sku = map.sku >= 0 ? str(at(r, 'sku')) : name.slice(0, 60);
      if (!name || !sku) { if (r.some(c => str(c))) skip++; return; }
      const x = { line: i + 1, sku, name, unit: str(at(r, 'unit')).replace(/^0$/, ''), stock: n(at(r, 'stock')), min_stock: n(at(r, 'min_stock')) }, y = by['$' + plainKey(sku)];
      if (!y) { by['$' + plainKey(sku)] = x; rows.push(x); }
      else if (y.name === name && plainKey(y.unit) === plainKey(x.unit)) { y.stock = y.stock == null ? x.stock : x.stock == null ? y.stock : r3(y.stock + x.stock); y.min_stock = y.min_stock ?? x.min_stock; merged++; }
      else clash.push(sku);
    });
    const neg = rows.filter(r => r.stock < 0), s = v => v == null ? '' : Number.isNaN(v) ? '?' : f(v);
    $('iPrev').innerHTML = `<p><b>${f(rows.length)} mặt hàng sẽ được nhập.</b>${skip ? ` Bỏ qua ${f(skip)} dòng thiếu mã hoặc tên.` : ''}${merged ? ` Đã gộp ${f(merged)} dòng trùng mã, cộng số tồn lại.` : ''}</p>${neg.length ? `<p class="low"><b>${f(neg.length)} mặt hàng có tồn âm trong file</b>, vẫn được nhập đúng số đó: ${neg.slice(0, 8).map(r => `${esc(r.sku)} (${f(r.stock)})`).join(', ')}${neg.length > 8 ? '…' : ''}. Nhớ kiểm kê lại.</p>` : ''}${rows.length ? `<div style="overflow-x:auto"><table><thead><tr><th>Mã</th><th>Tên hàng</th><th>ĐV</th><th class="n">Tồn</th><th class="n">Cảnh báo</th></tr></thead><tbody>${rows.slice(0, 5).map(r => `<tr><td>${esc(r.sku)}</td><td>${esc(r.name)}</td><td>${esc(r.unit)}</td><td class="n">${s(r.stock)}</td><td class="n">${s(r.min_stock)}</td></tr>`).join('')}</tbody></table></div>${rows.length > 5 ? '<p class="mut">Đang hiện 5 dòng đầu.</p>' : ''}` : ''}`;
  };
  const use = g => {
    grid = g; map = {}; head = -1; let best = 1;
    // Dòng tiêu đề là dòng (trong 20 dòng đầu) khớp nhiều tên cột nhất
    g.slice(0, 20).forEach((r, i) => { const m = {}; r.forEach((c, j) => { const t = plain(str(c)).replace(/\s+/g, ' '); const h = t.length < 40 && COLS.find(([k, , re]) => m[k] == null && re.test(t)); if (h) m[h[0]] = j; }); const z = Object.keys(m).length; if (z > best) { best = z; head = i; map = m; } });
    if (head < 0) ['sku', 'name', 'unit', 'stock', 'min_stock'].forEach((k, j) => map[k] = j);
    const w = Math.min(60, g.reduce((m, r) => Math.max(m, r.length), 0)), h = g[head] || [], ex = g[head + 1] || [];
    COLS.forEach(([k]) => { if (!(map[k] < w)) map[k] = -1; $('m_' + k).innerHTML = `<option value="-1">(không có)</option>` + Array.from({ length: w }, (_, j) => `<option value="${j}" ${map[k] === j ? 'selected' : ''}>${esc(str(h[j]) || `Cột ${j + 1}${str(ex[j]) ? ': ' + str(ex[j]).slice(0, 24) : ''}`)}</option>`).join(''); });
    $('iMap').hidden = !g.length; calc();
  };
  const sheet = nm => use(XLSX.utils.sheet_to_json(book.Sheets[nm], { header: 1, raw: true, defval: '', blankrows: true }));
  const read = async file => {
    if (!file) return; $('dErr').textContent = ''; $('iName').textContent = 'Đang đọc ' + file.name + '…';
    try {
      if (file.size > 10e6) throw new Error('File lớn hơn 10 MB. Hãy bỏ bớt hình ảnh rồi chọn lại.');
      await loadXls(); const buf = await file.arrayBuffer();
      try { book = /\.csv$/i.test(file.name) ? XLSX.read(new TextDecoder().decode(buf), { type: 'string', raw: true }) : XLSX.read(buf); } catch (e) { throw new Error(/password/i.test(e.message) ? 'File đang đặt mật khẩu. Hãy bỏ mật khẩu rồi chọn lại.' : 'Không đọc được file này. Hãy mở bằng Excel, lưu lại dạng .xlsx rồi chọn lại.'); }
      const S1 = book.SheetNames.filter(x => book.Sheets[x]['!ref']); if (!S1.length) throw new Error('File không có dữ liệu');
      $('iSheet').innerHTML = S1.map(x => `<option>${esc(x)}</option>`).join(''); $('iSheetBox').hidden = S1.length < 2; $('iName').textContent = file.name + ' (bấm để chọn file khác)'; sheet(S1[0]);
    } catch (x) { $('iName').textContent = 'Bấm để chọn file khác'; $('dErr').textContent = x.message; }
  };
  $('iFile').onchange = e => { read(e.target.files[0]); e.target.value = ''; };
  $('iDrop').ondragover = e => e.preventDefault(); $('iDrop').ondrop = e => { e.preventDefault(); read(e.dataTransfer.files[0]); };
  $('iSheet').onchange = e => { const i = e.target.selectedIndex; sheet(book.SheetNames.filter(x => book.Sheets[x]['!ref'])[i]); };
  $('iMap').onchange = e => { const k = e.target.dataset.m; if (k) { map[k] = +e.target.value; calc(); } };
  $('iTxt').oninput = () => { const t = $('iTxt').value, sep = t.includes('\t') ? '\t' : t.includes(';') ? ';' : ','; use(t.split(/\r?\n/).filter(l => l.trim()).map(l => l.split(sep).map(x => x.trim().replace(/^"(.*)"$/, '$1')))); };
}
function exportCsv() {
  const c = v => typeof v === 'number' ? String(v).replace('.', ',') : `"${(/^[=+\-@\t]/.test(v) ? "'" : '') + String(v).replace(/"/g, '""')}"`;
  const t = [['Mã hàng', 'Tên hàng', 'Đơn vị', 'Tồn thực tế', 'Đã đặt', 'Còn bán được', 'Mức cảnh báo'], ...S.products.map(p => [p.sku, p.name, p.unit, p.stock, p.reserved, p.available, p.min_stock])].map(r => r.map(c).join(';')).join('\r\n');
  const a = document.createElement('a'), d = new Date(); a.href = URL.createObjectURL(new Blob(['\ufeff' + t], { type: 'text/csv' })); a.download = `ton-kho-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const O = id => S.orders.find(o => o.id === id);
const confirmClose = (id, status) => { const o = O(id), ship = status === 'done'; dialog(ship ? `Xuất kho ${no(id)}?` : `Hủy đơn ${no(id)}?`, `<p>${esc(o.customer)}: ${o.items.map(i => `${f(i.qty)} ${esc(i.unit)} ${esc(i.name)}`).join(', ')}.</p><p class="mut">${ship ? 'Tồn thực tế sẽ bị trừ. Không hoàn tác được.' : 'Hàng đã giữ sẽ được trả lại để bán.'}</p>`, ship ? 'Xuất kho' : 'Hủy đơn', async () => { await call('order/close', { id, status }); return ship ? 'Đã xuất kho' : 'Đã hủy đơn'; }); };
const act = {
  tab: v => { tab = v; draw(); scrollTo(0, 0); }, filter: v => { filter = v; drawStock(); }, ofilter: v => { ofilter = v; drawOrders(); }, close: () => $('dlg').close(),
  newOrder: v => orderForm(null, +v || 0), editOrder: v => orderForm(O(+v)), ship: v => confirmClose(+v, 'done'), cancel: v => confirmClose(+v, 'cancelled'),
  newProduct: () => productForm(), editProduct: v => productForm(P(+v)), move: v => moveForm(P(+v)), import: importForm, export: exportCsv,
  delProduct: v => { const p = P(+v); dialog(`Xóa ${p.name}?`, '<p>Mặt hàng sẽ không còn trong danh mục. Nhật ký và đơn cũ vẫn giữ nguyên.</p>', 'Xóa hàng', async () => { await call('product/delete', { id: p.id }); return 'Đã xóa'; }); },
  newUser: () => userForm(), editUser: v => userForm(S.users.find(u => u.id === +v)),
  gen: () => { const a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= 4e9); const n = val('uRole') === 'admin' ? 8 : 4; $('uCode').value = String(a[0] % 10 ** n).padStart(n, '0'); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) act[b.dataset.a](b.dataset.v); });
$('find').oninput = drawStock; $('findO').oninput = drawOrders;
setInterval(() => { if (S && !document.hidden) load(); }, 20000);
document.addEventListener('visibilitychange', () => { if (S && !document.hidden) load(); });
load();
