// =========================================================================
// QUARRY BLAST — Skor Tablosu API (Vercel KV / Upstash Redis REST)
//
// Akış (hile koruması):
//   POST { action: "start" }   -> tek kullanımlık maç oturumu (matchId) verir
//   POST { action: "finish", ... } -> skoru doğrular ve kaydeder
//   GET                        -> en yüksek skorlar (top 10)
//
// Doğrulamalar:
//   - Maç oturumu geçerli, süresi dolmamış ve daha önce kullanılmamış olmalı
//   - Gerçek geçen süre, bildirilen oyun süresiyle uyumlu olmalı
//   - Skor = pixel + 3*slime + 5*mole olmalı (oyunun gerçek puan kuralı)
//   - Pixel ve kill sayıları süreye göre üst sınırı aşamaz
//   - IP başına dakikalık istek limiti
//
// Puanlama kümülatiftir: aynı oyuncunun maç puanları toplanır. Günlük meydan
// okuma bonusu günde bir kez (oyuncu + tarih anahtarıyla) eklenir.
// =========================================================================

const crypto = require("crypto");

const REDIS_URL =
  process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const REDIS_TOKEN =
  process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";

const RANK_KEY = "qb:leaderboard:rank";
const META_KEY = "qb:leaderboard:meta";
const PIXELS_KEY = "qb:leaderboard:pixels";
const MATCH_PREFIX = "qb:match:";
const MATCH_TTL = 600; // 10 dakika
const TOP_LIMIT = 10;
const MAX_KEPT = 500;
const MAX_NAME_LEN = 24;
const DAILY_BONUS_MAX = 30;
const DAILY_BONUS_TTL = 259200; // 3 gün

const MATCH_DURATION = 60.0;
const TIME_TOLERANCE = 5.0; // başlangıç/bitiş ağ gecikmesi payı
const ABSOLUTE_MAX_SCORE = 1000;
const ABSOLUTE_MAX_PIXELS = 60;
const ABSOLUTE_MAX_KILLS = 60;

function isConfigured() {
  return Boolean(REDIS_URL && REDIS_TOKEN);
}

async function redisPipeline(commands) {
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(commands)
  });

  if (!res.ok) {
    throw new Error(`Redis HTTP ${res.status}`);
  }

  const data = await res.json();
  if (!Array.isArray(data)) {
    throw new Error("Beklenmeyen Redis cevabı");
  }
  for (const item of data) {
    if (item && item.error) {
      throw new Error(item.error);
    }
  }
  return data.map((item) => (item ? item.result : null));
}

function sanitizeName(raw) {
  return String(raw == null ? "" : raw)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, MAX_NAME_LEN);
}

function toInt(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? n : NaN;
}

function readBody(req) {
  if (req.body && typeof req.body === "object") {
    return Promise.resolve(req.body);
  }
  if (typeof req.body === "string") {
    try {
      return Promise.resolve(JSON.parse(req.body));
    } catch {
      return Promise.resolve({});
    }
  }
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) req.destroy();
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(data || "{}"));
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

function getClientIp(req) {
  const fwd = req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"]);
  const raw = Array.isArray(fwd) ? fwd[0] : String(fwd || "").split(",")[0];
  const ip = (raw || (req.socket && req.socket.remoteAddress) || "unknown").trim();
  return crypto.createHash("sha256").update(ip).digest("hex").slice(0, 24);
}

// İstemci yerel tarihini gönderir; saat dilimi farkı için ±1 gün pay bırak.
function isAcceptableDailyDate(value) {
  const text = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parts = text.split("-").map(Number);
  const sent = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.abs(sent - today) <= 86400000;
}

function dailyBonusKey(dateKey, username) {
  const userHash = crypto
    .createHash("sha256")
    .update(String(username).toLowerCase())
    .digest("hex")
    .slice(0, 16);
  return `qb:daily:${dateKey}:${userHash}`;
}

async function checkRateLimit(ip, action) {
  const limit = action === "start" ? 30 : 20;
  const key = `qb:rl:${action}:${ip}`;
  const [count] = await redisPipeline([["INCR", key]]);
  const n = Number(count) || 0;
  if (n === 1) {
    await redisPipeline([["EXPIRE", key, "60"]]);
  }
  return n <= limit;
}

