'use strict';

/* ========= 設定 ========= */
const STORAGE_KEY = 'mainichi-pocket-v1';
const EMOJIS = ['💪', '🏃', '💧', '📚', '🧘', '🛏️', '🥗', '🦷', '💊', '✍️', '🎸', '🧹', '💻', '☀️', '🐶', '🚴', '🚶', '🎯', '💤', '🌙'];
const COLORS = [
  { c: '#22d3ee', soft: 'rgba(34, 211, 238, .14)' },  // シアン
  { c: '#3b82f6', soft: 'rgba(59, 130, 246, .16)' },  // ブルー
  { c: '#a3e635', soft: 'rgba(163, 230, 53, .13)' },  // ライム
  { c: '#fb923c', soft: 'rgba(251, 146, 60, .14)' },  // オレンジ
  { c: '#f43f5e', soft: 'rgba(244, 63, 94, .14)' },   // レッド
  { c: '#a78bfa', soft: 'rgba(167, 139, 250, .15)' }, // バイオレット
];
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

/* ========= 日付ユーティリティ（端末のローカル日付） ========= */
const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const todayKey = () => dateKey(new Date());

/* ========= データ ========= */
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data.habits)) return data;
    }
  } catch (e) { /* 壊れていたら初期化 */ }
  return { habits: [] };
}
let state = load();
const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function isDone(habit, key) { return habit.done.includes(key); }

function toggle(habit, key) {
  const i = habit.done.indexOf(key);
  if (i >= 0) habit.done.splice(i, 1);
  else habit.done.push(key);
  save();
  return i < 0;
}

/** 現在の連続日数：今日チェック済みなら今日から、未チェックなら昨日からさかのぼる */
function currentStreak(habit) {
  const set = new Set(habit.done);
  let d = new Date();
  if (!set.has(dateKey(d))) d = addDays(d, -1);
  let n = 0;
  while (set.has(dateKey(d))) { n++; d = addDays(d, -1); }
  return n;
}

/** 最高連続記録 */
function bestStreak(habit) {
  const days = [...new Set(habit.done)].sort();
  let best = 0, run = 0, prev = null;
  for (const k of days) {
    const [y, m, dd] = k.split('-').map(Number);
    const cur = new Date(y, m - 1, dd);
    run = prev && dateKey(addDays(prev, 1)) === k ? run + 1 : 1;
    best = Math.max(best, run);
    prev = cur;
  }
  return best;
}

/* ========= 描画 ========= */
const $ = (s) => document.querySelector(s);
const listEl = $('#habit-list');

function render() {
  const now = new Date();
  const tk = dateKey(now);
  $('#today-label').textContent =
    `${now.getMonth() + 1}月${now.getDate()}日（${WEEK[now.getDay()]}）`;

  listEl.innerHTML = '';
  $('#empty').hidden = state.habits.length > 0;

  for (const h of state.habits) {
    const color = COLORS[h.color] || COLORS[0];
    const done = isDone(h, tk);
    const streak = currentStreak(h);
    const best = bestStreak(h);

    const li = document.createElement('li');
    li.className = 'habit' + (done ? ' done' : '');
    li.style.setProperty('--c', color.c);
    li.style.setProperty('--c-soft', color.soft);

    const check = document.createElement('button');
    check.className = 'check';
    check.textContent = h.emoji;
    check.setAttribute('aria-pressed', String(done));
    check.setAttribute('aria-label', `${h.name}を${done ? '未チェックにする' : 'チェックする'}`);
    check.addEventListener('click', () => onCheck(h, tk, check));

    const info = document.createElement('div');
    info.className = 'info';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = h.name;

    const st = document.createElement('div');
    st.className = 'streak';
    st.innerHTML = streak > 0
      ? `🔥 <b>${streak}</b> 日連続`
      : '今日からスタート';
    if (best > 1) st.insertAdjacentHTML('beforeend', `<span class="best">👑 ${best}</span>`);
    if (h.linkMoney) st.insertAdjacentHTML('beforeend', '<span class="link-badge" title="家計簿と連動">💰</span>');

    // 直近7日（タップで過去日の付け忘れを修正できる）
    const week = document.createElement('div');
    week.className = 'week';
    for (let i = 6; i >= 0; i--) {
      const d = addDays(now, -i);
      const k = dateKey(d);
      const b = document.createElement('button');
      b.className = 'day' + (isDone(h, k) ? ' on' : '') + (i === 0 ? ' today' : '');
      b.innerHTML = `<i></i><span>${WEEK[d.getDay()]}</span>`;
      b.setAttribute('aria-label', `${d.getMonth() + 1}月${d.getDate()}日 ${isDone(h, k) ? '達成' : '未達成'}`);
      b.addEventListener('click', () => {
        const on = toggle(h, k);
        if (navigator.vibrate) navigator.vibrate(on ? 15 : 8);
        render();
      });
      week.appendChild(b);
    }

    info.append(name, st, week);

    const edit = document.createElement('button');
    edit.className = 'edit-btn';
    edit.textContent = '✎';
    edit.setAttribute('aria-label', `${h.name}を編集`);
    edit.addEventListener('click', () => openHabitDialog(h));

    li.append(check, info, edit);
    listEl.appendChild(li);
  }

  updateSummary(tk);
}

