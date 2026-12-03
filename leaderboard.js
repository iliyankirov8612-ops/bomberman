// =========================================================================
// QUARRY BLAST — Skor Tablosu (İstemci)
//
// TEST MODU: Veritabanı yok. Skorlar sessionStorage'da tutulur; tarayıcı
// sekmesi/penceresi kapanınca otomatik silinir.
//
// İleride sunucu tablosuna geçmek için LB_USE_SERVER = true yap ve
// api/leaderboard.js + Redis env değişkenlerini bağla.
// =========================================================================

const LB_USE_SERVER = true;

const LB_API = "/api/leaderboard";
const LB_STORAGE_KEY = "quarry_blast_leaderboard";
const LB_GUEST_KEY = "quarry_blast_guest_name";
const LB_MAX_LOCAL = 100;

let lbRefreshToken = 0;
let lbMatchId = null;
let lbMatchPromise = null;
let lbMemoryStore = null;

function lbStorageGet(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return lbMemoryStore ? lbMemoryStore[key] || null : null;
  }
}

function lbStorageSet(key, value) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    if (!lbMemoryStore) lbMemoryStore = {};
    lbMemoryStore[key] = value;
  }
}

function lbFetch(url, options, timeoutMs = 8000) {
  if (typeof AbortController === "undefined") {
    return fetch(url, options);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() =>
    clearTimeout(timer)
  );
}

function lbEscapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });
}

function getLeaderboardPlayerName() {
  const input = document.getElementById("pixelsUserInput");
  const raw = (input && input.value ? input.value : "").trim();
  if (raw) return raw.slice(0, 24);

  let guest = lbStorageGet(LB_GUEST_KEY);
  if (!guest) {
    guest = "Misafir-" + Math.floor(1000 + Math.random() * 9000);
    lbStorageSet(LB_GUEST_KEY, guest);
  }
  return guest;
}

function readLocalLeaderboard() {
  try {
    const list = JSON.parse(lbStorageGet(LB_STORAGE_KEY) || "[]");
    return Array.isArray(list)
      ? list.filter((x) => x && typeof x.username === "string" && x.username)
      : [];
  } catch {
    return [];
  }
}

function writeLocalLeaderboard(list) {
  try {
    lbStorageSet(LB_STORAGE_KEY, JSON.stringify(list.slice(0, LB_MAX_LOCAL)));
  } catch {
    /* sessizce geç */
  }
}

function mergeIntoLocal(entry) {
  const list = readLocalLeaderboard();
  const key = entry.username.toLowerCase();
  const existing = list.find((x) => String(x.username).toLowerCase() === key);

  if (existing) {
    // Aynı oyuncu tekrar oynadıysa puanları mevcut toplamına EKLE.
    existing.score = (Number(existing.score) || 0) + (Number(entry.score) || 0);
    existing.pixels = (Number(existing.pixels) || 0) + (Number(entry.pixels) || 0);
    existing.slimes = (Number(existing.slimes) || 0) + (Number(entry.slimes) || 0);
    existing.moles = (Number(existing.moles) || 0) + (Number(entry.moles) || 0);
    existing.crates = (Number(existing.crates) || 0) + (Number(entry.crates) || 0);
    existing.time = (Number(existing.time) || 0) + (Number(entry.time) || 0);
    existing.plays = (Number(existing.plays) || 0) + 1;
    existing.victories = (Number(existing.victories) || 0) + (entry.victory ? 1 : 0);
    existing.ts = entry.ts;
  } else {
    // Yeni oyuncu: adı tabloya hemen ekle.
    list.push({
      ...entry,
      plays: 1,
      victories: entry.victory ? 1 : 0
    });
  }

  list.sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
  writeLocalLeaderboard(list);
}

// Günlük meydan okuma bonusu: oyuncunun toplam skoruna puan ekler,
// maç sayısını (plays) artırmaz.
function mergeBonusIntoLocal(username, points) {
  const bonus = Math.max(0, Math.floor(Number(points) || 0));
  if (!bonus) return;
  const list = readLocalLeaderboard();
  const key = String(username).toLowerCase();
  const existing = list.find((x) => String(x.username).toLowerCase() === key);

  if (existing) {
    existing.score = (Number(existing.score) || 0) + bonus;
    existing.bonus = (Number(existing.bonus) || 0) + bonus;
    existing.ts = Date.now();
  } else {
    list.push({
      username: String(username).slice(0, 24),
      score: bonus,
      pixels: 0,
      slimes: 0,
      moles: 0,
      crates: 0,
      time: 0,
      victory: false,
      plays: 0,
      victories: 0,
      bonus,
      ts: Date.now()
    });
  }

  list.sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
  writeLocalLeaderboard(list);
}

function awardDailyBonus(points) {
  const bonus = Math.max(0, Math.floor(Number(points) || 0));
  if (!bonus) return;
  const username = getLeaderboardPlayerName();
  mergeBonusIntoLocal(username, bonus);
  renderLeaderboard(readLocalLeaderboard());
  lbSetStatus(`🔥 Günlük bonus +${bonus} puan işlendi`, "ok");
}

function lbSetStatus(text, kind = "") {
  document.querySelectorAll(".lb-status").forEach((el) => {
    el.textContent = text;
    el.className = "lb-status" + (kind ? " " + kind : "");
  });
}

