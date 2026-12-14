'use strict';
/* =========================================================
   家計簿（app.js の $, toast, dateKey, addDays, uid, state,
   save, render, isDone を共有して使います）
   ========================================================= */

const MONEY_KEY = 'mainichi-pocket-money-v1';

const CATS = {
  out: [
    { id: 'food', emoji: '🍙', name: '食費' },
    { id: 'cafe', emoji: '☕', name: 'カフェ' },
    { id: 'daily', emoji: '🧻', name: '日用品' },
    { id: 'transport', emoji: '🚃', name: '交通' },
    { id: 'fun', emoji: '🎮', name: '趣味' },
    { id: 'social', emoji: '🎁', name: '交際' },
    { id: 'beauty', emoji: '👗', name: '服・美容' },
    { id: 'home', emoji: '🏠', name: '住まい' },
    { id: 'medical', emoji: '💊', name: '医療' },
    { id: 'other', emoji: '✨', name: 'その他' },
  ],
  in: [
    { id: 'salary', emoji: '💴', name: '給料' },
    { id: 'allowance', emoji: '👛', name: 'おこづかい' },
    { id: 'side', emoji: '💡', name: '副収入' },
    { id: 'other_in', emoji: '✨', name: 'その他' },
  ],
};
const ALL_CATS = [...CATS.out, ...CATS.in];
const catOf = (id) => ALL_CATS.find((c) => c.id === id) || CATS.out[CATS.out.length - 1];

const yen = (n) => '¥' + Math.round(n).toLocaleString('ja-JP');
const compactYen = (n) => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万` : n.toLocaleString('ja-JP'));
const digits = (s) => parseInt(String(s).replace(/[^\d]/g, ''), 10) || 0;
const isDateKey = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);

/* ========= データ ========= */
function sanitizeMoney(m) {
  const entries = Array.isArray(m && m.entries) ? m.entries : [];
  return {
    budget: Math.max(0, digits(m && m.budget)),
    entries: entries
      .filter((e) => e && isDateKey(e.date) && digits(e.amount) > 0)
      .map((e) => ({
        id: e.id || uid(),
        type: e.type === 'in' ? 'in' : 'out',
        amount: digits(e.amount),
        cat: ALL_CATS.some((c) => c.id === e.cat) ? e.cat : (e.type === 'in' ? 'other_in' : 'other'),
        date: e.date,
        memo: typeof e.memo === 'string' ? e.memo.slice(0, 30) : '',
      })),
  };
}
function loadMoney() {
  try { return sanitizeMoney(JSON.parse(localStorage.getItem(MONEY_KEY) || '{}')); }
  catch { return sanitizeMoney({}); }
}
let money = loadMoney();
const saveMoney = () => localStorage.setItem(MONEY_KEY, JSON.stringify(money));

/* ========= 表示中の月・選択日 ========= */
let viewYear = new Date().getFullYear();
let viewMonth = new Date().getMonth(); // 0-11
let selectedDay = null; // 'YYYY-MM-DD' or null

const monthPrefix = () => `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;

function shiftMonth(n) {
  const d = new Date(viewYear, viewMonth + n, 1);
  viewYear = d.getFullYear();
  viewMonth = d.getMonth();
  selectedDay = null;
  renderMoney();
}
$('#prev-month').addEventListener('click', () => shiftMonth(-1));
$('#next-month').addEventListener('click', () => shiftMonth(1));

/* ========= 描画 ========= */
function renderMoney() {
  const prefix = monthPrefix();
  const monthEntries = money.entries.filter((e) => e.date.startsWith(prefix));
  const outs = monthEntries.filter((e) => e.type === 'out');
  const sumOut = outs.reduce((a, e) => a + e.amount, 0);
  const sumIn = monthEntries.filter((e) => e.type === 'in').reduce((a, e) => a + e.amount, 0);
  const diff = sumIn - sumOut;

  $('#month-label').textContent = `${viewYear}年 ${viewMonth + 1}月`;
  $('#sum-out').textContent = yen(sumOut);
  $('#sum-in').textContent = yen(sumIn);
  const diffEl = $('#sum-diff');
  diffEl.textContent = (diff > 0 ? '+' : diff < 0 ? '−' : '') + yen(Math.abs(diff));
  diffEl.className = diff > 0 ? 'plus' : diff < 0 ? 'minus' : '';

  renderBudget(sumOut);
  renderCatBars(outs, sumOut);
  renderCalendar(outs);
  renderEntryList(monthEntries);
}

