// =========================================================================
// QUARRY BLAST — Günlük Meydan Okuma
//
// - Her gün deterministik bir görev + "günün kuralı" (modifier) seçilir.
// - İlerleme maç sırasında canlı gösterilir, maç sonunda değerlendirilir.
// - Tamamlayınca streak (gün serisi) artar ve skor tablosuna bonus puan eklenir.
//
// Not: Gün serisi gerektiği için bu dosya localStorage kullanır (skor tablosu
// hâlâ sessionStorage'dadır; browser kapanınca sıfırlanır).
// =========================================================================

const DAILY_STATE_KEY = "qb_daily_state_v1";
const DAILY_MAX_HISTORY = 21;

const DAILY_CHALLENGES = [
  {
    id: "pixels",
    title: "Pixel Avcısı",
    unit: "pixel",
    min: 15,
    max: 25,
    step: 5,
    bonus: 10,
    desc: (t) => `Tek maçta ${t} Pixel simgesi topla.`
  },
  {
    id: "score",
    title: "Yüksek Skor",
    unit: "puan",
    min: 25,
    max: 45,
    step: 5,
    bonus: 12,
    desc: (t) => `Tek maçta ${t} puan topla.`
  },
  {
    id: "slimes",
    title: "Yavaş Arı Kıyımı",
    unit: "yavaş arı",
    min: 5,
    max: 9,
    step: 1,
    bonus: 10,
    desc: (t) => `Tek maçta ${t} yavaş arı avla.`
  },
  {
    id: "moles",
    title: "Hızlı Av",
    unit: "hızlı arı",
    min: 2,
    max: 4,
    step: 1,
    bonus: 15,
    desc: (t) => `Tek maçta ${t} hızlı arı avla.`
  },
  {
    id: "crates",
    title: "Kasa Kırıcı",
    unit: "kasa",
    min: 10,
    max: 20,
    step: 5,
    bonus: 8,
    desc: (t) => `Tek maçta ${t} kasa kır.`
  },
  {
    id: "survive",
    title: "Demir İrade",
    unit: "sn",
    min: 35,
    max: 50,
    step: 5,
    bonus: 12,
    desc: (t) => `Tek maçta ${t} saniye hayatta kal.`
  },
  {
    id: "victory",
    title: "Tamamla",
    unit: "",
    min: 1,
    max: 1,
    step: 1,
    bonus: 15,
    desc: () => "60 saniyelik maçı sağ salim tamamla."
  }
];

const DAILY_MODIFIERS = [
  { id: "none", label: "Standart", desc: "Özel kural yok." },
  { id: "extraBomb", label: "💣 Ekstra Bomba", desc: "Maça 2 bombayla başla." },
  { id: "range", label: "🔥 Geniş Menzil", desc: "Maça +1 patlama menziliyle başla." },
  { id: "speed", label: "⚡ Hızlı Madenci", desc: "%15 daha hızlı başla." },
  { id: "swarm", label: "🐝 Kalabalık", desc: "Arenada +1 arı ile başla." },
  { id: "fragile", label: "💔 Cam Kalp", desc: "Sadece 1 canla oyna." }
];

let dailyCacheKey = null;
let dailyCacheChallenge = null;
let dailyLiveProgress = 0;
let dailyLastLiveTs = 0;

function dailyDateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dailyAddDays(key, delta) {
  const parts = key.split("-").map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() + delta);
  return dailyDateKey(d);
}

function dailyHash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function dailyRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dailyReadState() {
  try {
    const s = JSON.parse(localStorage.getItem(DAILY_STATE_KEY) || "{}");
    return s && typeof s === "object" ? s : {};
  } catch {
    return {};
  }
}

function dailyWriteState(s) {
  try {
    localStorage.setItem(DAILY_STATE_KEY, JSON.stringify(s));
  } catch {
    /* sessizce geç */
  }
}

function dailyCurrentStreak(s, todayKey) {
  const last = s.lastCompletedDate;
  if (!last) return 0;
  if (last === todayKey || last === dailyAddDays(todayKey, -1)) {
    return Number(s.streak) || 0;
  }
  return 0;
}

function getDailyChallenge(now = new Date()) {
  const key = dailyDateKey(now);
  if (dailyCacheKey === key && dailyCacheChallenge) return dailyCacheChallenge;

  const rng = dailyRng(dailyHash("qb-daily-" + key));
  const def = DAILY_CHALLENGES[Math.floor(rng() * DAILY_CHALLENGES.length)];

  let target;
  if (def.type === "victory" || def.id === "victory") {
    target = 1;
  } else {
    const span = def.max - def.min;
    target = def.min + Math.round((rng() * span) / def.step) * def.step;
    target = Math.min(def.max, Math.max(def.min, target));
  }

  const buffs = DAILY_MODIFIERS.filter((m) => m.id !== "fragile");
  let modifier = buffs[Math.floor(rng() * buffs.length)];
  if (rng() < 0.12) {
    modifier = DAILY_MODIFIERS.find((m) => m.id === "fragile") || modifier;
  }

  const challenge = {
    key,
    id: def.id,
    title: def.title,
    desc: def.desc(target),
    type: def.id,
    unit: def.unit,
    target,
    modifier,
    bonus: def.bonus
  };

  dailyCacheKey = key;
  dailyCacheChallenge = challenge;
  dailyLiveProgress = 0;
  return challenge;
}

function getDailyModifier() {
  return getDailyChallenge().modifier;
}

