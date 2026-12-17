// ปฏิทินทอง (iPad) — standalone copy of the Pixel Farm calendar. Everything is stored on the device
// in IndexedDB (fallback localStorage): appointments, Saturday shift, handwriting per day.
{
const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const TH_MON_S = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const TH_WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

const cal = { events: [], hol: {}, shift: { start: null, overrides: {} }, inkDays: new Set(), view: null, sel: null,
              picking: false, end: null };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (key, n) => { const d = parseYmd(key); return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
const evEnd = e => e.end || e.date;
const onDay = (e, key) => e.date <= key && key <= evEnd(e);
const dayDiff = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 864e5);
const shortDate = key => { const d = parseYmd(key); return `${TH_WD[d.getDay()]} ${d.getDate()} ${TH_MON_S[d.getMonth()]}`; };
const rangeText = (a, b) => { const x = parseYmd(a), y = parseYmd(b);
  return x.getMonth() === y.getMonth() && x.getFullYear() === y.getFullYear()
    ? `${x.getDate()}–${y.getDate()} ${TH_MON_S[y.getMonth()]}` : `${x.getDate()} ${TH_MON_S[x.getMonth()]} – ${y.getDate()} ${TH_MON_S[y.getMonth()]}`; };
const $c = id => document.getElementById(id);
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

// ---------- on-device storage ----------
const store = (() => {
  let dbp = null;
  try {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('gold-cal', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  } catch (e) { dbp = Promise.reject(e); }
  const tx = (mode, fn) => dbp.then(db => new Promise((res, rej) => {
    const t = db.transaction('kv', mode), s = t.objectStore('kv'), out = fn(s);
    t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error);
  }));
  const LS = 'gold-cal:';
  return {
    get: k => tx('readonly', s => s.get(k)).catch(() => { try { return JSON.parse(localStorage.getItem(LS + k)); } catch (e) { return null; } }),
    set: (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) {} }),
    del: k => tx('readwrite', s => s.delete(k)).catch(() => { try { localStorage.removeItem(LS + k); } catch (e) {} }),
    keys: () => tx('readonly', s => s.getAllKeys()).catch(() => Object.keys(localStorage).filter(k => k.startsWith(LS)).map(k => k.slice(LS.length))),
  };
})();
const saveEvents = () => store.set('events', cal.events);
const saveShift = () => store.set('shift', cal.shift);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function loadLocal() {
  cal.events = (await store.get('events')) || [];
  cal.shift = (await store.get('shift')) || { start: null, overrides: {} };
  cal.inkDays = new Set(((await store.keys()) || []).filter(k => String(k).startsWith('ink:')).map(k => k.slice(4)));
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
}

async function loadHolidays() {
  try {
    const j = await (await fetch('holidays.json')).json();
    cal.hol = {};
    j.days.forEach(h => { cal.hol[h.d] = h; });
    renderCal();
  } catch (e) { setTimeout(loadHolidays, 30000); }
}