function updateSummary(tk) {
  const total = state.habits.length;
  const done = state.habits.filter((h) => isDone(h, tk)).length;
  $('#done-count').textContent = done;
  $('#total-count').textContent = total;
  const circ = 2 * Math.PI * 50;
  $('#ring-fg').style.strokeDashoffset = total ? circ * (1 - done / total) : circ;

  let msg;
  if (total === 0) msg = '最初の習慣を作ろう';
  else if (done === total) msg = 'コンプリート！今日も完璧 🔥';
  else if (done === 0) msg = '今日もやっていこう';
  else if (done / total >= 0.5) msg = `あと ${total - done} つ。いい流れ 💪`;
  else msg = `いいスタート。あと ${total - done} つ`;
  $('#cheer').textContent = msg;
}

/* ========= チェック ========= */
function onCheck(habit, key, btn) {
  const on = toggle(habit, key);
  if (navigator.vibrate) navigator.vibrate(on ? [15, 40, 15] : 8);
  if (on) {
    const r = btn.getBoundingClientRect();
    confetti(r.left + r.width / 2, r.top + r.height / 2);
  }
  render();
  if (on) {
    // 再描画後のボタンを弾ませる
    const idx = state.habits.indexOf(habit);
    const newBtn = listEl.children[idx]?.querySelector('.check');
    newBtn?.classList.add('bounce');
    const s = currentStreak(habit);
    if ([3, 7, 14, 21, 30, 50, 100, 365].includes(s)) toast(`🏆 ${habit.name} ${s}日連続達成！`);
    else if (state.habits.every((h) => isDone(h, key))) toast('🔥 今日はコンプリート！');
  }
}

function confetti(x, y) {
  const parts = ['⚡', '🔥', '⭐', '💥', '✨'];
  for (let i = 0; i < 10; i++) {
    const s = document.createElement('span');
    s.className = 'confetti';
    s.textContent = parts[i % parts.length];
    const a = (Math.PI * 2 * i) / 10 + Math.random() * 0.5;
    const dist = 50 + Math.random() * 40;
    s.style.left = `${x - 9}px`;
    s.style.top = `${y - 12}px`;
    s.style.setProperty('--dx', `${Math.cos(a) * dist}px`);
    s.style.setProperty('--dy', `${Math.sin(a) * dist}px`);
    s.style.setProperty('--r', `${Math.random() * 360 - 180}deg`);
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 950);
  }
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ========= 追加・編集ダイアログ ========= */
const dlg = $('#habit-dialog');
let editing = null;
let selEmoji = EMOJIS[0];
let selColor = 0;

function buildPickers() {
  const ep = $('#emoji-picker');
  ep.innerHTML = '';
  for (const e of EMOJIS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (e === selEmoji ? ' selected' : '');
    b.textContent = e;
    b.addEventListener('click', () => { selEmoji = e; buildPickers(); });
    ep.appendChild(b);
  }
  const cp = $('#color-picker');
  cp.innerHTML = '';
  COLORS.forEach((col, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip color' + (i === selColor ? ' selected' : '');
    b.style.background = col.c;
    b.setAttribute('aria-label', `カラー${i + 1}`);
    b.addEventListener('click', () => { selColor = i; buildPickers(); });
    cp.appendChild(b);
  });
}