function renderBudget(sumOut) {
  const card = $('#budget-card');
  const b = money.budget;
  const fill = $('#budget-fill');
  card.classList.remove('over', 'warn', 'unset');
  if (!b) {
    card.classList.add('unset');
    $('#budget-amount').textContent = 'タップして設定';
    fill.style.width = '0%';
    $('#budget-msg').textContent = '予算を決めると、のこりの金額がわかるよ';
    return;
  }
  $('#budget-amount').textContent = yen(b);
  const ratio = sumOut / b;
  fill.style.width = `${Math.min(ratio, 1) * 100}%`;
  const rest = b - sumOut;

  const now = new Date();
  const isThisMonth = now.getFullYear() === viewYear && now.getMonth() === viewMonth;
  const isPast = new Date(viewYear, viewMonth + 1, 1) <= now;
  let msg;
  if (rest < 0) {
    card.classList.add('over');
    msg = `⚠️ 予算オーバー ${yen(-rest)}`;
  } else {
    if (ratio >= 0.8) card.classList.add('warn');
    msg = `のこり <b>${yen(rest)}</b>`;
    if (isThisMonth) {
      const daysLeft = new Date(viewYear, viewMonth + 1, 0).getDate() - now.getDate() + 1;
      msg += `（1日あたり ${yen(Math.floor(rest / daysLeft))}）`;
    } else if (isPast) {
      msg = `🎉 予算内でした！ ${yen(rest)} のこったよ`;
    }
  }
  $('#budget-msg').innerHTML = msg;
}

/** カテゴリ別：大きい順の横棒（同じ色1色・数値つき） */
function renderCatBars(outs, sumOut) {
  const ul = $('#cat-bars');
  ul.innerHTML = '';
  const totals = new Map();
  for (const e of outs) totals.set(e.cat, (totals.get(e.cat) || 0) + e.amount);
  const rows = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  $('#cat-empty').hidden = rows.length > 0;
  $('#cat-note').textContent = rows.length ? 'しはらいの内訳' : '';
  const max = rows.length ? rows[0][1] : 1;
  for (const [id, amt] of rows) {
    const c = catOf(id);
    const pct = Math.round((amt / sumOut) * 100);
    const li = document.createElement('li');
    li.className = 'cat-row';
    li.innerHTML = `
      <span class="cat-ico">${c.emoji}</span>
      <div class="cat-body">
        <div class="cat-line"><span class="cat-name">${c.name}</span><span class="cat-amt">${yen(amt)} <small>${pct}%</small></span></div>
        <div class="cat-track"><div class="cat-fill" style="width:${(amt / max) * 100}%"></div></div>
      </div>`;
    ul.appendChild(li);
  }
}