// ---------- Chinese lunar calendar (lunar.json from Pixel Farm make-lunar.ps1, 2025–2035) ----------
const CN_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const CN_MON = ['', '正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
const CN_WD = ['日', '一', '二', '三', '四', '五', '六'];
const STEMS = '甲乙丙丁戊己庚辛壬癸', BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
const ZOD_TH = ['ชวด', 'ฉลู', 'ขาล', 'เถาะ', 'มะโรง', 'มะเส็ง', 'มะเมีย', 'มะแม', 'วอก', 'ระกา', 'จอ', 'กุน'];
const ZOD_EMO = ['🐭', '🐮', '🐯', '🐰', '🐲', '🐍', '🐴', '🐐', '🐵', '🐔', '🐶', '🐷'];
const ELEM_TH = ['ไม้', 'ไม้', 'ไฟ', 'ไฟ', 'ดิน', 'ดิน', 'ทอง', 'ทอง', 'น้ำ', 'น้ำ'];
const lun = { start: null, days: null, terms: {} };
const cnDay = d => d <= 10 ? '初' + CN_NUM[d] : d < 20 ? '十' + CN_NUM[d - 10] : d === 20 ? '二十'
  : d < 30 ? '廿' + CN_NUM[d - 20] : '三十';
async function loadLunar() {
  try {
    const j = await (await fetch('lunar.json')).json();
    lun.start = parseYmd(j.start); lun.days = j.days; lun.terms = j.terms;
    renderCal();
  } catch (e) { setTimeout(loadLunar, 30000); }
}
function lunarOf(key) {
  if (!lun.days) return null;
  const s = lun.days[dayDiff(ymd(lun.start), key)];
  if (!s) return null;
  const [m, d] = s.split('/').map(Number);
  return { m: Math.abs(m), d, leap: m < 0 };
}
const dayGZ = key => ((dayDiff('1949-10-01', key) % 60) + 60) % 60;   // 1949-10-01 = 甲子
function lunarYear(key) {
  const g = parseYmd(key), l = lunarOf(key);
  return l && l.m >= 10 && g.getMonth() <= 2 ? g.getFullYear() - 1 : g.getFullYear();
}
const yearGZ = y => ((y - 4) % 60 + 60) % 60;
const gzText = i => STEMS[i % 10] + BRANCHES[i % 12];
function cnFest(key) {
  const l = lunarOf(key);
  if (!l) return null;
  const d = parseYmd(key), t = lun.terms[d.getFullYear()] || {};
  const n1 = lunarOf(addDays(key, 1)), n2 = lunarOf(addDays(key, 2));
  if (key === t.qm) return { s: 'เช็งเม้ง', n: 'เทศกาลเช็งเม้ง 清明' };
  if (key === t.dz) return { s: 'ไหว้บัวลอย', n: 'ตังโจ่ย ไหว้ขนมบัวลอย 冬至' };
  if (n1 && n1.m === 1 && n1.d === 1 && !n1.leap) return { s: 'วันไหว้', n: 'วันไหว้ (ส่งท้ายปีเก่า) 除夕' };
  if (n2 && n2.m === 1 && n2.d === 1 && !n2.leap) return { s: 'วันจ่าย', n: 'วันจ่าย ก่อนตรุษจีน' };
  if (l.leap) return null;
  const md = l.m * 100 + l.d;
  if (md === 101) return { s: 'ตรุษจีน', n: 'ตรุษจีน วันเที่ยว 春节' };
  if (md === 115) return { s: 'หยวนเซียว', n: 'เทศกาลโคมไฟ หยวนเซียว 元宵' };
  if (md === 505) return { s: 'บ๊ะจ่าง', n: 'ไหว้บ๊ะจ่าง ตวนอู่ 端午' };
  if (md === 715) return { s: 'สารทจีน', n: 'สารทจีน 中元' };
  if (md === 815) return { s: 'ไหว้จันทร์', n: 'ไหว้พระจันทร์ 中秋' };
  if (l.m === 9 && l.d <= 9) return { s: `กินเจ ${l.d}`, n: `เทศกาลกินเจ วันที่ ${l.d}/9 九皇` };
  if (md === 1224) return { s: 'ส่งเจ้าเตา', n: 'ส่งเจ้าเตาไฟ 祭灶' };
  return null;
}
function yearLabel(y) {
  const g = yearGZ(y);
  return `<span class="cn">${gzText(g)}年</span> ปี${ZOD_TH[g % 12]} ${ZOD_EMO[g % 12]} ธาตุ${ELEM_TH[g % 10]}`;
}
function renderCnDay() {
  const box = $c('cal-cnday'), key = cal.sel, l = lunarOf(key);
  box.textContent = '';
  if (!l) return;
  const gz = dayGZ(key), clash = (gz % 12 + 6) % 12, f = cnFest(key);
  const big = el('div', 'big cn', cnDay(l.d));
  big.appendChild(el('small', 'cn', (l.leap ? '闰' : '') + CN_MON[l.m]));
  const info = el('div', 'info');
  info.appendChild(el('div', '', `จีน: ${l.leap ? 'เดือนอธิก ' : ''}เดือน ${l.m} วันที่ ${l.d}${l.d === 1 ? ' (ชิวอิก)' : l.d === 15 ? ' (จับโหงว)' : ''}`));
  const yr = el('div'); yr.innerHTML = yearLabel(lunarYear(key)); info.appendChild(yr);
  const dl = el('div');
  dl.appendChild(el('span', 'cn', `${gzText(gz)}日 `));
  dl.appendChild(el('span', 'chong', `ชงคนเกิดปี${ZOD_TH[clash]} ${ZOD_EMO[clash]}`));
  info.appendChild(dl);
  if (f) { const fd = el('div'); fd.appendChild(el('span', 'fest', f.n)); info.appendChild(fd); }
  box.appendChild(big); box.appendChild(info);
}

// ---------- Saturday shift (เสาร์เว้นเสาร์) ----------
function setShift(body) {
  const s = cal.shift;
  if ('start' in body) { s.start = body.start; s.overrides = {}; }
  if (body.date) { if (body.off === null) delete s.overrides[body.date]; else s.overrides[body.date] = body.off; }
  saveShift(); renderCal();
}
const satRuleOff = key => {
  if (!cal.shift.start) return false;
  const weeks = Math.round((parseYmd(key) - parseYmd(cal.shift.start)) / (7 * 864e5));
  return weeks >= 0 && weeks % 2 === 0;
};
function satOff(key) {
  if (parseYmd(key).getDay() !== 6) return false;
  const o = cal.shift.overrides[key];
  return o === true || o === false ? o : satRuleOff(key);
}
function armButton(btn, label, action) {    // first tap arms, second tap within 3 s runs
  btn.addEventListener('click', ev => {
    ev.stopPropagation();
    if (!btn.classList.contains('arm')) {
      btn.classList.add('arm'); btn.textContent = 'แน่ใจ? แตะอีกครั้ง';
      setTimeout(() => { btn.classList.remove('arm'); btn.textContent = label; }, 3000);
      return;
    }
    btn.classList.remove('arm'); btn.textContent = label;
    action();
  });
}
function renderShift() {
  const box = $c('cal-shift'), key = cal.sel;
  box.textContent = '';
  if (parseYmd(key).getDay() !== 6) return;
  if (!cal.shift.start) {
    box.appendChild(el('span', 'st muted', 'เวรเสาร์: ยังไม่ได้ตั้ง'));
    const b = el('button', '', 'เริ่มเสาร์เว้นเสาร์ (หยุดเสาร์นี้)');
    b.addEventListener('click', () => setShift({ start: key }));
    box.appendChild(b);
    return;
  }
  const off = satOff(key), swapped = key in cal.shift.overrides;
  box.appendChild(el('span', 'st' + (off ? ' green' : ''), `เสาร์นี้: ${off ? 'หยุด 🎉' : 'ทำงาน'}${swapped ? ' (แลกเวร)' : ''}`));
  const sw = el('button', '', swapped ? 'คืนค่าเดิม' : 'สลับเสาร์นี้');
  sw.addEventListener('click', () => setShift({ date: key, off: swapped ? null : !satRuleOff(key) }));
  box.appendChild(sw);
  const stop = el('button', '', 'ยกเลิกเสาร์เว้นเสาร์');
  armButton(stop, 'ยกเลิกเสาร์เว้นเสาร์', () => setShift({ start: null }));
  box.appendChild(stop);
}

// ---------- rendering ----------
function renderCal() {
  if (!cal.view) return;
  const today = ymd(new Date());
  const v = cal.view, y = v.getFullYear(), m = v.getMonth();
  $c('cal-month').textContent = `${TH_MONTHS[m]} ${y + 543}`;
  $c('cal-month').appendChild(el('span', 'yr', String(y)));
  const y1 = lunarYear(ymd(new Date(y, m, 1))), y2 = lunarYear(ymd(new Date(y, m + 1, 0)));
  $c('cal-cnyear').innerHTML = lun.days ? yearLabel(y1) + (y2 !== y1 ? ' → ' + yearLabel(y2) : '') : '';
  const grid = $c('cal-grid');
  grid.textContent = '';
  TH_WD.forEach((w, i) => {
    const wd = el('div', 'wd' + (i === 0 ? ' sun' : ''), w);
    wd.appendChild(el('span', 'cn', CN_WD[i]));
    grid.appendChild(wd);
  });
  const first = new Date(y, m, 1).getDay(), rows = Math.ceil((first + new Date(y, m + 1, 0).getDate()) / 7);
  grid.style.gridTemplateRows = `calc(var(--u) * 7) repeat(${rows}, minmax(0, 1fr))`;
  const evDays = new Set(), multiDays = new Set();
  cal.events.forEach(e => {
    for (let k = e.date, n = 0; k <= evEnd(e) && n < 367; n++, k = addDays(k, 1)) (e.end ? multiDays : evDays).add(k);
  });
  const rEnd = cal.end || cal.sel;
  const start = new Date(y, m, 1 - first);
  for (let i = 0; i < rows * 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = ymd(d), h = cal.hol[key];
    const c = el('div', 'day');
    c.appendChild(el('span', 'n', d.getDate()));
    const l = lunarOf(key), f = cnFest(key);
    if (f) c.appendChild(el('span', 'ln fest', f.s));
    else if (l && l.d === 1) c.appendChild(el('span', 'ln cn m1', (l.leap ? '闰' : '') + CN_MON[l.m]));
    else if (l) c.appendChild(el('span', 'ln cn', cnDay(l.d)));
    if (l && (l.d === 1 || l.d === 15)) c.appendChild(el('i', 'hd'));
    if (d.getMonth() !== m) c.classList.add('out');
    if (d.getDay() === 0) c.classList.add('sun');
    if ((h && h.s11) || satOff(key)) c.classList.add('s11off');
    else if (h && h.th) c.classList.add('hol');
    if (key === today) c.classList.add('today');
    if (key === cal.sel || (cal.end && key === cal.end)) c.classList.add('sel');
    else if (cal.end && key > cal.sel && key < rEnd) c.classList.add('inrange');
    if (multiDays.has(key)) c.appendChild(el('i', 'trip'));
    if (evDays.has(key)) c.appendChild(el('i', 'ev'));
    if (cal.inkDays.has(key)) c.appendChild(el('span', 'pen', '✎'));
    c.addEventListener('click', () => {
      if (cal.picking) {
        if (key < cal.sel) { cal.end = cal.sel; cal.sel = key; }
        else cal.end = key === cal.sel ? null : key;
        if (dayDiff(cal.sel, cal.end || cal.sel) > 366) cal.end = null;
        cal.picking = false;
      } else selectDay(key);
      if (d.getMonth() !== m) cal.view = new Date(d.getFullYear(), d.getMonth(), 1);
      renderCal();
    });
    grid.appendChild(c);
  }
  renderDay();
}
function selectDay(key) {
  if (key === cal.sel) return;
  cal.sel = key; cal.end = null;
  inkLoad(key);
}

function renderDay() {
  const d = parseYmd(cal.sel), h = cal.hol[cal.sel];
  $c('cal-title').textContent = `${TH_DAYS[d.getDay()]} ${d.getDate()} ${TH_MON_S[d.getMonth()]} ${d.getFullYear() + 543}`;
  renderCnDay();
  const hol = $c('cal-hol');
  hol.textContent = '';
  if (h) {
    const row = el('div', h.th ? 'red' : h.s11 ? 'green' : '');
    if (h.th) row.appendChild(el('span', 'tag red', 'วันหยุด'));
    if (h.s11) row.appendChild(el('span', 'tag green', 'หยุดบริษัท S11'));
    else if (h.s11 === false) row.appendChild(el('span', 'tag', 'S11 ทำงาน'));
    row.appendChild(document.createTextNode(h.name));
    hol.appendChild(row);
  }
  renderShift();
  const list = $c('cal-list');
  list.textContent = '';
  const items = cal.events.filter(e => onDay(e, cal.sel))
    .sort((a, b) => (b.end ? 1 : 0) - (a.end ? 1 : 0) || (a.time || '').localeCompare(b.time || ''));
  if (!items.length) list.appendChild(el('div', 'empty', 'ไม่มีนัด — พิมพ์ด้านล่างเพื่อเพิ่ม'));
  const nowKey = ymd(new Date()), nowHm = new Date().toTimeString().slice(0, 5);
  items.forEach(e => {
    const past = evEnd(e) < nowKey || (!e.end && e.date === nowKey && e.time && e.time < nowHm);
    const row = el('div', 'row' + (past ? ' past' : '') + (e.end ? ' multi' : ''));
    if (e.end) {
      const n = dayDiff(e.date, e.end) + 1, i = dayDiff(e.date, cal.sel) + 1;
      row.appendChild(el('span', 'tm', `วันที่ ${i}/${n}`));
      const tt = el('span', 'tt', e.title);
      tt.appendChild(el('span', 'rng', ` ${rangeText(e.date, e.end)}${e.time && i === 1 ? ' · ' + e.time : ''}`));
      row.appendChild(tt);
    } else {
      row.appendChild(el('span', 'tm', e.time || 'ทั้งวัน'));
      row.appendChild(el('span', 'tt', e.title));
    }
    const del = el('button', 'del', '✕');
    del.setAttribute('aria-label', 'ลบนัด');
    del.addEventListener('click', ev => {
      ev.stopPropagation();
      if (!del.classList.contains('arm')) {
        del.classList.add('arm'); del.textContent = 'ลบ?';
        setTimeout(() => { del.classList.remove('arm'); del.textContent = '✕'; }, 3000);
        return;
      }
      cal.events = cal.events.filter(x => x.id !== e.id); saveEvents(); renderCal();
    });
    row.appendChild(del);
    list.appendChild(row);
  });
  renderRange();
}

function renderRange() {
  const bar = $c('cal-range'), btn = $c('cal-multi');
  bar.textContent = '';
  btn.classList.toggle('on', cal.picking || !!cal.end);
  if (!cal.picking && !cal.end) { bar.hidden = true; return; }
  bar.hidden = false;
  if (cal.picking) bar.appendChild(el('span', 'hint', `เริ่ม ${shortDate(cal.sel)} → แตะวันสุดท้ายในปฏิทิน`));
  else bar.appendChild(el('span', '', `${rangeText(cal.sel, cal.end)} (${dayDiff(cal.sel, cal.end) + 1} วัน)`));
  const x = el('button', '', 'ยกเลิก');
  x.addEventListener('click', ev => { ev.stopPropagation(); cal.picking = false; cal.end = null; renderCal(); });
  bar.appendChild(x);
}
$c('cal-multi').addEventListener('click', () => {
  if (cal.picking || cal.end) { cal.picking = false; cal.end = null; }
  else cal.picking = true;
  renderCal();
});

$c('cal-form').addEventListener('submit', ev => {
  ev.preventDefault();
  const form = $c('cal-form'), text = $c('cal-text').value.trim(), time = $c('cal-time').value;
  if (!text) { form.classList.add('err'); $c('cal-text').focus(); return; }
  form.classList.remove('err');
  const e = { id: newId(), date: cal.sel, time, title: text.slice(0, 200) };
  if (cal.end) e.end = cal.end;
  cal.events.push(e); saveEvents();
  $c('cal-text').value = ''; $c('cal-time').value = '';
  cal.end = null; cal.picking = false;
  $c('cal-text').blur();
  renderCal();
});

const goMonth = n => { cal.view = new Date(cal.view.getFullYear(), cal.view.getMonth() + n, 1); renderCal(); };
$c('cal-prev').addEventListener('click', () => goMonth(-1));
$c('cal-next').addEventListener('click', () => goMonth(1));
$c('cal-today').addEventListener('click', () => {
  const n = new Date(); cal.picking = false; selectDay(ymd(n)); cal.end = null;
  cal.view = new Date(n.getFullYear(), n.getMonth(), 1); renderCal();
});
// swipe the month grid sideways to change month
let sx = null, sy = 0;
$c('cal-grid').addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; }, { passive: true });
$c('cal-grid').addEventListener('touchend', e => {
  if (sx == null) return;
  const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; sx = null;
  if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
  goMonth(dx < 0 ? 1 : -1);
}, { passive: true });

