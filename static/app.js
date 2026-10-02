const REFRESH_MS = 60_000;
const WATCH_KEY = "crypto-dash-watchlist";

const state = {
  vs: "jpy",
  days: "7",
  tab: "all",
  selectedId: "bitcoin",
  selectedCoin: null,
  markets: [],
  watchlist: loadWatchlist(),
};

let priceChart = null;

// ---------- utils ----------
const $ = (sel) => document.querySelector(sel);

function loadWatchlist() {
  try {
    return JSON.parse(localStorage.getItem(WATCH_KEY)) || ["bitcoin", "ethereum"];
  } catch {
    return ["bitcoin", "ethereum"];
  }
}

function saveWatchlist() {
  try { localStorage.setItem(WATCH_KEY, JSON.stringify(state.watchlist)); } catch { /* ignore */ }
}

async function api(path) {
  const res = await fetch(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

function showError(msg) {
  const el = $("#error");
  el.textContent = msg || "";
  el.hidden = !msg;
}

function fmtPrice(v) {
  if (v == null) return "-";
  const digits = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 2 : 6;
  return new Intl.NumberFormat("ja-JP", {
    style: "currency",
    currency: state.vs.toUpperCase(),
    minimumFractionDigits: state.vs === "usd" && digits === 0 ? 2 : digits,
    maximumFractionDigits: state.vs === "usd" && digits === 0 ? 2 : digits,
  }).format(v);
}

function fmtCompact(v) {
  if (v == null) return "-";
  return new Intl.NumberFormat("ja-JP", {
    style: "currency",
    currency: state.vs.toUpperCase(),
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(v);
}

function fmtPct(v) {
  if (v == null) return "-";
  return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}

function pctClass(v) {
  return v == null ? "" : v >= 0 ? "up" : "down";
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

// ---------- global stats ----------
async function loadGlobal() {
  const g = await api(`/api/global?vs=${state.vs}`);
  $("#g-mcap").textContent = fmtCompact(g.total_market_cap);
  const chg = $("#g-mcap-chg");
  chg.textContent = g.market_cap_change_24h == null ? "" : `24h ${fmtPct(g.market_cap_change_24h)}`;
  chg.className = `sub ${pctClass(g.market_cap_change_24h)}`;
  $("#g-vol").textContent = fmtCompact(g.total_volume);
  $("#g-btc").textContent = g.btc_dominance == null ? "-" : `${g.btc_dominance.toFixed(1)}%`;
  $("#g-eth").textContent = g.eth_dominance == null ? "-" : `${g.eth_dominance.toFixed(1)}%`;
}

// ---------- market table ----------
async function loadMarkets() {
  state.markets = await api(`/api/markets?vs=${state.vs}&limit=100`);
  // ランキング外の銘柄がウォッチリストにある場合は個別に取得
  const missing = state.watchlist.filter((id) => !state.markets.some((c) => c.id === id));
  if (missing.length) {
    const extra = await api(`/api/markets?vs=${state.vs}&ids=${encodeURIComponent(missing.join(","))}`);
    state.markets.push(...extra.map((c) => ({ ...c, extra: true })));
  }
  $("#updated").textContent = `最終更新 ${new Date().toLocaleTimeString("ja-JP")}`;
  renderTable();
}

function sparklineSvg(points, up) {
  if (!points || points.length < 2) return "";
  const w = 100, h = 30;
  const min = Math.min(...points), max = Math.max(...points);
  const span = max - min || 1;
  const step = w / (points.length - 1);
  const d = points.map((p, i) => `${(i * step).toFixed(1)},${(h - ((p - min) / span) * h).toFixed(1)}`).join(" ");
  const color = up ? "var(--up)" : "var(--down)";
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <polyline fill="none" stroke="${color}" stroke-width="1.5" points="${d}"/></svg>`;
}

function renderTable() {
  const rows = state.tab === "watch"
    ? state.watchlist.map((id) => state.markets.find((c) => c.id === id)).filter(Boolean)
    : state.markets.filter((c) => !c.extra);

  $("#empty-watch").hidden = !(state.tab === "watch" && rows.length === 0);

  $("#market-body").innerHTML = rows.map((c) => {
    const starred = state.watchlist.includes(c.id);
    return `<tr data-id="${escapeHtml(c.id)}" class="${c.id === state.selectedId ? "selected" : ""}">
      <td class="star-cell"><button data-star="${escapeHtml(c.id)}" title="ウォッチリスト">${starred ? "★" : "☆"}</button></td>
      <td class="muted">${c.rank ?? "-"}</td>
      <td class="left"><div class="coin"><img src="${escapeHtml(c.image || "")}" alt="" loading="lazy">
        <span>${escapeHtml(c.name)}</span><span class="sym">${escapeHtml(c.symbol)}</span></div></td>
      <td>${fmtPrice(c.price)}</td>
      <td class="${pctClass(c.change_1h)}">${fmtPct(c.change_1h)}</td>
      <td class="${pctClass(c.change_24h)}">${fmtPct(c.change_24h)}</td>
      <td class="${pctClass(c.change_7d)}">${fmtPct(c.change_7d)}</td>
      <td class="hide-sm">${fmtCompact(c.market_cap)}</td>
      <td class="hide-sm">${sparklineSvg(c.sparkline, (c.change_7d ?? 0) >= 0)}</td>
    </tr>`;
  }).join("");
}

function toggleWatch(id) {
  const i = state.watchlist.indexOf(id);
  if (i >= 0) state.watchlist.splice(i, 1);
  else state.watchlist.push(id);
  saveWatchlist();
  renderTable();
  renderDetailStar();
}

// ---------- detail + chart ----------
async function selectCoin(id) {
  state.selectedId = id;
  renderTable();
  let coin = state.markets.find((c) => c.id === id);
  if (!coin) {
    [coin] = await api(`/api/markets?vs=${state.vs}&ids=${encodeURIComponent(id)}`);
  }
  if (!coin) throw new Error("銘柄が見つかりませんでした");
  state.selectedCoin = coin;
  renderDetail();
  await loadChart();
}

function renderDetail() {
  const c = state.selectedCoin;
  if (!c) return;
  $("#d-img").src = c.image || "";
  $("#d-name").textContent = c.name;
  $("#d-symbol").textContent = c.symbol;
  $("#d-price").textContent = fmtPrice(c.price);
  const chg = $("#d-change");
  chg.textContent = `${fmtPct(c.change_24h)} (24h)`;
  chg.className = `chg ${pctClass(c.change_24h)}`;
  $("#d-high").textContent = fmtPrice(c.high_24h);
  $("#d-low").textContent = fmtPrice(c.low_24h);
  $("#d-mcap").textContent = fmtCompact(c.market_cap);
  $("#d-vol").textContent = fmtCompact(c.volume);
  renderDetailStar();
}

function renderDetailStar() {
  $("#d-star").textContent = state.watchlist.includes(state.selectedId) ? "★" : "☆";
}

async function loadChart() {
  const id = state.selectedId;
  const data = await api(`/api/coin/${encodeURIComponent(id)}/chart?vs=${state.vs}&days=${state.days}`);
  if (id !== state.selectedId) return; // 取得中に別銘柄が選ばれた

  const points = data.prices.map(([t, p]) => ({ x: t, y: p }));
  const first = points[0]?.y ?? 0;
  const last = points[points.length - 1]?.y ?? 0;
  const css = getComputedStyle(document.documentElement);
  const color = css.getPropertyValue(last >= first ? "--up" : "--down").trim();
  const muted = css.getPropertyValue("--muted").trim();
  const border = css.getPropertyValue("--border").trim();

  const ctx = $("#price-chart").getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, 0, ctx.canvas.clientHeight || 340);
  gradient.addColorStop(0, color + "55");
  gradient.addColorStop(1, color + "00");

  const unit = { "1": "hour", "7": "day", "30": "day", "90": "week", "365": "month" }[state.days];

  if (priceChart) priceChart.destroy();
  priceChart = new Chart(ctx, {
    type: "line",
    data: {
      datasets: [{
        data: points,
        borderColor: color,
        backgroundColor: gradient,
        borderWidth: 2,
        fill: true,
        pointRadius: 0,
        pointHoverRadius: 4,
        tension: 0.2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => new Date(items[0].parsed.x).toLocaleString("ja-JP"),
            label: (item) => fmtPrice(item.parsed.y),
          },
        },
      },
      scales: {
        x: {
          type: "time",
          time: { unit },
          ticks: { color: muted, maxTicksLimit: 8 },
          grid: { display: false },
        },
        y: {
          position: "right",
          ticks: { color: muted, callback: (v) => fmtCompact(v) },
          grid: { color: border },
        },
      },
    },
  });
}

// ---------- search ----------
let searchTimer = null;

function setupSearch() {
  const input = $("#search-input");
  const list = $("#search-results");

  input.addEventListener("input", () => {
    clearTimeout(searchTimer);
    const q = input.value.trim();
    if (!q) { list.hidden = true; return; }
    searchTimer = setTimeout(async () => {
      try {
        const results = await api(`/api/search?q=${encodeURIComponent(q)}`);
        list.innerHTML = results.length
          ? results.map((c) => `<li data-id="${escapeHtml(c.id)}">
              <img src="${escapeHtml(c.thumb || "")}" alt="" width="18" height="18">
              <span>${escapeHtml(c.name)}</span><span class="muted">${escapeHtml(c.symbol)}</span>
              <span class="muted" style="margin-left:auto">${c.rank ? "#" + c.rank : ""}</span></li>`).join("")
          : `<li class="muted">見つかりませんでした</li>`;
        list.hidden = false;
      } catch (e) {
        showError(e.message);
      }
    }, 300);
  });

  list.addEventListener("click", (e) => {
    const li = e.target.closest("li[data-id]");
    if (!li) return;
    list.hidden = true;
    input.value = "";
    run(() => selectCoin(li.dataset.id));
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search")) list.hidden = true;
  });
}

// ---------- wiring ----------
async function run(fn) {
  try {
    await fn();
    showError("");
  } catch (e) {
    showError(e.message);
  }
}

async function refreshAll() {
  await run(async () => {
    await Promise.all([loadGlobal(), loadMarkets()]);
    const updated = state.markets.find((c) => c.id === state.selectedId);
    if (updated) {
      state.selectedCoin = updated;
      renderDetail();
    }
  });
}

function setActive(groupSel, attr, value) {
  document.querySelectorAll(`${groupSel} button`).forEach((b) => {
    b.classList.toggle("active", b.dataset[attr] === value);
  });
}

function setup() {
  document.querySelectorAll(".currency button").forEach((b) => b.addEventListener("click", async () => {
    state.vs = b.dataset.vs;
    setActive(".currency", "vs", state.vs);
    await refreshAll();
    await run(() => selectCoin(state.selectedId));
  }));

  document.querySelectorAll(".ranges button").forEach((b) => b.addEventListener("click", () => {
    state.days = b.dataset.days;
    setActive(".ranges", "days", state.days);
    run(loadChart);
  }));

  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => {
    state.tab = b.dataset.tab;
    setActive(".tabs", "tab", state.tab);
    renderTable();
  }));

  $("#market-body").addEventListener("click", (e) => {
    const star = e.target.closest("button[data-star]");
    if (star) { toggleWatch(star.dataset.star); return; }
    const row = e.target.closest("tr[data-id]");
    if (row) {
      run(() => selectCoin(row.dataset.id));
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  $("#d-star").addEventListener("click", () => toggleWatch(state.selectedId));

  setupSearch();
}

(async function init() {
  setup();
  await refreshAll();
  await run(() => selectCoin(state.selectedId));
  setInterval(async () => {
    await refreshAll();
    run(loadChart);
  }, REFRESH_MS);
})();