/** カレンダー：その日のしはらい額を表示、多い日ほど濃いピンク */
function renderCalendar(outs) {
  const cal = $('#calendar');
  cal.innerHTML = '';
  const perDay = new Map();
  for (const e of outs) perDay.set(e.date, (perDay.get(e.date) || 0) + e.amount);
  const max = Math.max(1, ...perDay.values());
  const first = new Date(viewYear, viewMonth, 1);
  const days = new Date(viewYear, viewMonth + 1, 0).getDate();
  const tk = todayKey();

  for (let i = 0; i < first.getDay(); i++) cal.appendChild(document.createElement('span'));
  for (let d = 1; d <= days; d++) {
    const k = dateKey(new Date(viewYear, viewMonth, d));
    const amt = perDay.get(k) || 0;
    const hasIn = money.entries.some((e) => e.date === k && e.type === 'in');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cal-day' + (k === tk ? ' today' : '') + (k === selectedDay ? ' selected' : '') + (amt ? ' has' : '');
    if (amt) b.style.setProperty('--heat', (0.15 + 0.6 * (amt / max)).toFixed(2));
    b.innerHTML = `<span class="cal-num">${d}</span><span class="cal-amt">${amt ? compactYen(amt) : ''}</span>${hasIn ? '<i class="cal-in" title="しゅうにゅう"></i>' : ''}`;
    b.setAttribute('aria-label', `${viewMonth + 1}月${d}日 しはらい ${yen(amt)}`);
    b.addEventListener('click', () => {
      selectedDay = selectedDay === k ? null : k;
      renderMoney();
      if (selectedDay) $('#list-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    cal.appendChild(b);
  }
}

function renderEntryList(monthEntries) {
  const ul = $('#entry-list');
  ul.innerHTML = '';
  const list = (selectedDay ? monthEntries.filter((e) => e.date === selectedDay) : monthEntries)
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  if (selectedDay) {
    const [, m, d] = selectedDay.split('-').map(Number);
    $('#list-title').textContent = `${m}月${d}日のきろく`;
  } else {
    $('#list-title').textContent = 'きろく';
  }
  $('#clear-filter').hidden = !selectedDay;
  $('#money-empty').hidden = list.length > 0;
  $('#money-empty p').innerHTML = selectedDay
    ? 'この日の記録はないよ'
    : '下の <b>＋</b> から<br />お金の出入りを記録してね！';

  let lastDate = null;
  for (const e of list) {
    if (e.date !== lastDate) {
      lastDate = e.date;
      const [y, m, d] = e.date.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      const h = document.createElement('li');
      h.className = 'entry-date';
      h.textContent = `${m}月${d}日（${WEEK[dt.getDay()]}）`;
      ul.appendChild(h);
    }
    const c = catOf(e.cat);
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'entry ' + e.type;
    btn.innerHTML = `
      <span class="entry-ico">${c.emoji}</span>
      <span class="entry-text"><b></b><small></small></span>
      <span class="entry-amt">${e.type === 'in' ? '+' : '−'}${yen(e.amount)}</span>`;
    btn.querySelector('b').textContent = c.name;
    btn.querySelector('small').textContent = e.memo;
    btn.addEventListener('click', () => openEntryDialog(e));
    li.appendChild(btn);
    ul.appendChild(li);
  }
}

$('#clear-filter').addEventListener('click', () => { selectedDay = null; renderMoney(); });

/* ========= 記録ダイアログ ========= */
const entryDlg = $('#entry-dialog');
let editingEntry = null;
let entryType = 'out';
let entryCat = 'food';

function buildCatPicker() {
  for (const b of document.querySelectorAll('.seg-btn')) {
    b.classList.toggle('active', b.dataset.type === entryType);
    b.setAttribute('aria-checked', String(b.dataset.type === entryType));
  }
  entryDlg.classList.toggle('is-in', entryType === 'in');
  const box = $('#cat-picker');
  box.innerHTML = '';
  for (const c of CATS[entryType]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat-chip' + (c.id === entryCat ? ' selected' : '');
    b.innerHTML = `<span>${c.emoji}</span><small>${c.name}</small>`;
    b.addEventListener('click', () => { entryCat = c.id; buildCatPicker(); });
    box.appendChild(b);
  }
}

for (const b of document.querySelectorAll('.seg-btn')) {
  b.addEventListener('click', () => {
    if (entryType === b.dataset.type) return;
    entryType = b.dataset.type;
    entryCat = CATS[entryType][0].id;
    buildCatPicker();
  });
}

// 金額は入力中に 3 桁カンマ区切り
for (const id of ['#entry-amount', '#budget-input']) {
  $(id).addEventListener('input', (e) => {
    const n = digits(e.target.value);
    e.target.value = n ? n.toLocaleString('ja-JP') : '';
  });
}

function openEntryDialog(entry = null) {
  editingEntry = entry;
  entryType = entry ? entry.type : 'out';
  entryCat = entry ? entry.cat : CATS.out[0].id;
  $('#entry-title').textContent = entry ? 'きろくをへんしゅう' : 'きろくする';
  $('#entry-amount').value = entry ? entry.amount.toLocaleString('ja-JP') : '';
  // 新規は「選択中の日」→「表示中の月が今月なら今日」→「その月の1日」
  let defDate = todayKey();
  if (!todayKey().startsWith(monthPrefix())) defDate = monthPrefix() + '01';
  if (selectedDay) defDate = selectedDay;
  $('#entry-date').value = entry ? entry.date : defDate;
  $('#entry-memo').value = entry ? entry.memo : '';
  $('#entry-delete').hidden = !entry;
  buildCatPicker();
  entryDlg.showModal();
  if (!entry) setTimeout(() => $('#entry-amount').focus(), 50);
}

$('#entry-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const amount = digits($('#entry-amount').value);
  const date = $('#entry-date').value;
  if (!amount) { $('#entry-amount').focus(); toast('金額を入れてね'); return; }
  if (!isDateKey(date)) { toast('日にちを選んでね'); return; }
  const data = { type: entryType, amount, cat: entryCat, date, memo: $('#entry-memo').value.trim() };
  if (editingEntry) {
    Object.assign(editingEntry, data);
  } else {
    money.entries.push({ id: uid(), ...data });
    const c = catOf(entryCat);
    const linked = autoCheckLinkedHabits(date);
    toast(linked ? `${c.emoji} 記録したよ！習慣もチェック ✅` : `${c.emoji} ${yen(amount)} 記録したよ`);
  }
  saveMoney();
  entryDlg.close();
  // 記録した日の月へ移動
  const [y, m] = date.split('-').map(Number);
  if (y !== viewYear || m - 1 !== viewMonth) { viewYear = y; viewMonth = m - 1; selectedDay = null; }
  renderMoney();
});

$('#entry-cancel').addEventListener('click', () => entryDlg.close());
$('#entry-delete').addEventListener('click', () => {
  if (!editingEntry || !confirm('この記録を削除しますか？')) return;
  money.entries = money.entries.filter((e) => e !== editingEntry);
  saveMoney();
  entryDlg.close();
  renderMoney();
  toast('削除しました');
});

/** 家計簿と連動している習慣を、その日付でチェック（すでに済みなら何もしない） */
function autoCheckLinkedHabits(date) {
  let changed = false;
  for (const h of state.habits) {
    if (h.linkMoney && !isDone(h, date)) { h.done.push(date); changed = true; }
  }
  if (changed) { save(); render(); }
  return changed;
}

/* ========= 予算ダイアログ ========= */
const budgetDlg = $('#budget-dialog');
$('#budget-card').addEventListener('click', () => {
  $('#budget-input').value = money.budget ? money.budget.toLocaleString('ja-JP') : '';
  budgetDlg.showModal();
  setTimeout(() => $('#budget-input').focus(), 50);
});
$('#budget-cancel').addEventListener('click', () => budgetDlg.close());
$('#budget-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  money.budget = digits($('#budget-input').value);
  saveMoney();
  budgetDlg.close();
  renderMoney();
  toast(money.budget ? `🐷 予算を ${yen(money.budget)} にしたよ` : '予算をなしにしたよ');
});

renderMoney();