// ---------- handwriting pad ----------
// A stroke: { c: colour, w: width (fraction of pad width), hl: highlighter, p: [x, y, pressure, ...] }
// x and y are fractions of the pad WIDTH, so writing keeps its shape when the pad is resized or enlarged.
const SIZES = [{ n: 'เส้นเล็ก', w: .0022 }, { n: 'เส้นกลาง', w: .0036 }, { n: 'เส้นใหญ่', w: .0065 }];
const ink = { key: null, strokes: [], undo: [], redo: [], color: '#2b1a12', hl: false, size: 1, erase: false,
              penSeen: false, cur: null, s: 1, saveT: 0 };
const cv = $c('ink'), ctx = cv.getContext('2d');

function inkScale() {       // CSS px per unit; shrinks to fit when writing goes below the visible area
  const W = cv.clientWidth, H = cv.clientHeight;
  let maxY = 0;
  ink.strokes.forEach(st => { for (let i = 1; i < st.p.length; i += 3) if (st.p[i] > maxY) maxY = st.p[i]; });
  ink.s = maxY * W > H - 8 && maxY > 0 ? Math.max(W * 0.35, (H - 8) / maxY) : W;
}
function drawStroke(st, from) {
  const s = ink.s, p = st.p, n = p.length / 3;
  ctx.strokeStyle = st.c; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalAlpha = st.hl ? .35 : 1;
  ctx.globalCompositeOperation = st.hl ? 'multiply' : 'source-over';
  const width = pr => st.w * s * (st.hl ? 4 : (0.45 + 1.1 * pr));
  if (n === 1) {
    ctx.fillStyle = st.c; ctx.beginPath(); ctx.arc(p[0] * s, p[1] * s, width(p[2]) / 2, 0, 7); ctx.fill();
  }
  for (let i = Math.max(1, from || 1); i < n; i++) {
    const x0 = p[(i - 1) * 3] * s, y0 = p[(i - 1) * 3 + 1] * s, x1 = p[i * 3] * s, y1 = p[i * 3 + 1] * s;
    const mx0 = i > 1 ? (p[(i - 2) * 3] * s + x0) / 2 : x0, my0 = i > 1 ? (p[(i - 2) * 3 + 1] * s + y0) / 2 : y0;
    ctx.lineWidth = width((p[(i - 1) * 3 + 2] + p[i * 3 + 2]) / 2);
    ctx.beginPath(); ctx.moveTo(mx0, my0); ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
    if (i === n - 1) ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function inkRedraw() {
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  inkScale();
  ink.strokes.filter(st => st.hl).forEach(st => drawStroke(st));   // highlighter under the ink
  ink.strokes.filter(st => !st.hl).forEach(st => drawStroke(st));
  $c('ink-hint').hidden = ink.strokes.length > 0;
  $c('ink-undo').disabled = !ink.undo.length; $c('ink-redo').disabled = !ink.redo.length;
}
const inkRO = new ResizeObserver(() => inkRedraw());
inkRO.observe(cv);

async function inkLoad(key) {
  inkFlush();
  ink.key = key; ink.strokes = []; ink.undo = []; ink.redo = []; ink.cur = null;
  inkRedraw();
  const st = await store.get('ink:' + key);
  if (ink.key === key && Array.isArray(st)) { ink.strokes = st; inkRedraw(); }
}
function inkSaveSoon() { clearTimeout(ink.saveT); ink.saveT = setTimeout(inkFlush, 400); }
function inkFlush() {
  if (!ink.saveT || !ink.key) return;
  clearTimeout(ink.saveT); ink.saveT = 0;
  const key = ink.key, had = cal.inkDays.has(key);
  if (ink.strokes.length) { store.set('ink:' + key, ink.strokes); cal.inkDays.add(key); }
  else { store.del('ink:' + key); cal.inkDays.delete(key); }
  if (had !== cal.inkDays.has(key)) renderCal();
}
function inkChange(next) {      // every edit goes through here so undo works
  ink.undo.push(ink.strokes); if (ink.undo.length > 100) ink.undo.shift();
  ink.redo = []; ink.strokes = next; inkSaveSoon(); inkRedraw();
}
const ptOf = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / ink.s, (e.clientY - r.top) / ink.s,
  e.pointerType === 'pen' ? (e.pressure || .5) : .5]; };
