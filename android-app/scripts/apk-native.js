/* MoneyNote VN – tính năng chỉ có ở bản APK Android (không chạy trên web/desktop).
   1. Tự ghi giao dịch từ thông báo app ngân hàng / ví / Gmail → mở ô chat để xác nhận từng khoản.
   2. Nhắc hạn trả nợ, hạn thẻ tín dụng, nhắc việc, ngân sách sắp vượt (chạy cả khi app đóng).
   3. Widget màn hình chính: "Nhập nhanh" (bàn phím) và "Số dư".
   5. Chụp hoá đơn → đọc số tiền trên máy (ML Kit) → điền form + đính kèm ảnh vào giao dịch.
   6. Tự sao lưu dữ liệu mỗi ngày vào Tải xuống/MoneyNote (+ gửi lên Google Drive bằng 1 chạm).
   7. Lối tắt khi nhấn giữ biểu tượng app: Thêm chi / Thêm thu / Chụp hoá đơn.
   Plugin native: MoneyNotePlugin.java (tên "MoneyNote"). */
(function () {
  'use strict';
  var C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  var MN = C.Plugins && C.Plugins.MoneyNote;
  if (!MN) return;
  var FS = C.Plugins.Filesystem;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var nz = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd'); };
  var K = function (n) { try { return fmtK(n); } catch (e) { return String(n); } };
  var vnd = function (n) { return Math.round(n).toLocaleString('vi-VN') + ' đ'; };
  var td = function () { try { return today(); } catch (e) { var d = new Date(); return iso(d); } };
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function dmy(s) { var p = String(s || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : s; }
  function toastS(m) { try { toast(m); } catch (e) { } }
  function dbReady() { return typeof db !== 'undefined' && db && Array.isArray(db.transactions) && typeof renderAll === 'function' && $('add-modal'); }
  function whenReady(fn) { (function w(n) { if (dbReady()) fn(); else if (n < 200) setTimeout(function () { w(n + 1); }, 150); })(0); }

  // ── Cài đặt riêng bản APK (lưu trên máy) ──
  var CFG_KEY = 'mnApkCfg';
  function cfg() { var c = {}; try { c = JSON.parse(localStorage.getItem(CFG_KEY) || '{}') || {}; } catch (e) { } return Object.assign({ remind: true, days: 3, budget: true, backup: true, recurring: false }, c); }
  function setCfg(k, v) { var c = cfg(); c[k] = v; localStorage.setItem(CFG_KEY, JSON.stringify(c)); }
  var st = {}; // trạng thái native gần nhất
  function refreshStatus() { return MN.status().then(function (s) { st = s || {}; return st; }).catch(function () { return st; }); }

  /* ════════ 1. Giao dịch từ thông báo ngân hàng ════════ */
  function captureText(it) {
    var head = it.src === 'mail' ? (it.title || 'Email') : (it.app || it.title || '');
    var body = String(it.text || '').trim();
    if (it.title && it.src !== 'mail' && nz(body).indexOf(nz(it.title)) < 0 && it.title !== it.app) body = it.title + ': ' + body;
    var d = new Date(+it.time || Date.now());
    // Thêm ngày nhận thông báo ở cuối (nếu tin đã có ngày thì ngày trong tin được dùng trước)
    return '[' + String(head).replace(/[\[\]]/g, '') + '] ' + body.replace(/\n+/g, ' ') + ' ' + String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
  }
  function banner(n) {
    var b = $('mn-cap-banner');
    if (!n) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('button'); b.id = 'mn-cap-banner'; b.type = 'button';
      b.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top) + 8px);z-index:400;border:none;border-radius:14px;padding:12px 14px;background:#1d4f7a;color:#fff;font:600 15px/1.35 inherit;font-family:inherit;text-align:left;box-shadow:0 8px 24px rgba(0,0,0,.25);display:flex;gap:10px;align-items:center';
      b.onclick = function () { reviewCaptures(); };
      document.body.appendChild(b);
    }
    b.innerHTML = '<span style="font-size:20px">📩</span><span style="flex:1">' + n + ' giao dịch từ thông báo ngân hàng chờ xác nhận</span><b style="background:#fff;color:#1d4f7a;border-radius:9px;padding:5px 10px">Xem</b>';
  }
  function checkCaptures() {
    return MN.getCaptures().then(function (r) { var n = (r && r.items || []).length; banner(n); return r.items || []; }).catch(function () { return []; });
  }
  function reviewCaptures() {
    whenReady(function () {
      MN.getCaptures().then(function (r) {
        var items = (r && r.items) || [];
        banner(0);
        if (!items.length) { toastS('Không có giao dịch nào chờ xác nhận'); return; }
        var text = items.map(captureText).join('\n\n');
        try { if (typeof showTab === 'function') showTab('home'); } catch (e) { }
        try { openQaChat(text); } catch (e) { console.warn(e); }
        MN.clearCaptures({ ids: items.map(function (x) { return x.id; }) }).catch(function () { });
      });
    });
  }
  MN.addListener('capture', function () { checkCaptures(); });

  /* ════════ 3a. Hàng chờ từ widget "Nhập nhanh" ════════ */
  var importing = false;
  function importWidgetQueue() {
    if (importing || !dbReady()) return;
    importing = true;
    MN.getWidgetQueue().then(function (r) {
      var items = (r && r.items) || [];
      if (!items.length) return;
      var have = new Set((db.transactions || []).map(function (t) { return t && t.wid; }).filter(Boolean));
      var accIds = new Set((db.accounts || []).map(function (a) { return a.id; }));
      var added = 0, sum = 0, base = Date.now();
      items.forEach(function (it, i) {
        if (have.has(it.id) || !(+it.amount > 0)) return;
        var t = { id: base + i, amount: Math.round(+it.amount), desc: it.desc || it.category, category: it.category, group: 'personal', flow: it.flow === 'in' ? 'in' : 'out', date: it.date || td(), note: '', account: accIds.has(it.account) ? it.account : mainAcctId(), wid: it.id };
        if (it.debtId && (db.debts || []).some(function (d) { return d.id === it.debtId; })) t.debtId = it.debtId;
        db.transactions.push(t); added++; sum += t.flow === 'in' ? t.amount : -t.amount;
      });
      if (added) {
        try { save(); } catch (e) { } try { renderAll(); } catch (e) { }
        toastS('Đã ghi ' + added + ' khoản từ widget (' + (sum < 0 ? '−' : '+') + K(Math.abs(sum)) + ') ✓');
      }
      return MN.clearWidgetQueue({ ids: items.map(function (x) { return x.id; }) });
    }).catch(function (e) { console.warn('widget queue', e); }).then(function () { importing = false; });
  }
  var wqT = null;
  MN.addListener('widgetTx', function () { clearTimeout(wqT); wqT = setTimeout(importWidgetQueue, 600); });

  /* ════════ 3b. Dữ liệu cho widget ════════ */
  function monthSpend() {
    var m0 = td().slice(0, 8) + '01', t0 = td(), mon = 0, day = 0;
    (db.transactions || []).forEach(function (t) {
      if (!t || t.group !== 'personal' || t.flow !== 'out' || t.debtPay) return;
      if (t.date >= m0 && t.date <= t0) mon += +t.amount || 0;
      if (t.date === t0) day += +t.amount || 0;
    });
    return { mon: mon, day: day };
  }
  function nextDue() {
    try {
      var ev = forecastData(31).events.filter(function (e) { return (e.type === 'Thẻ' || e.type === 'Nợ') && e.amt < 0; });
      if (!ev.length) return '';
      var e = ev[0];
      return 'Hạn ' + dmy(e.date).slice(0, 5) + ' · ' + String(e.name).replace(/\s*\(.*\)$/, '') + ' · ' + K(-e.amt);
    } catch (x) { return ''; }
  }
  var EMO = { 'Ăn uống': '🍜', 'Di chuyển': '🚗', 'Mua sắm': '🛒', 'Giáo dục': '📚', 'Y tế': '🏥', 'Điện': '⚡', 'Nước': '💧', 'Internet': '🌐', 'Truyền hình': '📺', 'Điện thoại': '📱', 'Thuê nhà': '🏘️', 'Bảo hiểm': '🛡️', 'Hiếu hỉ': '💐', 'Lưu trú': '🏨', 'Chăm sóc cá nhân': '💇', 'Biếu tặng / Từ thiện': '💝', 'Giải trí': '🎮', 'Gia đình': '👨‍👩‍👧', 'Khác': '🗂️', 'Lương': '💼', 'Thưởng': '🎁', 'Thu nhập tăng ca': '💻', 'Lợi nhuận đầu tư': '📈', 'Được tặng / cho': '🧧', 'Bán đồ / thanh lý': '🏷️', 'Dịch vụ': '🛠️', 'Trả nợ': '💳', 'Lãi vay': '🏦', 'Cà phê': '☕', 'Xăng xe': '⛽', 'Siêu thị': '🛒' };
  function emoji(name, flow) {
    if (EMO[name]) return EMO[name];
    try {
      var hit = (DOMAIN_CATS.personal[flow] || []).find(function (c) { return c[0] === name; });
      var ic = hit && hit[1];
      if (ic && String(ic).charAt(0) !== '<' && String(ic).length <= 8) return ic;
    } catch (e) { }
    var n = nz(name);
    if (/tra no|vay/.test(n)) return '💳';
    if (/dich vu/.test(n)) return '🛠️';
    if (/lai/.test(n)) return '🏦';
    return flow === 'in' ? '💰' : '🗂️';
  }
  // Tên icon SVG của app cho danh mục (khớp CAT_ICONS[tên] với bộ I) → widget dùng drawable ic_cat_<tên>
  function iconKey(name, flow) {
    try {
      var svg = CAT_ICONS[name];
      if (svg) for (var k in I) if (I[k] === svg) return k;
    } catch (e) { }
    var n = nz(name);
    if (/tra no|vay/.test(n)) return 'card';
    if (/lai/.test(n)) return 'bank';
    return flow === 'in' ? 'coin' : 'clip';
  }
  function topCats(flow) {
    var since = iso(new Date(Date.now() - 90 * 864e5)), cnt = {};
    (db.transactions || []).forEach(function (t) {
      if (!t || t.group !== 'personal' || t.flow !== flow || t.debtPay || t.debtInt || !t.category || t.date < since) return;
      if (t.category === 'Trả nợ' || t.category === 'Lãi vay') return;
      cnt[t.category] = (cnt[t.category] || 0) + 1;
    });
    var names = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; });
    try { (DOMAIN_CATS.personal[flow] || []).forEach(function (c) { if (names.indexOf(c[0]) < 0 && c[0] !== 'Trả nợ') names.push(c[0]); }); } catch (e) { }
    return names.slice(0, 4).map(function (n) { return { n: n, k: iconKey(n, flow), i: emoji(n, flow) }; });
  }
  function openDebts() {
    var ch = false;
    var L = (db.debts || []).filter(function (d) { return d && d.kind !== 'receivable' && !d.settled && (+d.remaining || 0) > 0; }).slice(0, 4).map(function (d) {
      if (!d.id) { d.id = 'dt_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); ch = true; }
      return { n: d.name || d.party || 'Khoản nợ', k: 'card', i: '💳', id: d.id };
    });
    if (ch) { try { save(); } catch (e) { } }
    return L;
  }
  // Tên ngắn cho nút trên widget: "Thẻ VP Bank" → "VP", "Tiền mặt" giữ nguyên
  function shortName(n, t) {
    var s = String(n || '').replace(/^(thẻ|the|tài khoản|tai khoan|tk|ví|vi)\s+/i, '').replace(/\s+(bank|ngân hàng)$/i, '').trim();
    var AB = { vietcombank: 'VCB', techcombank: 'TCB', vietinbank: 'VietinBank', sacombank: 'STB', agribank: 'Agribank', vpbank: 'VP', mbbank: 'MB', tpbank: 'TPB', hdbank: 'HDB' };
    var k = s.toLowerCase().replace(/\s+/g, ''); if (AB[k]) s = AB[k];
    if (!s) s = String(n || '');
    return s.length > 9 ? s.slice(0, 8) + '…' : s;
  }
  // Tài khoản hiện trên widget: theo danh sách anh chọn trong Cài đặt (cfg.wAccts, tối đa 5).
  // Chưa chọn thì mặc định: Tiền mặt, VP, VIB, MB (theo thứ tự đó, nếu có), không có thì lấy 5 cái dùng nhiều nhất.
  var W_DEFAULT = ['tien mat', 'vp', 'vib', 'mb'];
  function allAccts() { return (db.accounts || []).filter(function (a) { return a && !a.hidden && !a.archived; }); }
  function widgetAcctIds() {
    var L = allAccts(), ids = L.map(function (a) { return a.id; });
    var c = cfg().wAccts;
    if (Array.isArray(c) && c.length) { var f = c.filter(function (id) { return ids.indexOf(id) >= 0; }); if (f.length) return f.slice(0, 5); }
    var pick = [];
    W_DEFAULT.forEach(function (tok) {
      var re = new RegExp('(^|[^a-z0-9])' + tok + '([^a-z0-9]|$)');
      var a = L.find(function (x) { return pick.indexOf(x.id) < 0 && (tok === 'tien mat' ? (x.type === 'cash' || re.test(nz(x.name))) : re.test(nz(x.name))); });
      if (a) pick.push(a.id);
    });
    if (pick.length >= 2) return pick;
    var since = iso(new Date(Date.now() - 60 * 864e5)), cnt = {};
    (db.transactions || []).forEach(function (t) { if (t && t.account && t.date >= since) cnt[t.account] = (cnt[t.account] || 0) + 1; });
    var main = ''; try { main = mainAcctId(); } catch (e) { }
    return L.map(function (a) { return { id: a.id, s: (cnt[a.id] || 0) + (a.id === main ? 1000 : 0) }; }).sort(function (x, y) { return y.s - x.s; }).slice(0, 5).map(function (x) { return x.id; });
  }
  function accts() {
    var byId = {}; allAccts().forEach(function (a) { byId[a.id] = a; });
    return widgetAcctIds().map(function (id) {
      var a = byId[id], b = 0; try { b = acctBalance(a); } catch (e) { }
      return { id: a.id, n: a.name, s: shortName(a.name, a.type), t: a.type || '', b: Math.round(b || 0) };
    });
  }
  var lastW = '', lastKp = '';
  function pushWidgets() {
    if (!dbReady()) return;
    try {
      var cash = (db.accounts || []).filter(function (a) { return a.type !== 'credit'; }).reduce(function (s, a) { return s + acctBalance(a); }, 0);
      var sp = monthSpend(), B = +((db.budgets || {}).personal) || 0;
      var n = new Date();
      var w = { balance: (cash < 0 ? '−' : '') + vnd(Math.abs(cash)), today: K(sp.day), month: K(sp.mon) + (B ? ' / ' + K(B) : ''), due: nextDue(), hide: document.body.classList.contains('ft-priv') };
      var key = JSON.stringify(w);
      if (key !== lastW) { lastW = key; w.updated = String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0'); MN.setWidget(w).catch(function () { }); }
      var kp = { out: topCats('out'), in: topCats('in'), debt: openDebts(), accts: accts() };
      var k2 = JSON.stringify(kp);
      if (k2 !== lastKp) { lastKp = k2; MN.setKeypadData({ data: kp }).catch(function () { }); }
    } catch (e) { console.warn('widget', e); }
  }

  /* ════════ 2. Nhắc lịch + ngân sách ════════ */
  function at8(dateStr, minus) { var d = new Date(dateStr + 'T08:00:00'); d.setDate(d.getDate() - (minus || 0)); return d.getTime(); }
  var lastRem = '';
  function pushReminders() {
    if (!dbReady()) return;
    var c = cfg(), items = [], now = Date.now(), id = 7000;
    if (c.remind) {
      try {
        var types = c.recurring ? ['Thẻ', 'Nợ', 'Định kỳ'] : ['Thẻ', 'Nợ'];
        forecastData(62).events.filter(function (e) { return types.indexOf(e.type) >= 0 && e.amt < 0; }).forEach(function (e) {
          var nm = String(e.name), amt = K(-e.amt);
          var before = at8(e.date, +c.days || 3);
          if (+c.days > 0 && before > now) items.push({ id: id++, at: before, title: 'Sắp đến hạn · còn ' + c.days + ' ngày', body: nm + ' · ' + amt + ' · hạn ' + dmy(e.date), action: 'open' });
          var on = at8(e.date, 0);
          if (on > now) items.push({ id: id++, at: on, title: 'Hôm nay đến hạn', body: nm + ' · ' + amt, action: 'open' });
        });
      } catch (e) { console.warn('remind', e); }
      try {
        JSON.parse(localStorage.getItem('ftRemind') || '[]').filter(function (r) { return r && !r.done && r.date; }).forEach(function (r) {
          var t = at8(r.date, 0);
          if (t > now) items.push({ id: id++, at: t, title: 'Nhắc việc', body: r.text || 'Nhắc việc', action: 'open' });
        });
      } catch (e) { }
    }
    items.sort(function (a, b) { return a.at - b.at; });
    items = items.slice(0, 150);
    var key = JSON.stringify(items);
    if (key === lastRem) return;
    lastRem = key;
    MN.setReminders({ items: items }).catch(function (e) { console.warn('setReminders', e); });
  }
  function checkBudget() {
    if (!dbReady() || !cfg().budget) return;
    var m = td().slice(0, 7), key = 'mnApkBud', S = {};
    try { S = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { }
    if (S.m !== m) S = { m: m, f: {} };
    var tx = (db.transactions || []).filter(function (t) { return t && t.group === 'personal' && t.flow === 'out' && !t.debtPay && String(t.date).slice(0, 7) === m; });
    var spent = tx.reduce(function (s, t) { return s + (+t.amount || 0); }, 0);
    var byCat = {}; tx.forEach(function (t) { var c = t.category || 'Khác'; byCat[c] = (byCat[c] || 0) + (+t.amount || 0); });
    var checks = [];
    var B = +((db.budgets || {}).personal) || 0; if (B > 0) checks.push(['__total', 'Ngân sách tháng', spent, B]);
    var cb = db.catBudgets || {}; Object.keys(cb).forEach(function (c) { if (+cb[c] > 0) checks.push([c, 'Ngân sách ' + c, byCat[c] || 0, +cb[c]]); });
    var nid = 4300, changed = false;
    checks.forEach(function (x) {
      var pct = Math.round(x[2] / x[3] * 100), lvl = pct >= 100 ? 100 : pct >= 85 ? 85 : 0;
      if (lvl && (S.f[x[0]] || 0) < lvl) {
        S.f[x[0]] = lvl; changed = true;
        var body = lvl >= 100 ? 'Đã chi ' + K(x[2]) + ' / ' + K(x[3]) + ' · vượt ' + K(x[2] - x[3]) : 'Đã chi ' + K(x[2]) + ' / ' + K(x[3]) + ' (' + pct + '%) · còn ' + K(x[3] - x[2]);
        MN.notifyNow({ id: nid++, title: (lvl >= 100 ? '⚠ Vượt ' : 'Sắp chạm ') + x[1].toLowerCase(), body: body, action: 'open' }).catch(function () { });
      }
    });
    if (changed) localStorage.setItem(key, JSON.stringify(S));
  }

  /* ════════ 6. Sao lưu tự động ════════ */
  var BK_KEY = 'mnApkBackup';
  function bkInfo() { try { return JSON.parse(localStorage.getItem(BK_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function backupNow(manual) {
    if (!dbReady()) return Promise.resolve();
    var data; try { data = JSON.stringify(ftFull()); } catch (e) { data = JSON.stringify(db); }
    var name = 'moneynote-auto-' + td() + '.json';
    return MN.saveBackup({ name: name, data: data, keep: 14, prefix: 'moneynote-auto-' }).then(function (r) {
      localStorage.setItem(BK_KEY, JSON.stringify({ at: Date.now(), path: r.path, bytes: r.bytes }));
      if (manual) toastS('Đã sao lưu vào ' + r.path + ' ✓');
      renderPanel();
    }).catch(function (e) { if (manual) alert(e && e.message || e); console.warn('backup', e); });
  }
  function autoBackup() {
    if (!cfg().backup || !dbReady() || !(db.transactions || []).length) return;
    var b = bkInfo(), last = +b.at || 0;
    var sameDay = last && iso(new Date(last)) === td();
    if (!sameDay || Date.now() - last > 10 * 60000) backupNow(false);
  }

  /* ════════ 5. Chụp hoá đơn ════════ */
  var pendingRcpt = null, curEdit = null, scanOpening = false;
  function parseReceipt(r) {
    var lines = (r.lines && r.lines.length) ? r.lines.slice() : String(r.text || '').split('\n').map(function (t, i) { return { t: t, y: i * 10, h: 10, x: 0 }; });
    lines.forEach(function (l) { l.n = nz(l.t); l.cy = (+l.y || 0) + (+l.h || 0) / 2; });
    lines.sort(function (a, b) { return (a.y || 0) - (b.y || 0); });
    function amounts(t, loose) {
      var s = String(t).replace(/(\d)[oO]/g, '$10').replace(/[oO](\d)/g, '0$1'), out = [], m;
      var re = /(?<![\d.,])(\d{1,3}(?:[.,\s]\d{3})+|\d{4,9})(?:[.,]\d{1,2})?(?![\d])\s*(đ|d\b|vnd|₫)?/gi;
      while ((m = re.exec(s))) {
        var sep = /[.,\s]/.test(m[1]), v = +m[1].replace(/[.,\s]/g, '');
        if (v < 1000 || v >= 1e10) continue;
        if (!sep && !m[2] && !loose) continue;
        if (!sep && v >= 1900 && v <= 2100 && !m[2]) continue;
        out.push(v);
      }
      return out;
    }
    var BAD = /(tien thua|tra lai|khach dua|tien khach|change|tien mat|cash|giam gia|chiet khau|discount|vat|thue|tax|tich diem|diem)/;
    var PRI = [/(tong cong|tong thanh toan|can thanh toan|khach (can|phai) tra|phai thanh toan|grand total|total due|amount due)/, /(thanh toan|total|tong tien)/, /(tong|thanh tien|so tien|cong)/];
    var best = null;
    lines.forEach(function (l, i) {
      if (BAD.test(l.n)) return;
      var p = PRI.findIndex(function (re) { return re.test(l.n); });
      if (p < 0) return;
      var c = amounts(l.t, true);
      if (!c.length && l.h) lines.forEach(function (o) { if (o !== l && Math.abs(o.cy - l.cy) < (l.h || 10) * 0.7 && (o.x || 0) > (l.x || 0) && !BAD.test(o.n)) c = c.concat(amounts(o.t, true)); });
      if (!c.length && lines[i + 1] && !BAD.test(lines[i + 1].n)) c = amounts(lines[i + 1].t, true);
      if (!c.length) return;
      var v = Math.max.apply(null, c);
      if (!best || p < best.p || (p === best.p)) best = { p: p, v: v };
    });
    var amount = best ? best.v : 0;
    if (!amount) {
      var all = [];
      lines.forEach(function (l) { if (!BAD.test(l.n)) all = all.concat(amounts(l.t, false)); });
      if (all.length) amount = Math.max.apply(null, all);
    }
    var desc = '';
    for (var i = 0; i < Math.min(lines.length, 8); i++) {
      var t = String(lines[i].t || '').trim(), n = lines[i].n;
      if ((t.match(/\p{L}/gu) || []).length < 3) continue;
      if (/(hoa don|receipt|phieu|dia chi|^dc|\bdc\b|tel|dien thoai|\bdt\b|mst|ma so thue|sdt|hotline|www|http|ngay|gio|so hd|so:|thu ngan|nhan vien|ban so|^ma )/.test(n)) continue;
      desc = t.replace(/\s+/g, ' ').slice(0, 40); break;
    }
    var date = '';
    var dm = /(?<!\d)(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?!\d)/.exec(String(r.text || ''));
    if (dm && +dm[1] <= 31 && +dm[2] <= 12) { var y = +dm[3] < 100 ? 2000 + +dm[3] : +dm[3]; var dd = new Date(y, +dm[2] - 1, +dm[1]); if (dd <= new Date() && y > 2000) date = iso(dd); }
    return { amount: amount, desc: desc, date: date };
  }
  window.mnParseReceipt = parseReceipt;
  function modalOpen() { var m = $('add-modal'); return !!(m && m.classList.contains('open')); }
  function fillForm(p) {
    if (p.amount) { try { setMoneyVal('f-amount', p.amount); var a = $('f-amount'); if (a) a.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { } }
    var d = $('f-desc'); if (d && p.desc && !d.value.trim()) { d.value = p.desc; d.dispatchEvent(new Event('input', { bubbles: true })); }
    var f = $('f-date'); if (f && p.date) { f.value = p.date; f.dispatchEvent(new Event('change', { bubbles: true })); try { syncDateDisplays(); } catch (e) { } }
  }
  function scan(source) {
    whenReady(function () {
      MN.takePhoto({ source: source || 'camera' }).then(function (r) {
        var p = parseReceipt(r || {});
        pendingRcpt = { b64: r.base64 };
        if (modalOpen()) { fillForm(p); }
        else {
          scanOpening = true;
          try { openAddModal('personal'); setTxType('expense'); } catch (e) { }
          scanOpening = false;
          setTimeout(function () { fillForm(p); }, 120);
        }
        rcptBar();
        toastS(p.amount ? 'Đọc được ' + K(p.amount) + (p.desc ? ' · ' + p.desc : '') + ' — kiểm tra rồi Lưu' : 'Chưa đọc được số tiền, nhập tay giúp mình nhé');
      }).catch(function (e) { var m = String(e && e.message || e); if (!/cancel/i.test(m)) alert('Không chụp được hoá đơn: ' + m); });
    });
  }
  window.mnScanReceipt = scan;
  function rcptPath(id) { return 'receipts/' + String(id).replace(/[^\w.-]/g, '_') + '.jpg'; }
  function attach(txId) {
    if (!pendingRcpt || !FS) return;
    var b64 = pendingRcpt.b64; pendingRcpt = null;
    FS.writeFile({ path: rcptPath(txId), data: b64, directory: 'DATA', recursive: true }).then(function () {
      var t = (db.transactions || []).find(function (x) { return String(x.id) === String(txId); });
      if (t) { t.receipt = 1; try { save(); } catch (e) { } }
      toastS('Đã đính kèm ảnh hoá đơn ✓');
    }).catch(function (e) { alert('Không lưu được ảnh hoá đơn: ' + (e && e.message || e)); });
  }
  function viewReceipt() {
    if (pendingRcpt) { viewImg('data:image/jpeg;base64,' + pendingRcpt.b64); return; }
    if (curEdit == null || !FS) return;
    FS.readFile({ path: rcptPath(curEdit), directory: 'DATA' }).then(function (r) { viewImg('data:image/jpeg;base64,' + r.data); })
      .catch(function () { alert('Ảnh hoá đơn chỉ lưu trên máy đã chụp, không tìm thấy trên máy này.'); });
  }
  window.mnViewReceipt = viewReceipt;
  function rcptBar() {
    var m = $('add-modal'); if (!m) return;
    var bar = $('mn-rcpt-bar');
    if (!bar) {
      var title = $('modal-title-text'); if (!title) return;
      bar = document.createElement('div'); bar.id = 'mn-rcpt-bar';
      bar.style.cssText = 'display:flex;gap:6px;margin:0 0 10px;flex-wrap:wrap';
      title.after(bar);
    }
    var t = curEdit != null && (db.transactions || []).find(function (x) { return String(x.id) === String(curEdit); });
    var has = !!pendingRcpt || !!(t && t.receipt);
    var b = function (l, fn, hl) { return '<button type="button" onclick="' + fn + '" style="flex:1;min-height:38px;border:1px solid ' + (hl ? 'transparent' : 'var(--bdr,#dfe5ee)') + ';border-radius:10px;background:' + (hl ? 'var(--navy,#1d4f7a)' : 'var(--light,#f0f2f8)') + ';color:' + (hl ? '#fff' : 'var(--text)') + ';font:600 14px inherit;font-family:inherit;cursor:pointer;white-space:nowrap">' + l + '</button>'; };
    bar.innerHTML = b('📷 Chụp hoá đơn', "mnScanReceipt('camera')") + b('🖼 Chọn ảnh', "mnScanReceipt('gallery')") + (has ? b('🧾 Xem ảnh', 'mnViewReceipt()', true) : '');
    bar.style.display = (typeof txType !== 'undefined' && (txType === 'crypto' || txType === 'xfer')) ? 'none' : 'flex';
  }

  /* ════════ Móc vào app ════════ */
  function wrap(name, before, after) {
    var o = window[name]; if (typeof o !== 'function' || o.__mnApk) return;
    var w = function () { var ctx = before ? before.apply(this, arguments) : null; var r = o.apply(this, arguments); try { if (after) after.call(this, ctx, arguments); } catch (e) { console.warn(e); } return r; };
    w.__mnApk = 1; window[name] = w;
  }
  var tick = null;
  function onChange() {
    clearTimeout(tick);
    tick = setTimeout(function () { pushWidgets(); pushReminders(); checkBudget(); autoBackup(); }, 1500);
  }
  function hookApp() {
    wrap('renderAll', null, onChange);
    wrap('openAddModal', null, function () { curEdit = null; if (!scanOpening) pendingRcpt = null; setTimeout(rcptBar, 0); });
    wrap('openEditTx', null, function (c, args) { curEdit = args[0]; pendingRcpt = null; setTimeout(rcptBar, 0); });
    wrap('setTxType', null, function () { setTimeout(rcptBar, 0); });
    wrap('saveTransaction', function () {
      return { ids: new Set((db.transactions || []).map(function (t) { return String(t.id); })), edit: (typeof editTxId !== 'undefined' && editTxId != null) ? editTxId : curEdit, had: !!pendingRcpt };
    }, function (c) {
      if (!c || !c.had || !pendingRcpt || modalOpen()) return;
      var fresh = (db.transactions || []).filter(function (t) { return !c.ids.has(String(t.id)) && t.flow === 'out' && !t.debtInt; });
      var target = fresh.length ? fresh[0].id : c.edit;
      if (target != null) attach(target);
    });
    wrap('renderSettings', null, function () { setTimeout(renderPanel, 0); });
  }

  /* ════════ Bảng cài đặt "Tính năng Android" (Cài đặt › Dữ liệu) ════════ */
  window.mnApk = {
    perm: function () { MN.openListenerSettings(); },
    appInfo: function () { MN.openAppSettings(); },
    review: reviewCaptures,
    capture: function (on) { MN.setCaptureOn({ on: on }).then(function (s) { st = s; renderPanel(); }); },
    notify: function () { MN.requestNotify().then(function (s) { st = s; renderPanel(); if (!s.notify) MN.openAppSettings(); }); },
    set: function (k, v) { setCfg(k, v); lastRem = ''; pushReminders(); if (k === 'backup' && v) autoBackup(); setTimeout(function () { refreshStatus().then(renderPanel); }, 400); },
    backup: function () { backupNow(true); },
    drive: function () { try { exportJSON(); } catch (e) { alert(e.message); } },
    scan: function () { scan('camera'); },
    wAcct: function (id) {
      var L = widgetAcctIds().slice(), i = L.indexOf(id);
      if (i >= 0) { if (L.length > 1) L.splice(i, 1); } else if (L.length < 5) L.push(id); else { toastS('Tối đa 5 tài khoản'); return; }
      setCfg('wAccts', L); lastKp = ''; pushWidgets(); renderPanel();
    }
  };
  function sw(on, fn) { return '<button type="button" role="switch" aria-checked="' + !!on + '" onclick="' + fn + '" style="flex-shrink:0;width:50px;height:30px;border-radius:15px;border:none;background:' + (on ? 'var(--green,#1e9e5a)' : '#c5ccd6') + ';position:relative;cursor:pointer"><span style="position:absolute;top:3px;left:' + (on ? 23 : 3) + 'px;width:24px;height:24px;border-radius:12px;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3)"></span></button>'; }
  function btn(l, fn, main) { return '<button type="button" onclick="' + fn + '" style="min-height:40px;padding:8px 12px;border-radius:10px;border:1px solid ' + (main ? 'transparent' : 'var(--bdr,#dfe5ee)') + ';background:' + (main ? 'var(--navy,#1d4f7a)' : 'var(--light,#f0f2f8)') + ';color:' + (main ? '#fff' : 'var(--text)') + ';font:600 14px inherit;font-family:inherit;cursor:pointer">' + l + '</button>'; }
  function row(title, sub, right) { return '<div style="display:flex;gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--bdr,#e3e8ef)"><div style="flex:1;min-width:0"><div style="font-weight:700;font-size:15px">' + title + '</div>' + (sub ? '<div style="font-size:13px;color:var(--muted);margin-top:2px;line-height:1.45">' + sub + '</div>' : '') + '</div>' + (right || '') + '</div>'; }
  function renderPanel() {
    var host = $('settings-export'); if (!host) return;
    var el = $('mn-apk-panel');
    if (!el) { el = document.createElement('div'); el.id = 'mn-apk-panel'; el.className = 'card'; el.style.cssText = 'margin-top:14px;padding:14px 15px'; host.insertBefore(el, host.firstChild); }
    var c = cfg(), b = bkInfo();
    var lis = !!st.listener, cap = st.captureOn !== false;
    var h = '<div style="font-weight:800;font-size:16px;margin-bottom:4px">📱 Tính năng bản Android</div>';
    h += row('Tự ghi giao dịch từ thông báo', lis
      ? (cap ? 'Đang bật · đọc thông báo biến động số dư của app ngân hàng, ví điện tử và Gmail, rồi hỏi bạn xác nhận.' : 'Đang tắt.') + (st.pending ? '<br><a href="javascript:void 0" onclick="mnApk.review()" style="color:var(--navy);font-weight:700">' + st.pending + ' giao dịch chờ xác nhận · Xem</a>' : '')
      : 'Chưa cấp quyền. Bấm <b>Cấp quyền</b> → bật <b>MoneyNote</b>. Nếu Android báo <i>“Cài đặt bị hạn chế”</i>: bấm <b>Thông tin app</b> → nút ⋮ góc trên → <b>Cho phép cài đặt bị hạn chế</b>, rồi cấp quyền lại.',
      lis ? sw(cap, 'mnApk.capture(' + !cap + ')') : '');
    if (!lis) h += '<div style="display:flex;gap:8px;padding-bottom:6px">' + btn('Cấp quyền', 'mnApk.perm()', true) + btn('Thông tin app', 'mnApk.appInfo()') + '</div>';
    h += row('Nhắc hạn trả nợ & thẻ tín dụng', (c.remind ? 'Nhắc lúc 8:00, trước hạn <select onchange="mnApk.set(\'days\',+this.value)" style="font:inherit;border:1px solid var(--bdr);border-radius:6px;background:var(--light);color:var(--text)">' + [1, 2, 3, 5, 7].map(function (n) { return '<option' + (+c.days === n ? ' selected' : '') + ' value="' + n + '">' + n + ' ngày</option>'; }).join('') + '</select> và đúng ngày hạn · đã đặt ' + (st.reminders || 0) + ' lời nhắc.' : 'Đang tắt.') + (st.notify === false ? '<br><a href="javascript:void 0" onclick="mnApk.notify()" style="color:var(--red);font-weight:700">Chưa cho phép thông báo · Bật</a>' : ''), sw(c.remind, 'mnApk.set(\'remind\',' + !c.remind + ')'));
    h += row('Nhắc cả khoản định kỳ', 'Tiền nhà, điện, nước… đã cài ở mục Định kỳ.', sw(c.recurring, 'mnApk.set(\'recurring\',' + !c.recurring + ')'));
    h += row('Cảnh báo ngân sách', 'Báo khi chi tiêu tháng (tổng hoặc từng danh mục) đạt 85% và khi vượt 100%.', sw(c.budget, 'mnApk.set(\'budget\',' + !c.budget + ')'));
    h += row('Tự sao lưu mỗi ngày', (c.backup ? 'Lưu vào <b>Tải xuống/MoneyNote</b>, giữ 14 ngày gần nhất.' : 'Đang tắt.') + (b.at ? '<br>Lần cuối: ' + new Date(b.at).toLocaleString('vi-VN') + (b.bytes ? ' · ' + Math.round(b.bytes / 1024) + ' KB' : '') : ''), sw(c.backup, 'mnApk.set(\'backup\',' + !c.backup + ')'));
    h += '<div style="display:flex;gap:8px;padding-bottom:6px;flex-wrap:wrap">' + btn('Sao lưu ngay', 'mnApk.backup()') + btn('Gửi lên Google Drive', 'mnApk.drive()') + '</div>';
    h += row('Chụp hoá đơn', 'Đọc số tiền, tên cửa hàng, ngày trên hoá đơn (ngay trên máy, không cần mạng) và đính kèm ảnh vào giao dịch. Cũng có nút này trong form Thêm giao dịch.', btn('📷 Chụp', 'mnApk.scan()', true));
    var wIds = widgetAcctIds();
    h += row('Tài khoản trên widget Nhập nhanh', 'Chạm để chọn (tối đa 5, theo thứ tự chạm).', '');
    h += '<div style="display:flex;gap:6px;flex-wrap:wrap;padding-bottom:8px">' + allAccts().map(function (a) { var on = wIds.indexOf(a.id) >= 0; return '<button type="button" onclick="mnApk.wAcct(\'' + esc(a.id) + '\')" style="min-height:34px;padding:6px 12px;border-radius:17px;border:1px solid ' + (on ? 'transparent' : 'var(--bdr,#dfe5ee)') + ';background:' + (on ? 'var(--navy,#1d4f7a)' : 'var(--light,#f0f2f8)') + ';color:' + (on ? '#fff' : 'var(--text)') + ';font:600 13px inherit;font-family:inherit;cursor:pointer">' + (on ? (wIds.indexOf(a.id) + 1) + '. ' : '') + esc(a.name) + '</button>'; }).join('') + '</div>';
    h += row('Widget & lối tắt', 'Nhấn giữ màn hình chính → <b>Tiện ích</b> → MoneyNote: <b>Nhập nhanh</b> (bàn phím ghi thu chi ngay trên màn hình) hoặc <b>Số dư</b>. Nhấn giữ biểu tượng app để mở nhanh <b>Thêm chi / Thêm thu / Chụp hoá đơn</b>.', '');
    el.innerHTML = h;
  }

  /* ════════ Mở app từ lối tắt / widget / thông báo ════════ */
  function runAction(a) {
    if (!a || !a.action) return;
    whenReady(function () {
      var amt = +a.amount || 0;
      switch (a.action) {
        case 'add_out': case 'add_in':
          try { closeQaChat(); } catch (e) { }
          try { openAddModal('personal'); setTxType(a.action === 'add_in' ? 'income' : 'expense'); if (amt) setMoneyVal('f-amount', amt); setTimeout(function () { var f = $('f-amount'); if (f) f.focus(); }, 250); } catch (e) { console.warn(e); }
          break;
        case 'scan': scan('camera'); break;
        case 'captures': reviewCaptures(); break;
      }
    });
  }
  MN.addListener('action', runAction);

  function onResume() {
    refreshStatus().then(function () { renderPanel(); });
    checkCaptures();
    setTimeout(importWidgetQueue, 800);
    onChange();
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) onResume(); });

  function start() {
    whenReady(function () {
      hookApp();
      MN.consumeAction().then(runAction).catch(function () { });
      refreshStatus().then(function (s) {
        renderPanel();
        // Xin quyền thông báo một lần (Android 13+) để nhắc lịch hiện được
        if (s && s.notify === false && !localStorage.getItem('mnApkAskedNotify')) { localStorage.setItem('mnApkAskedNotify', '1'); MN.requestNotify().then(function (x) { st = x; renderPanel(); }).catch(function () { }); }
      });
      checkCaptures();
      setTimeout(importWidgetQueue, 2500);
      onChange();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 600); });
  else setTimeout(start, 600);
})();