function renderLeaderboard(list) {
  const containers = document.querySelectorAll(".lb-list");
  if (containers.length === 0) return;

  let html;
  if (!list || list.length === 0) {
    html = '<div class="lb-empty">Henüz skor yok. İlk rekoru sen kır!</div>';
  } else {
    html = list
      .map((entry, index) => {
        const rank = index + 1;
        const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`;
        const pixels = Number(entry.pixels) || 0;
        const detail = pixels > 0 ? `<small>${pixels} pixel</small>` : "";
        return (
          `<div class="lb-row${rank <= 3 ? " top" : ""}">` +
          `<span class="lb-rank">${medal}</span>` +
          `<span class="lb-name">${lbEscapeHtml(entry.username)}${detail}</span>` +
          `<span class="lb-score">${Number(entry.score) || 0}</span>` +
          `</div>`
        );
      })
      .join("");
  }

  containers.forEach((container) => {
    container.innerHTML = html;
    container.scrollTop = 0;
  });
}

async function fetchServerLeaderboard() {
  const res = await lbFetch(`${LB_API}?t=${Date.now()}`, {
    headers: { Accept: "application/json" },
    cache: "no-store"
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data && data.error) msg = data.error;
    } catch {
      /* yoksay */
    }
    throw new Error(msg);
  }
  const data = await res.json();
  if (!data || !data.ok || !Array.isArray(data.leaderboard)) {
    throw new Error((data && data.error) || "Skor tablosu okunamadı");
  }
  return data.leaderboard;
}

async function refreshLeaderboard() {
  const token = ++lbRefreshToken;

  if (!LB_USE_SERVER) {
    renderLeaderboard(readLocalLeaderboard());
    lbSetStatus("Bu oturumdaki skorlar — tarayıcı kapanınca silinir", "ok");
    return;
  }

  lbSetStatus("Yükleniyor...");

  try {
    const online = await fetchServerLeaderboard();
    if (token !== lbRefreshToken) return;
    renderLeaderboard(online);
    lbSetStatus("Canlı sıralama", "ok");
  } catch (err) {
    if (token !== lbRefreshToken) return;
    renderLeaderboard(readLocalLeaderboard());
    lbSetStatus("Çevrimdışı: yalnızca bu oturumdaki skorlar gösteriliyor", "warn");
  }
}

function openLeaderboard() {
  const overlay = document.getElementById("leaderboardOverlay");
  if (!overlay) return;
  overlay.classList.remove("hidden");
  refreshLeaderboard();
}

function closeLeaderboard() {
  const overlay = document.getElementById("leaderboardOverlay");
  if (overlay) overlay.classList.add("hidden");
}

function beginLeaderboardMatch() {
  lbMatchId = null;
  if (!LB_USE_SERVER) {
    lbMatchPromise = Promise.resolve(null);
    return lbMatchPromise;
  }
  lbMatchPromise = (async () => {
    try {
      const res = await lbFetch(LB_API, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ action: "start" })
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.ok && typeof data.matchId === "string") {
        lbMatchId = data.matchId;
        return data.matchId;
      }
    } catch {
      /* çevrimdışı: yerel moda düşeceğiz */
    }
    return null;
  })();
  return lbMatchPromise;
}

async function submitScoreToLeaderboard(result) {
  const entry = {
    username: getLeaderboardPlayerName(),
    score: Math.max(0, Math.floor(Number(result && result.score) || 0)),
    pixels: Math.max(0, Math.floor(Number(result && result.pixels) || 0)),
    slimes: Math.max(0, Math.floor(Number(result && result.slimes) || 0)),
    moles: Math.max(0, Math.floor(Number(result && result.moles) || 0)),
    crates: Math.max(0, Math.floor(Number(result && result.crates) || 0)),
    time: Math.max(0, Number(result && result.time) || 0),
    victory: Boolean(result && result.victory),
    dailyBonus: Math.max(
      0,
      Math.min(30, Math.floor(Number(result && result.dailyBonus) || 0))
    ),
    dailyDate: String((result && result.dailyDate) || ""),
    ts: Date.now()
  };

  mergeIntoLocal(entry);

  // TEST MODU: yalnızca oturum belleğine kaydet.
  if (!LB_USE_SERVER) {
    // Yan panel her zaman güncellensin (oyun biter bitmez görünsün).
    renderLeaderboard(readLocalLeaderboard());
    lbSetStatus("Bu oturumdaki skorlar — tarayıcı kapanınca silinir", "ok");
    return {
      ok: true,
      online: false,
      session: true,
      reason: "Bu oturumda saklandı (tarayıcı kapanınca silinir)",
      username: entry.username,
      score: entry.score
    };
  }

  let matchId = lbMatchId;
  if (!matchId && lbMatchPromise) {
    matchId = await lbMatchPromise;
  }

  let online = false;
  let reason = "";
  let serverDailyBonus = 0;
  try {
    if (!matchId) {
      throw new Error("Maç oturumu başlatılamadı (çevrimdışı)");
    }
    const res = await lbFetch(LB_API, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ action: "finish", matchId, ...entry })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) {
      throw new Error((data && data.error) || `HTTP ${res.status}`);
    }
    online = true;
    serverDailyBonus = Math.max(0, Math.floor(Number(data.dailyBonus) || 0));
  } catch (err) {
    online = false;
    reason = err && err.message ? err.message : "Bilinmeyen hata";
  }

  // Kayıt başarılı ya da başarısız, ekrandaki tabloyu hemen güncelle.
  refreshLeaderboard();

  return {
    ok: true,
    online,
    session: false,
    reason,
    username: entry.username,
    score: entry.score,
    dailyBonus: serverDailyBonus
  };
}

// Sayfa açıldığında yan paneli doldur.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", refreshLeaderboard);
} else {
  refreshLeaderboard();
}