function eraseAt(x, y) {
  const r = 0.012 * cv.clientWidth / ink.s;
  const keep = ink.strokes.filter(st => {
    for (let i = 0; i < st.p.length; i += 3) if (Math.hypot(st.p[i] - x, st.p[i + 1] - y) < r + st.w * 2) return false;
    return true;
  });
  if (keep.length !== ink.strokes.length) { ink.strokes = keep; ink.erased = true; inkRedraw(); }
}
cv.addEventListener('pointerdown', e => {
  if (e.pointerType === 'pen') ink.penSeen = true;
  else if (e.pointerType === 'touch' && ink.penSeen) return;        // palm rejection once the Pencil is in use
  if (ink.cur) return;
  e.preventDefault();
  cv.setPointerCapture(e.pointerId);
  const [x, y, pr] = ptOf(e);
  if (ink.erase || e.button === 5) {
    ink.cur = { erase: true, id: e.pointerId, before: ink.strokes }; ink.erased = false; eraseAt(x, y); return;
  }
  ink.cur = { id: e.pointerId, st: { c: ink.color, w: SIZES[ink.size].w, hl: ink.hl, p: [x, y, pr] } };
  $c('ink-hint').hidden = true;
  drawStroke(ink.cur.st);
});
cv.addEventListener('pointermove', e => {
  const c = ink.cur;
  if (!c || e.pointerId !== c.id) return;
  e.preventDefault();
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  if (c.erase) { (evs.length ? evs : [e]).forEach(ev => { const [x, y] = ptOf(ev); eraseAt(x, y); }); return; }
  const p = c.st.p, before = p.length / 3;
  (evs.length ? evs : [e]).forEach(ev => {
    const [x, y, pr] = ptOf(ev), lx = p[p.length - 3], ly = p[p.length - 2];
    if (Math.hypot(x - lx, y - ly) * ink.s < 0.8) return;
    p.push(+x.toFixed(5), +y.toFixed(5), +pr.toFixed(2));
  });
  if (p.length / 3 > before) drawStroke(c.st, Math.max(1, before - 1));
});
function endStroke(e) {
  const c = ink.cur;
  if (!c || e.pointerId !== c.id) return;
  ink.cur = null;
  if (c.erase) {
    if (ink.erased) { const now = ink.strokes; ink.strokes = c.before; inkChange(now); }
    return;
  }
  inkChange(ink.strokes.concat([c.st]));
}
cv.addEventListener('pointerup', endStroke);
cv.addEventListener('pointercancel', endStroke);
// iOS: stop the page from scrolling / magnifier while writing
cv.addEventListener('touchstart', e => e.preventDefault(), { passive: false });