async function getTop(limit = TOP_LIMIT) {
  const [raw] = await redisPipeline([
    ["ZREVRANGE", RANK_KEY, "0", String(limit - 1), "WITHSCORES"]
  ]);

  const flat = Array.isArray(raw) ? raw : [];
  const usernames = [];
  const scores = [];
  for (let i = 0; i < flat.length; i += 2) {
    usernames.push(flat[i]);
    scores.push(Number(flat[i + 1]) || 0);
  }

  let metaList = [];
  let pixelList = [];
  if (usernames.length > 0) {
    const [metaRaw, pixelRaw] = await redisPipeline([
      ["HMGET", META_KEY, ...usernames],
      ["HMGET", PIXELS_KEY, ...usernames]
    ]);
    metaList = Array.isArray(metaRaw) ? metaRaw : [];
    pixelList = Array.isArray(pixelRaw) ? pixelRaw : [];
  }

  return usernames.map((username, i) => {
    let meta = {};
    try {
      meta = JSON.parse(metaList[i] || "{}");
    } catch {
      meta = {};
    }
    return {
      rank: i + 1,
      username,
      score: scores[i],
      pixels: Number(pixelList[i]) || 0,
      crates: Number(meta.crates) || 0,
      time: Number(meta.time) || 0,
      victory: Boolean(meta.victory),
      ts: Number(meta.ts) || 0
    };
  });
}

function maxPixelsFor(time) {
  const t = Math.max(0, time);
  // İlk token ~1.0s, sonra her 1.8s'de bir.
  return Math.min(ABSOLUTE_MAX_PIXELS, Math.floor((t - 1) / 1.8) + 1 + 5);
}

function maxKillsFor(time) {
  const t = Math.max(0, time);
  // Yedek spawn ~3.5s'de bir + başlangıç/faz spawnları için pay.
  return Math.min(ABSOLUTE_MAX_KILLS, Math.floor(t / 3.5) + 10);
}

async function handleStart(req, res, ip) {
  if (!(await checkRateLimit(ip, "start"))) {
    return res.status(429).json({ ok: false, error: "Çok fazla istek. Biraz bekle." });
  }

  const matchId = crypto.randomUUID();
  const startedAt = Date.now();

  await redisPipeline([
    [
      "SET",
      MATCH_PREFIX + matchId,
      JSON.stringify({ startedAt }),
      "EX",
      String(MATCH_TTL),
      "NX"
    ]
  ]);

  return res.status(200).json({ ok: true, matchId, startedAt, duration: MATCH_DURATION });
}