function openHabitDialog(habit = null) {
  editing = habit;
  $('#dialog-title').textContent = habit ? '習慣を編集' : '新しい習慣';
  $('#habit-name').value = habit ? habit.name : '';
  selEmoji = habit ? habit.emoji : EMOJIS[state.habits.length % EMOJIS.length];
  selColor = habit ? habit.color : state.habits.length % COLORS.length;
  $('#delete-btn').hidden = !habit;
  $('#habit-link').checked = !!(habit && habit.linkMoney);
  buildPickers();
  dlg.showModal();
  if (!habit) setTimeout(() => $('#habit-name').focus(), 50);
}

$('#habit-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#habit-name').value.trim();
  if (!name) return;
  const linkMoney = $('#habit-link').checked;
  if (editing) {
    Object.assign(editing, { name, emoji: selEmoji, color: selColor, linkMoney });
  } else {
    state.habits.push({ id: uid(), name, emoji: selEmoji, color: selColor, linkMoney, done: [], createdAt: todayKey() });
    toast(`${selEmoji} 「${name}」を追加`);
  }
  save();
  dlg.close();
  render();
});

$('#cancel-btn').addEventListener('click', () => dlg.close());
$('#delete-btn').addEventListener('click', () => {
  if (!editing) return;
  if (!confirm(`「${editing.name}」を削除しますか？\n記録も消えてしまいます。`)) return;
  state.habits = state.habits.filter((h) => h !== editing);
  save();
  dlg.close();
  render();
  toast('削除しました');
});
$('#add-btn').addEventListener('click', () => {
  if (currentTab === 'money') openEntryDialog();
  else openHabitDialog();
});

/* ========= タブ切り替え ========= */
const TAB_KEY = 'mainichi-pocket-tab';
let currentTab = localStorage.getItem(TAB_KEY) === 'money' ? 'money' : 'habits';
function setTab(tab) {
  currentTab = tab;
  localStorage.setItem(TAB_KEY, tab);
  $('#view-habits').hidden = tab !== 'habits';
  $('#view-money').hidden = tab !== 'money';
  for (const b of document.querySelectorAll('.tab')) {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-current', on ? 'page' : 'false');
  }
  $('#add-btn').setAttribute('aria-label', tab === 'money' ? 'お金の記録を追加' : '習慣を追加');
  window.scrollTo(0, 0);
}
for (const b of document.querySelectorAll('.tab')) {
  b.addEventListener('click', () => setTab(b.dataset.tab));
}

// 背景タップでダイアログを閉じる
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}

/* ========= メニュー（バックアップ） ========= */
const menu = $('#menu-dialog');
$('#menu-btn').addEventListener('click', () => menu.showModal());
$('#close-menu-btn').addEventListener('click', () => menu.close());

$('#export-btn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ version: 2, habits: state.habits, money }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `habits-${todayKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('📦 書き出しました');
});

$('#import-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.habits)) throw new Error('bad');
    data.habits = data.habits
      .filter((h) => h && typeof h.name === 'string')
      .map((h) => ({
        id: h.id || uid(),
        name: String(h.name).slice(0, 24),
        emoji: typeof h.emoji === 'string' ? h.emoji : EMOJIS[0],
        color: Number.isInteger(h.color) ? h.color : 0,
        linkMoney: !!h.linkMoney,
        done: Array.isArray(h.done) ? h.done.filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)) : [],
        createdAt: h.createdAt || todayKey(),
      }));
    const newMoney = data.money ? sanitizeMoney(data.money) : null;
    const moneyMsg = newMoney ? `・家計簿 ${newMoney.entries.length} 件` : '';
    if (!confirm(`習慣 ${data.habits.length} 個${moneyMsg}を読み込みます。\nいまのデータは上書きされます。よろしいですか？`)) return;
    state = { habits: data.habits };
    save();
    if (newMoney) { money = newMoney; saveMoney(); renderMoney(); }
    menu.close();
    render();
    toast('📥 読み込みました');
  } catch {
    alert('ファイルを読み込めませんでした。');
  }
});

/* ========= 日付が変わったら再描画 ========= */
let lastKey = todayKey();
function checkDayChange() {
  const k = todayKey();
  if (k !== lastKey) { lastKey = k; render(); renderMoney(); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDayChange(); });
setInterval(checkDayChange, 60 * 1000);

/* ========= Service Worker（オフライン対応） ========= */
if ('serviceWorker' in navigator) {
  // 新しいバージョンが入ったら自動で再読み込み（初回インストール時は除く）
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      // アプリに戻ってきたときにも更新を確認
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => {});
  });
}

// 保存領域を消されにくくする（対応ブラウザのみ）
navigator.storage?.persist?.().catch(() => {});

setTab(currentTab);
render();