document.querySelectorAll('#ink-bar .sw-c').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('#ink-bar .sw-c').forEach(x => x.classList.toggle('on', x === b));
  ink.color = b.dataset.c; ink.hl = b.classList.contains('hl'); ink.erase = false;
  $c('ink-erase').classList.remove('on');
}));
$c('ink-size').addEventListener('click', () => { ink.size = (ink.size + 1) % SIZES.length; $c('ink-size').textContent = SIZES[ink.size].n; });
$c('ink-erase').addEventListener('click', () => { ink.erase = !ink.erase; $c('ink-erase').classList.toggle('on', ink.erase); });
$c('ink-undo').addEventListener('click', () => {
  if (!ink.undo.length) return;
  ink.redo.push(ink.strokes); ink.strokes = ink.undo.pop(); inkSaveSoon(); inkRedraw();
});
$c('ink-redo').addEventListener('click', () => {
  if (!ink.redo.length) return;
  ink.undo.push(ink.strokes); ink.strokes = ink.redo.pop(); inkSaveSoon(); inkRedraw();
});
armButton($c('ink-clear'), 'ล้าง', () => { if (ink.strokes.length) inkChange([]); });
$c('ink-big').addEventListener('click', () => { document.body.classList.toggle('inkbig'); });
// Apple Pencil 2 double-tap is not exposed to web pages; the ยางลบ button toggles the eraser instead.