async function handleFinish(req, res, ip) {
  if (!(await checkRateLimit(ip, "finish"))) {
    return res.status(429).json({ ok: false, error: "Çok fazla skor gönderimi. Biraz bekle." });
  }

  const body = await readBody(req);

  const matchId = String(body.matchId || "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(matchId)) {
    return res.status(400).json({ ok: false, error: "Geçersiz maç oturumu." });
  }

  const username = sanitizeName(body.username);
  if (!username) {
    return res.status(400).json({ ok: false, error: "Geçerli bir oyuncu adı gerekli." });
  }

  // Tek kullanımlık: oku ve sil.
  const [matchRaw] = await redisPipeline([["GETDEL", MATCH_PREFIX + matchId]]);
  if (!matchRaw) {
    return res
      .status(400)
      .json({ ok: false, error: "Maç oturumu geçersiz, süresi dolmuş veya zaten kullanılmış." });
  }

  let match = null;
  try {
    match = JSON.parse(matchRaw);
  } catch {
    match = null;
  }
  if (!match || !Number.isFinite(Number(match.startedAt))) {
    return res.status(400).json({ ok: false, error: "Maç oturumu bozuk." });
  }

  const serverElapsed = (Date.now() - Number(match.startedAt)) / 1000;

  const score = toInt(body.score);
  const pixels = toInt(body.pixels);
  const slimes = toInt(body.slimes);
  const moles = toInt(body.moles);
  const time = Number(body.time);
  const victory = Boolean(body.victory);

  if (![score, pixels, slimes, moles].every(Number.isFinite) || !Number.isFinite(time)) {
    return res.status(400).json({ ok: false, error: "Geçersiz skor verisi." });
  }
  if (score < 0 || pixels < 0 || slimes < 0 || moles < 0 || time < 0) {
    return res.status(400).json({ ok: false, error: "Negatif değerler kabul edilmez." });
  }
  if (time > MATCH_DURATION + 1.0) {
    return res.status(400).json({ ok: false, error: "Oyun süresi sınırı aştı." });
  }
  // Bildirilen oyun süresi gerçek geçen süreyi aşamaz.
  if (time > serverElapsed + TIME_TOLERANCE) {
    return res.status(400).json({ ok: false, error: "Süre tutarsız (maç oturumuyla uyuşmuyor)." });
  }
  if (victory && (time < MATCH_DURATION - 1.0 || serverElapsed < MATCH_DURATION - TIME_TOLERANCE)) {
    return res.status(400).json({ ok: false, error: "Zafer için maç süresi tamamlanmalı." });
  }

  // Oyunun gerçek puan kuralı: her pixel +1, slime +3, mole +5.
  const expectedScore = pixels + slimes * 3 + moles * 5;
  if (score !== expectedScore) {
    return res.status(400).json({
      ok: false,
      error: "Skor istatistiklerle uyuşmuyor."
    });
  }
  if (score > ABSOLUTE_MAX_SCORE) {
    return res.status(400).json({ ok: false, error: "Skor fiziksel sınırı aşıyor." });
  }
  if (pixels > maxPixelsFor(time)) {
    return res.status(400).json({ ok: false, error: "Pixel sayısı süreye göre imkânsız." });
  }
  if (slimes + moles > maxKillsFor(time)) {
    return res.status(400).json({ ok: false, error: "Öldürme sayısı süreye göre imkânsız." });
  }

  // Günlük bonusu: günde bir kez, oyuncu + tarih anahtarıyla.
  let dailyBonus = 0;
  const requestedBonus = toInt(body.dailyBonus);
  const dailyDate = String(body.dailyDate || "");
  if (
    Number.isFinite(requestedBonus) &&
    requestedBonus > 0 &&
    isAcceptableDailyDate(dailyDate)
  ) {
    dailyBonus = Math.min(DAILY_BONUS_MAX, requestedBonus);
    const [claimed] = await redisPipeline([
      [
        "SET",
        dailyBonusKey(dailyDate, username),
        "1",
        "EX",
        String(DAILY_BONUS_TTL),
        "NX"
      ]
    ]);
    if (claimed !== "OK") dailyBonus = 0;
  }

  const meta = {
    pixels,
    crates: Math.max(0, Math.min(200, toInt(body.crates) || 0)),
    time,
    victory,
    ts: Date.now()
  };

  // Kümülatif puan: maç puanı + (varsa) günlük bonus.
  const totalAdded = score + dailyBonus;
  await redisPipeline([
    ["ZINCRBY", RANK_KEY, String(totalAdded), username],
    ["HINCRBY", PIXELS_KEY, username, String(pixels)],
    ["HSET", META_KEY, username, JSON.stringify(meta)],
    ["ZREMRANGEBYRANK", RANK_KEY, "0", String(-(MAX_KEPT + 1))]
  ]);

  const leaderboard = await getTop(TOP_LIMIT);
  return res.status(200).json({ ok: true, score, dailyBonus, username, leaderboard });
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (!isConfigured()) {
    return res.status(503).json({
      ok: false,
      error:
        "Skor tablosu veritabanı yapılandırılmamış. Vercel KV / Upstash Redis ortam değişkenlerini ekle."
    });
  }

  const ip = getClientIp(req);

  try {
    if (req.method === "GET") {
      const leaderboard = await getTop(TOP_LIMIT);
      return res.status(200).json({ ok: true, leaderboard });
    }

    if (req.method === "POST") {
      const body = await readBody(req);
      const action = String(body.action || "").toLowerCase();

      if (action === "start") {
        return await handleStart(req, res, ip);
      }
      if (action === "finish" || body.matchId) {
        return await handleFinish(req, res, ip);
      }

      return res.status(400).json({ ok: false, error: "Bilinmeyen işlem." });
    }

    res.setHeader("Allow", "GET, POST, OPTIONS");
    return res.status(405).json({ ok: false, error: "Method Not Allowed" });
  } catch (err) {
    return res.status(500).json({ ok: false, error: "Sunucu hatası: " + err.message });
  }
};