function dailyProgressFromState(challenge, gameState, victory) {
  const stats = (gameState && gameState.stats) || {};
  switch (challenge.type) {
    case "pixels":
      return Number(stats.pixelsCollected) || 0;
    case "score":
      return Number(gameState && gameState.score) || 0;
    case "slimes":
      return Number(stats.slimesKilled) || 0;
    case "moles":
      return Number(stats.molesKilled) || 0;
    case "crates":
      return Number(stats.cratesBroken) || 0;
    case "survive":
      return Number(gameState && gameState.elapsed) || 0;
    case "victory":
      return victory ? 1 : 0;
    default:
      return 0;
  }
}

function dailyFormatProgress(challenge, progress) {
  const p = Math.floor(Number(progress) || 0);
  if (challenge.type === "victory") {
    return p >= challenge.target ? "Tamamlandı" : "Maçı bitir";
  }
  const shown = Math.min(p, challenge.target);
  const unit = challenge.unit ? ` ${challenge.unit}` : "";
  return `${shown} / ${challenge.target}${unit}`;
}

function dailyMsToReset() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(0, next - now);
}

function dailyFormatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function dailySetText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function renderDailyCard() {
  const challenge = getDailyChallenge();
  const s = dailyReadState();
  const entry = (s.days && s.days[challenge.key]) || {};
  const completed = Boolean(entry.completed);
  const best = Number(entry.bestProgress) || 0;
  const streak = dailyCurrentStreak(s, challenge.key);
  const progress = completed
    ? challenge.target
    : Math.max(best, dailyLiveProgress);
  const pct = challenge.target > 0
    ? Math.min(100, (progress / challenge.target) * 100)
    : 0;

  const card = document.getElementById("dailyCard");
  if (card) card.classList.toggle("completed", completed);

  dailySetText("dailyTitle", challenge.title);
  dailySetText("dailyDesc", challenge.desc);
  dailySetText(
    "dailyMod",
    `${challenge.modifier.label} — ${challenge.modifier.desc}`
  );
  dailySetText(
    "dailyStreak",
    streak > 0 ? `🔥 ${streak} gün seri` : "🔥 Seri başlat"
  );
  dailySetText(
    "dailyReward",
    completed ? "✅ Tamamlandı" : `Ödül: +${challenge.bonus} bonus`
  );
  dailySetText(
    "dailyProgressText",
    completed ? dailyFormatProgress(challenge, challenge.target) : dailyFormatProgress(challenge, progress)
  );

  const fill = document.getElementById("dailyProgressFill");
  if (fill) {
    fill.style.width = pct + "%";
    fill.classList.toggle("done", completed);
  }

  const reset = document.getElementById("dailyReset");
  if (reset) {
    reset.textContent = `Yeni görev: ${dailyFormatDuration(dailyMsToReset())}`;
  }
}

function startDailyRun() {
  dailyLiveProgress = 0;
  dailyLastLiveTs = 0;
  // Gün değiştiyse yeni görev yüklenir.
  getDailyChallenge();
  renderDailyCard();
}

function updateDailyLive(gameState) {
  if (!gameState) return;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  if (now - dailyLastLiveTs < 250) return;
  dailyLastLiveTs = now;

  const challenge = getDailyChallenge();
  const progress = dailyProgressFromState(challenge, gameState, false);
  if (Math.floor(progress) !== Math.floor(dailyLiveProgress)) {
    dailyLiveProgress = Math.max(dailyLiveProgress, progress);
    renderDailyCard();
  }
}

function evaluateDailyAtEnd(gameState, victory) {
  const challenge = getDailyChallenge();
  const raw = dailyProgressFromState(challenge, gameState, victory);
  const progress = Math.floor(raw);
  const reached =
    challenge.type === "victory" ? Boolean(victory) : progress >= challenge.target;

  const s = dailyReadState();
  if (!s.days) s.days = {};
  const entry = s.days[challenge.key] || { completed: false, bestProgress: 0 };
  entry.bestProgress = Math.max(Number(entry.bestProgress) || 0, progress);

  let justCompleted = false;
  let bonusAwarded = 0;

  if (reached && !entry.completed) {
    entry.completed = true;
    justCompleted = true;

    const prev = s.lastCompletedDate;
    if (prev === challenge.key) {
      /* aynı gün, değişiklik yok */
    } else if (prev === dailyAddDays(challenge.key, -1)) {
      s.streak = (Number(s.streak) || 0) + 1;
    } else {
      s.streak = 1;
    }
    s.lastCompletedDate = challenge.key;
    s.bestStreak = Math.max(Number(s.bestStreak) || 0, Number(s.streak) || 0);

    const streakBonus = Math.min(Math.max((Number(s.streak) || 1) - 1, 0), 5) * 2;
    bonusAwarded = challenge.bonus + streakBonus;
  }

  s.days[challenge.key] = entry;

  // Eski günleri buda.
  const keys = Object.keys(s.days).sort();
  while (keys.length > DAILY_MAX_HISTORY) {
    delete s.days[keys.shift()];
  }

  dailyWriteState(s);
  dailyLiveProgress = progress;
  renderDailyCard();

  if (justCompleted && bonusAwarded > 0 && typeof awardDailyBonus === "function") {
    awardDailyBonus(bonusAwarded);
  }

  return {
    challenge,
    progress,
    reached,
    completed: Boolean(entry.completed),
    justCompleted,
    bonus: bonusAwarded,
    streak: dailyCurrentStreak(s, challenge.key),
    label: dailyFormatProgress(challenge, entry.completed ? challenge.target : progress)
  };
}

// Yüklenince kartı doldur; sayaç ve gün değişimini takip et.
function dailyInit() {
  renderDailyCard();
  setInterval(() => {
    const reset = document.getElementById("dailyReset");
    if (reset) {
      reset.textContent = `Yeni görev: ${dailyFormatDuration(dailyMsToReset())}`;
    }
    if (dailyDateKey() !== dailyCacheKey) {
      renderDailyCard();
    }
  }, 1000);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", dailyInit);
} else {
  dailyInit();
}