// ---------- backup ----------
const fmtDate = t => { const d = new Date(t); return `${d.getDate()} ${TH_MON_S[d.getMonth()]} ${d.getFullYear() + 543} ${d.toTimeString().slice(0, 5)}`; };
async function menuInfo() {
  const last = await store.get('lastBackup');
  let persisted = false;
  try { persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false; } catch (e) {}
  $c('menu-info').textContent = `นัด ${cal.events.length} รายการ · ลายมือ ${cal.inkDays.size} วัน · สำรองล่าสุด: ${last ? fmtDate(last) : 'ยังไม่เคย'}`
    + (persisted ? ' · พื้นที่ถาวร ✓' : '');
}
$c('menu-open').addEventListener('click', () => { inkFlush(); $c('menu-msg').textContent = ''; $c('menu').hidden = false; menuInfo(); });
$c('menu-close').addEventListener('click', () => { $c('menu').hidden = true; });
$c('menu').addEventListener('click', e => { if (e.target === $c('menu')) $c('menu').hidden = true; });

$c('bk-export').addEventListener('click', async () => {
  inkFlush();
  const inkAll = {};
  for (const k of cal.inkDays) { const s = await store.get('ink:' + k); if (s && s.length) inkAll[k] = s; }
  const data = { app: 'gold-cal', v: 1, at: new Date().toISOString(), events: cal.events, shift: cal.shift, ink: inkAll };
  const name = `ปฏิทินทอง-สำรอง-${ymd(new Date())}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  const done = () => { store.set('lastBackup', Date.now()); menuInfo(); $c('menu-msg').textContent = 'ส่งออกแล้ว — เลือก "บันทึกไปยังไฟล์" เพื่อเก็บใน iPad/iCloud'; };
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); done(); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  done();
});
$c('bk-import').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== 'gold-cal') throw new Error('not ours');
    // merge: keep everything already here, add what the file has
    const ids = new Set(cal.events.map(x => x.id));
    let added = 0;
    (d.events || []).forEach(x => { if (x && x.id && x.date && !ids.has(x.id)) { cal.events.push(x); added++; } });
    await saveEvents();
    if (d.shift && d.shift.start && !cal.shift.start) { cal.shift = d.shift; await saveShift(); }
    let inkN = 0;
    for (const [k, s] of Object.entries(d.ink || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !Array.isArray(s)) continue;
      const cur = (await store.get('ink:' + k)) || [];
      await store.set('ink:' + k, cur.concat(s.filter(st => !cur.some(c => JSON.stringify(c.p.slice(0, 6)) === JSON.stringify(st.p.slice(0, 6))))));
      cal.inkDays.add(k); inkN++;
    }
    $c('menu-msg').textContent = `นำเข้าแล้ว: นัดใหม่ ${added} รายการ · ลายมือ ${inkN} วัน`;
    const k = cal.sel; cal.sel = null; selectDay(k); renderCal(); menuInfo();
  } catch (err) { $c('menu-msg').textContent = 'ไฟล์นี้ไม่ใช่ไฟล์สำรองของปฏิทินทอง'; }
});

// save handwriting before the app goes to the background
document.addEventListener('visibilitychange', () => { if (document.hidden) inkFlush(); });
window.addEventListener('pagehide', inkFlush);

// midnight / coming back next day: move "today"
let lastDay = ymd(new Date());
setInterval(() => { const t = ymd(new Date()); if (t !== lastDay) { lastDay = t; renderCal(); } }, 60000);

// ---------- start ----------
(async () => {
  await loadLocal();
  const now = new Date();
  cal.view = new Date(now.getFullYear(), now.getMonth(), 1);
  selectDay(ymd(now));
  renderCal();
  loadHolidays(); loadLunar();
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
