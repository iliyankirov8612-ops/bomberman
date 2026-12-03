// =========================================================================
// QUARRY BLAST — 60s Survival Arena (Dengelenmiş Zorluk)
// =========================================================================

const GRID_SIZE = 13;
const TILE_PX = 40;
const MATCH_DURATION = 60.0;
const BUFF_DURATION = 7.5;
const MAX_SCORE_TOKENS = 5;
const TOKEN_SPAWN_INTERVAL = 1.8;

const PIXELS_USER_STORAGE = "quarry_blast_pixels_user";

const TileType = Object.freeze({
  EMPTY: 0,
  SOLID_WALL: 1,
  BREAKABLE_CRATE: 2,
  BOMB: 3,
  FLAME: 4
});

const PowerType = Object.freeze({
  EXTRA_BOMB: "EXTRA_BOMB",
  BLAST_RANGE: "BLAST_RANGE",
  SPEED_UP: "SPEED_UP"
});

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
ctx.imageSmoothingEnabled = false;

const previewCanvas = document.getElementById("avatarPreview");
const previewCtx = previewCanvas ? previewCanvas.getContext("2d") : null;
if (previewCtx) previewCtx.imageSmoothingEnabled = false;

const hudHearts = document.getElementById("hudHearts");
const hudTimer = document.getElementById("hudTimer");
const hudScore = document.getElementById("hudScore");
const hudPhase = document.getElementById("hudPhase");
const statBombs = document.getElementById("statBombs");
const statRange = document.getElementById("statRange");
const statSpeed = document.getElementById("statSpeed");
const timerBomb = document.getElementById("timerBomb");
const timerRange = document.getElementById("timerRange");
const timerSpeed = document.getElementById("timerSpeed");
const wrapBomb = document.getElementById("wrapBomb");
const wrapRange = document.getElementById("wrapRange");
const wrapSpeed = document.getElementById("wrapSpeed");
const startOverlay = document.getElementById("startOverlay");
const endOverlay = document.getElementById("endOverlay");
const bestScoreEl = document.getElementById("bestScore");
const pixelsUserInput = document.getElementById("pixelsUserInput");
const avatarStatusEl = document.getElementById("avatarStatus");

let localBest = Number(localStorage.getItem("quarry_blast_best") || 0);
bestScoreEl.textContent = localBest;

// =========================================================================
// PIXELS AVATAR YÜKLEYİCİ
// =========================================================================
let loadedCustomAvatar = null;

function setAvatarStatus(text, kind = "") {
  if (!avatarStatusEl) return;
  avatarStatusEl.textContent = text;
  avatarStatusEl.className = "avatar-status" + (kind ? " " + kind : "");
}

function loadImageCORS(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function loadPixelsAvatar(silent = false) {
  const username = (pixelsUserInput ? pixelsUserInput.value : "").trim();
  if (!username) {
    loadedCustomAvatar = null;
    state.customAvatar = null;
    localStorage.removeItem(PIXELS_USER_STORAGE);
    setAvatarStatus("Varsayılan Madenci aktif");
    return;
  }

  localStorage.setItem(PIXELS_USER_STORAGE, username);
  setAvatarStatus("Karakter getiriliyor...");

  try {
    const res = await fetch(`/api/avatar?username=${encodeURIComponent(username)}`);
    if (!res.ok) {
      let msg = "Karakter bulunamadı";
      try {
        const errData = await res.json();
        if (errData && errData.error) msg = errData.error;
      } catch {
        if (res.status === 404) {
          msg = "Sunucu API sadece Vercel / vercel dev üzerinde çalışır";
        }
      }
      if (!silent) setAvatarStatus(msg, "err");
      return;
    }

    const data = await res.json();
    if (!data || !data.ok || !Array.isArray(data.layers) || data.layers.length === 0) {
      if (!silent) setAvatarStatus("Avatar katmanları bulunamadı", "err");
      return;
    }

    const imgs = (await Promise.all(data.layers.map(loadImageCORS))).filter(Boolean);
    if (imgs.length === 0) {
      if (!silent) setAvatarStatus("Görseller yüklenemedi", "err");
      return;
    }

    const baseImg = imgs[0];
    const sheet = document.createElement("canvas");
    sheet.width = baseImg.naturalWidth;
    sheet.height = baseImg.naturalHeight;
    const sctx = sheet.getContext("2d");
    sctx.imageSmoothingEnabled = false;
    for (const img of imgs) {
      sctx.drawImage(img, 0, 0);
    }

    loadedCustomAvatar = {
      ready: true,
      username: data.username,
      name: data.avatarName,
      fw: data.frameWidth || 47,
      fh: data.frameHeight || 64,
      animations: data.animations,
      sheet
    };
    state.customAvatar = loadedCustomAvatar;
    setAvatarStatus(`✅ ${data.username} (${data.avatarName}) hazır!`, "ok");
  } catch {
    if (!silent) {
      setAvatarStatus("Bağlantı kurulamadı (Varsayılan Madenci kullanılacak)", "err");
    }
  }
}

if (pixelsUserInput) {
  pixelsUserInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      loadPixelsAvatar(false);
    }
  });
  const savedPixelsUser = localStorage.getItem(PIXELS_USER_STORAGE);
  if (savedPixelsUser) {
    pixelsUserInput.value = savedPixelsUser;
    loadPixelsAvatar(true);
  }
}

// =========================================================================
// RETRO 8-BIT WEB AUDIO SYNTHESIZER
// =========================================================================
const AudioSys = {
  ctx: null,
  muted: false,
  ensure() {
    if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume();
    }
  },
  tone(freq, dur, type = "square", vol = 0.08, slide = null) {
    if (this.muted) return;
    this.ensure();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur);
  },
  placeBomb() { this.tone(180, 0.09, "triangle", 0.1, 110); },
  explode() {
    this.tone(110, 0.25, "sawtooth", 0.14, 32);
    this.tone(75, 0.28, "square", 0.09, 28);
  },
  crateBreak() { this.tone(260, 0.08, "square", 0.06, 120); },
  powerup() {
    this.tone(440, 0.08, "square", 0.08);
    setTimeout(() => this.tone(660, 0.12, "square", 0.08), 65);
  },
  token() {
    this.tone(660, 0.07, "square", 0.08);
    setTimeout(() => this.tone(990, 0.11, "square", 0.08), 55);
  },
  hurt() { this.tone(220, 0.24, "sawtooth", 0.12, 85); },
  kill() { this.tone(520, 0.12, "triangle", 0.09, 780); },
  win() {
    [523, 659, 784, 1046].forEach((f, i) =>
      setTimeout(() => this.tone(f, 0.16, "square", 0.08), i * 100)
    );
  }
};

function toggleMute() {
  AudioSys.muted = !AudioSys.muted;
  document.getElementById("btnAudio").textContent = AudioSys.muted ? "🔇 Sessiz" : "🔊 Ses Açık";
}

function toggleTouchPad() {
  document.getElementById("touchControls").classList.toggle("visible");
}

// =========================================================================
// INPUT HANDLING (KLAVYE + MOUSE + DOKUNMATİK)
// =========================================================================
const keys = { up: false, down: false, left: false, right: false };
let bombQueued = false;

window.addEventListener("keydown", (e) => {
  if (document.activeElement && document.activeElement.tagName === "INPUT") return;

  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", " "].includes(e.key) || e.code === "Space") {
    if (state.running) e.preventDefault();
  }
  const k = e.key.toLowerCase();
  if (k === "w" || e.key === "ArrowUp") keys.up = true;
  if (k === "s" || e.key === "ArrowDown") keys.down = true;
  if (k === "a" || e.key === "ArrowLeft") keys.left = true;
  if (k === "d" || e.key === "ArrowRight") keys.right = true;
  if (e.code === "Space" && !e.repeat) {
    bombQueued = true;
  }
});

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "w" || e.key === "ArrowUp") keys.up = false;
  if (k === "s" || e.key === "ArrowDown") keys.down = false;
  if (k === "a" || e.key === "ArrowLeft") keys.left = false;
  if (k === "d" || e.key === "ArrowRight") keys.right = false;
});

window.addEventListener("blur", () => {
  keys.up = keys.down = keys.left = keys.right = false;
  if (state.mouseControl) state.mouseControl.down = false;
});

function getCanvasTileFromPointer(e) {
  const rect = canvas.getBoundingClientRect();
  const tx = ((e.clientX - rect.left) / rect.width) * GRID_SIZE;
  const ty = ((e.clientY - rect.top) / rect.height) * GRID_SIZE;
  return {
    c: Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(tx))),
    r: Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(ty)))
  };
}

function findPathBFS(startC, startR, goalC, goalR) {
  const visited = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(false));
  const parent = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
  const queue = [{ c: startC, r: startR }];
  visited[startR][startC] = true;

  let bestCell = { c: startC, r: startR };
  let bestDist = Math.abs(goalC - startC) + Math.abs(goalR - startR);

  const dirs = [
    { dc: 1, dr: 0 },
    { dc: -1, dr: 0 },
    { dc: 0, dr: 1 },
    { dc: 0, dr: -1 }
  ];

  let foundGoal = false;
  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.c === goalC && cur.r === goalR) {
      foundGoal = true;
      break;
    }

    for (const d of dirs) {
      const nc = cur.c + d.dc;
      const nr = cur.r + d.dr;
      if (nc < 0 || nr < 0 || nc >= GRID_SIZE || nr >= GRID_SIZE) continue;
      if (visited[nr][nc]) continue;
      if (isSolidForPlayer(nc, nr)) continue;

      visited[nr][nc] = true;
      parent[nr][nc] = cur;
      queue.push({ c: nc, r: nr });

      const dist = Math.abs(goalC - nc) + Math.abs(goalR - nr);
      if (dist < bestDist) {
        bestDist = dist;
        bestCell = { c: nc, r: nr };
      }
    }
  }

  const end = foundGoal ? { c: goalC, r: goalR } : bestCell;
  const path = [];
  let trace = end;
  while (trace && !(trace.c === startC && trace.r === startR)) {
    path.push(trace);
    trace = parent[trace.r][trace.c];
  }
  path.reverse();
  return { path, targetTile: end };
}

function setMouseDestination(tile) {
  if (!state.running || !state.player) return;
  const sc = Math.floor(state.player.x);
  const sr = Math.floor(state.player.y);
  const { path, targetTile } = findPathBFS(sc, sr, tile.c, tile.r);
  state.mouseControl.active = true;
  state.mouseControl.targetTile = targetTile;
  state.mouseControl.path = path;
  state.mouseControl.repathTimer = 0.14;
}

canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
});

canvas.addEventListener("pointerdown", (e) => {
  if (!state.running) return;
  if (e.pointerType === "touch") return;

  if (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey)) {
    e.preventDefault();
    bombQueued = true;
    return;
  }

  if (e.button === 0) {
    state.mouseControl.down = true;
    setMouseDestination(getCanvasTileFromPointer(e));
  }
});

canvas.addEventListener("pointermove", (e) => {
  if (!state.running || !state.mouseControl.down) return;
  if (e.pointerType === "touch") return;
  const tile = getCanvasTileFromPointer(e);
  const prev = state.mouseControl.targetTile;
  if (!prev || prev.c !== tile.c || prev.r !== tile.r) {
    setMouseDestination(tile);
  }
});

window.addEventListener("pointerup", () => {
  if (state.mouseControl) state.mouseControl.down = false;
});
window.addEventListener("pointercancel", () => {
  if (state.mouseControl) state.mouseControl.down = false;
});

document.querySelectorAll(".dpad-btn").forEach((btn) => {
  const dir = btn.dataset.dir;
  const press = (e) => { e.preventDefault(); keys[dir] = true; btn.classList.add("pressed"); };
  const release = (e) => { e.preventDefault(); keys[dir] = false; btn.classList.remove("pressed"); };
  btn.addEventListener("touchstart", press, { passive: false });
  btn.addEventListener("touchend", release, { passive: false });
  btn.addEventListener("touchcancel", release, { passive: false });
  btn.addEventListener("mousedown", press);
  btn.addEventListener("mouseup", release);
  btn.addEventListener("mouseleave", release);
});

const touchBombBtn = document.getElementById("touchBombBtn");
const triggerBombTouch = (e) => { e.preventDefault(); bombQueued = true; };
touchBombBtn.addEventListener("touchstart", triggerBombTouch, { passive: false });
touchBombBtn.addEventListener("mousedown", triggerBombTouch);

// =========================================================================
// GAME STATE
// =========================================================================
let state = {
  running: false,
  elapsed: 0,
  remaining: MATCH_DURATION,
  score: 0,
  grid: [],
  crateDrops: [],
  spawnTile: { c: 1, r: 1 },
  spawnHighlightTimer: 0,
  shake: { timer: 0, duration: 0.14, intensity: 0 },
  damageFlashTimer: 0,
  breatherTimer: 0,
  replenishTimer: 3.5,
  customAvatar: null,
  mouseControl: { active: false, down: false, targetTile: null, path: [], repathTimer: 0 },
  player: null,
  bombs: [],
  flames: [],
  scorchMarks: [],
  shockwaves: [],
  playerTrails: [],
  hitFlashes: [],
  powerups: [],
  scoreTokens: [],
  nextTokenTimer: 1.0,
  lastTokenQuadrant: -1,
  recentTokenSpots: [],
  enemies: [],
  hazards: [],
  particles: [],
  popups: [],
  nextHazardTimer: 8.0,
  spawnedPhase2: false,
  spawnedPhase3a: false,
  spawnedPhase3b: false,
  stats: { cratesBroken: 0, pixelsCollected: 0, slimesKilled: 0, molesKilled: 0 }
};

function triggerShake(intensity = 4.5, duration = 0.14) {
  if (!state.shake) return;
  state.shake.intensity = Math.min(6.0, Math.max(state.shake.intensity, intensity));
  state.shake.duration = duration;
  state.shake.timer = Math.max(state.shake.timer, duration);
}

// =========================================================================
// MAP GENERATION
// =========================================================================
let lastSpawnKey = "";

function getQuadrant(c, r) {
  const qx = c <= 6 ? 0 : 1;
  const qy = r <= 6 ? 0 : 1;
  return qy * 2 + qx;
}

function pickPlayerSpawn() {
  const oddCoords = [1, 3, 5, 7, 9, 11];
  const candidates = [];
  for (const r of oddCoords) {
    for (const c of oddCoords) {
      const key = `${c},${r}`;
      if (key !== lastSpawnKey) candidates.push({ c, r });
    }
  }
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  lastSpawnKey = `${chosen.c},${chosen.r}`;
  return chosen;
}

function randomOddInQuadrant(q) {
  const xs = q % 2 === 0 ? [1, 3, 5] : [7, 9, 11];
  const ys = q < 2 ? [1, 3, 5] : [7, 9, 11];
  return {
    c: xs[Math.floor(Math.random() * xs.length)],
    r: ys[Math.floor(Math.random() * ys.length)]
  };
}

function carveCorridor(grid, sc, sr, tc, tr) {
  let cc = sc;
  let cr = sr;
  grid[cr][cc] = TileType.EMPTY;

  while (cc !== tc || cr !== tr) {
    const opts = [];
    if (cc !== tc) opts.push({ dc: Math.sign(tc - cc) * 2, dr: 0 });
    if (cr !== tr) opts.push({ dc: 0, dr: Math.sign(tr - cr) * 2 });
    const step = opts[Math.floor(Math.random() * opts.length)];

    grid[cr + step.dr / 2][cc + step.dc / 2] = TileType.EMPTY;
    cc += step.dc;
    cr += step.dr;
    grid[cr][cc] = TileType.EMPTY;
  }
}

function countReachableInGrid(grid, sc, sr) {
  const seen = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(false));
  const q = [{ c: sc, r: sr }];
  seen[sr][sc] = true;
  let count = 0;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (q.length > 0) {
    const cur = q.shift();
    count++;
    for (const [dc, dr] of dirs) {
      const nc = cur.c + dc;
      const nr = cur.r + dr;
      if (nc < 0 || nr < 0 || nc >= GRID_SIZE || nr >= GRID_SIZE) continue;
      if (seen[nr][nc]) continue;
      if (grid[nr][nc] !== TileType.EMPTY) continue;
      seen[nr][nc] = true;
      q.push({ c: nc, r: nr });
    }
  }
  return count;
}

function createArena(spawn) {
  const grid = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(TileType.EMPTY));
  const crateDrops = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));

  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (r === 0 || r === GRID_SIZE - 1 || c === 0 || c === GRID_SIZE - 1) {
        grid[r][c] = TileType.SOLID_WALL;
      } else if (r % 2 === 0 && c % 2 === 0) {
        grid[r][c] = TileType.SOLID_WALL;
      } else {
        const dist = Math.abs(c - spawn.c) + Math.abs(r - spawn.r);
        if (dist <= 2) {
          grid[r][c] = TileType.EMPTY;
        } else if (dist === 3) {
          if (Math.random() < 0.25) grid[r][c] = TileType.BREAKABLE_CRATE;
        } else {
          if (Math.random() < 0.58) grid[r][c] = TileType.BREAKABLE_CRATE;
        }
      }
    }
  }

  const spawnQuad = getQuadrant(spawn.c, spawn.r);
  const otherQuads = [0, 1, 2, 3].filter((q) => q !== spawnQuad);
  otherQuads.sort(() => Math.random() - 0.5);

  const anchor1 = randomOddInQuadrant(otherQuads[0]);
  const anchor2 = randomOddInQuadrant(otherQuads[1]);
  carveCorridor(grid, spawn.c, spawn.r, anchor1.c, anchor1.r);
  carveCorridor(grid, spawn.c, spawn.r, anchor2.c, anchor2.r);

  if (countReachableInGrid(grid, spawn.c, spawn.r) < 30) {
    const anchor3 = randomOddInQuadrant(otherQuads[2]);
    carveCorridor(grid, spawn.c, spawn.r, anchor3.c, anchor3.r);
  }

  const powerTypes = [PowerType.EXTRA_BOMB, PowerType.BLAST_RANGE, PowerType.SPEED_UP];
  for (let r = 1; r < GRID_SIZE - 1; r++) {
    for (let c = 1; c < GRID_SIZE - 1; c++) {
      if (grid[r][c] === TileType.BREAKABLE_CRATE && Math.random() < 0.42) {
        crateDrops[r][c] = powerTypes[Math.floor(Math.random() * powerTypes.length)];
      }
    }
  }

  return { grid, crateDrops };
}

function getReachableMap(startC, startR, forNPC = true) {
  const seen = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(false));
  const list = [];
  const set = new Set();

  if (startC < 0 || startR < 0 || startC >= GRID_SIZE || startR >= GRID_SIZE) {
    return { list, set };
  }

  const blocked = forNPC ? isSolidForNPC : isSolidForPlayer;
  const q = [{ c: startC, r: startR }];
  seen[startR][startC] = true;

  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (q.length > 0) {
    const cur = q.shift();
    list.push(cur);
    set.add(`${cur.c},${cur.r}`);

    for (const [dc, dr] of dirs) {
      const nc = cur.c + dc;
      const nr = cur.r + dr;
      if (nc < 0 || nr < 0 || nc >= GRID_SIZE || nr >= GRID_SIZE) continue;
      if (seen[nr][nc]) continue;
      if (blocked(nc, nr)) continue;
      seen[nr][nc] = true;
      q.push({ c: nc, r: nr });
    }
  }

  return { list, set };
}

function getEmptyTiles(minDistFromPlayer = 0) {
  const list = [];
  const px = state.player ? Math.floor(state.player.x) : 1;
  const py = state.player ? Math.floor(state.player.y) : 1;
  for (let r = 1; r < GRID_SIZE - 1; r++) {
    for (let c = 1; c < GRID_SIZE - 1; c++) {
      if (state.grid[r][c] === TileType.EMPTY && !bombAt(c, r)) {
        const dist = Math.abs(c - px) + Math.abs(r - py);
        if (dist >= minDistFromPlayer) {
          list.push({ c, r });
        }
      }
    }
  }
  return list;
}

// =========================================================================
// START / END MATCH
// =========================================================================
function startGame() {
  AudioSys.ensure();
  if (typeof beginLeaderboardMatch === "function") beginLeaderboardMatch();
  const spawn = pickPlayerSpawn();
  const arena = createArena(spawn);

  state = {
    running: true,
    elapsed: 0,
    remaining: MATCH_DURATION,
    score: 0,
    grid: arena.grid,
    crateDrops: arena.crateDrops,
    spawnTile: spawn,
    spawnHighlightTimer: 1.6,
    shake: { timer: 0, duration: 0.14, intensity: 0 },
    damageFlashTimer: 0,
    breatherTimer: 0,
    replenishTimer: 3.5,
    customAvatar: loadedCustomAvatar,
    mouseControl: { active: false, down: false, targetTile: null, path: [], repathTimer: 0 },
    player: {
      x: spawn.c + 0.5,
      y: spawn.r + 0.5,
      hp: 3,
      invulnTimer: 0,
      maxBombs: 1,
      blastRange: 1,
      moveSpeed: 1.0,
      buffTimers: { bomb: 0, range: 0, speed: 0 },
      facing: "down",
      facingX: 1,
      isMoving: false,
      walkCycle: 0,
      trailAccum: 0
    },
    bombs: [],
    flames: [],
    scorchMarks: [],
    shockwaves: [],
    playerTrails: [],
    hitFlashes: [],
    powerups: [],
    scoreTokens: [],
    nextTokenTimer: 1.0,
    lastTokenQuadrant: -1,
    recentTokenSpots: [],
    enemies: [],
    hazards: [],
    particles: [],
    popups: [],
    nextHazardTimer: 8.0,
    spawnedPhase2: false,
    spawnedPhase3a: false,
    spawnedPhase3b: false,
    stats: { cratesBroken: 0, pixelsCollected: 0, slimesKilled: 0, molesKilled: 0 }
  };

  bombQueued = false;
  spawnEnemies("slime", 2, 5, false);

  if (typeof startDailyRun === "function") startDailyRun();

  const dailyModifier =
    typeof getDailyModifier === "function" ? getDailyModifier() : null;
  if (dailyModifier && dailyModifier.id !== "none") {
    const p = state.player;
    if (dailyModifier.id === "extraBomb") {
      p.maxBombs = Math.min(6, p.maxBombs + 1);
    } else if (dailyModifier.id === "range") {
      p.blastRange = Math.min(6, p.blastRange + 1);
    } else if (dailyModifier.id === "speed") {
      p.moveSpeed = Number((p.moveSpeed * 1.15).toFixed(2));
    } else if (dailyModifier.id === "fragile") {
      p.hp = 1;
    } else if (dailyModifier.id === "swarm") {
      spawnEnemies("slime", 1, 5, false);
    }
  }

  startOverlay.classList.add("hidden");
  endOverlay.classList.add("hidden");
  updateHUD();
}

function endGame(victory) {
  state.running = false;
  state.mouseControl.active = false;
  state.mouseControl.down = false;
  state.shake.timer = 0;

  if (victory) AudioSys.win();

  if (state.score > localBest) {
    localBest = state.score;
    localStorage.setItem("quarry_blast_best", String(localBest));
    bestScoreEl.textContent = localBest;
  }

  document.getElementById("endTitle").textContent = victory ? "SÜRE DOLDU!" : "ELENDİN!";
  document.getElementById("endSubtitle").textContent = victory
    ? "60 saniyelik taş ocağı kaosundan sağ çıktın!"
    : "Canların tükendi, tekrar dene!";
  document.getElementById("sumScore").textContent = state.score;
  document.getElementById("sumTime").textContent = state.elapsed.toFixed(1) + "s";
  document.getElementById("sumPixels").textContent = state.stats.pixelsCollected;
  document.getElementById("sumCrates").textContent = state.stats.cratesBroken;
  document.getElementById("sumKills").textContent = `${state.stats.slimesKilled} / ${state.stats.molesKilled}`;

  endOverlay.classList.remove("hidden");

  let dailyRes = null;
  if (typeof evaluateDailyAtEnd === "function") {
    dailyRes = evaluateDailyAtEnd(state, victory);
    const dailyEl = document.getElementById("dailyResult");
    if (dailyEl) {
      if (dailyRes.justCompleted) {
        dailyEl.innerHTML = `🔥 <b>Günlük meydan okuma tamam!</b> +${dailyRes.bonus} bonus puan · ${dailyRes.streak} gün seri`;
        dailyEl.className = "daily-result done";
      } else if (dailyRes.completed) {
        dailyEl.innerHTML = `✅ Günlük meydan okuma bugün tamamlandı · ${dailyRes.streak} gün seri`;
        dailyEl.className = "daily-result done";
      } else {
        dailyEl.textContent = `🎯 Günlük hedef: ${dailyRes.label} — yarın tekrar dene!`;
        dailyEl.className = "daily-result";
      }
    }
  }

  const lbStatusEl = document.getElementById("endLeaderboardStatus");
  if (lbStatusEl) {
    lbStatusEl.textContent = "Skor tablosuna gönderiliyor...";
    lbStatusEl.style.color = "";
  }
  if (typeof submitScoreToLeaderboard === "function") {
    submitScoreToLeaderboard({
      score: state.score,
      pixels: state.stats.pixelsCollected,
      slimes: state.stats.slimesKilled,
      moles: state.stats.molesKilled,
      crates: state.stats.cratesBroken,
      time: state.elapsed,
      victory,
      dailyBonus: dailyRes && dailyRes.justCompleted ? dailyRes.bonus : 0,
      dailyDate:
        dailyRes && dailyRes.justCompleted ? dailyRes.challenge.key : ""
    })
      .then((res) => {
        if (!lbStatusEl) return;
        if (res && res.online) {
          const dailyNote =
            res.dailyBonus > 0 ? ` · günlük bonus +${res.dailyBonus}` : "";
          lbStatusEl.textContent = `🏆 Skor tablosuna kaydedildi: ${res.username}${dailyNote}`;
          lbStatusEl.style.color = "#86efac";
        } else if (res && res.session) {
          lbStatusEl.textContent = `🧪 ${res.reason}: ${res.username} — ${res.score} puan`;
          lbStatusEl.style.color = "#fde68a";
        } else {
          const why = res && res.reason ? ` — ${res.reason}` : "";
          lbStatusEl.textContent = `Skor kaydedilemedi${why}`;
          lbStatusEl.style.color = "#fca5a5";
        }
      })
      .catch(() => {
        if (lbStatusEl) lbStatusEl.textContent = "Skor kaydedilemedi";
      });
  }
}

// =========================================================================
// HELPERS
// =========================================================================
function bombAt(c, r) {
  return state.bombs.find((b) => b.c === c && b.r === r && !b.exploded);
}

function isSolidForPlayer(c, r) {
  if (c < 0 || r < 0 || c >= GRID_SIZE || r >= GRID_SIZE) return true;
  const tile = state.grid[r][c];
  if (tile === TileType.SOLID_WALL || tile === TileType.BREAKABLE_CRATE) return true;
  const b = bombAt(c, r);
  if (b && !b.passableByPlayer) return true;
  return false;
}

function isSolidForNPC(c, r) {
  if (c < 0 || r < 0 || c >= GRID_SIZE || r >= GRID_SIZE) return true;
  const tile = state.grid[r][c];
  if (tile === TileType.SOLID_WALL || tile === TileType.BREAKABLE_CRATE) return true;
  if (bombAt(c, r)) return true;
  return false;
}

function addPopup(x, y, text, color = "#fde047") {
  state.popups.push({ x, y, text, color, life: 0.95, maxLife: 0.95 });
}

function addParticles(x, y, color, count = 8) {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 1.2 + Math.random() * 2.8;
    const life = 0.35 + Math.random() * 0.25;
    state.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      color,
      size: 3 + Math.floor(Math.random() * 4),
      life,
      maxLife: life
    });
  }
}

function addSmokeParticle(x, y) {
  const life = 0.45 + Math.random() * 0.25;
  state.particles.push({
    x: x + (Math.random() - 0.5) * 0.14,
    y: y - 0.25,
    vx: (Math.random() - 0.5) * 0.35,
    vy: -0.9 - Math.random() * 0.4,
    color: "#9ca3af",
    size: 3 + Math.floor(Math.random() * 2),
    life,
    maxLife: life,
    alphaScale: 0.65
  });
}

function addScorchMark(c, r) {
  const existing = state.scorchMarks.find((s) => s.c === c && s.r === r);
  if (existing) {
    existing.life = 5.0;
  } else {
    state.scorchMarks.push({ c, r, life: 5.0, maxLife: 5.0 });
  }
}

// =========================================================================
// ANTI-CAMP PIXEL SİMGELERİ
// =========================================================================
function pickSpreadTokenTile(pc, pr) {
  const allFree = getEmptyTiles(0).filter((t) => {
    if (t.c === pc && t.r === pr) return false;
    if (state.hazards.some((h) => h.c === t.c && h.r === t.r)) return false;
    if (state.powerups.some((pu) => pu.c === t.c && pu.r === t.r)) return false;
    if (state.scoreTokens.some((tk) => tk.c === t.c && tk.r === t.r)) return false;
    return true;
  });

  if (allFree.length === 0) return null;

  const playerQuad = getQuadrant(pc, pr);

  let pool = allFree.filter((t) => {
    const q = getQuadrant(t.c, t.r);
    return q !== playerQuad && q !== state.lastTokenQuadrant;
  });
  if (pool.length === 0) {
    pool = allFree.filter((t) => getQuadrant(t.c, t.r) !== playerQuad);
  }
  if (pool.length === 0) pool = allFree;

  if (state.recentTokenSpots.length > 0) {
    let memoryPool = pool.filter((t) =>
      state.recentTokenSpots.every((s) => Math.abs(t.c - s.c) + Math.abs(t.r - s.r) >= 5)
    );
    if (memoryPool.length === 0) {
      memoryPool = pool.filter((t) =>
        state.recentTokenSpots.every((s) => Math.abs(t.c - s.c) + Math.abs(t.r - s.r) >= 3)
      );
    }
    if (memoryPool.length > 0) pool = memoryPool;
  }

  if (state.scoreTokens.length > 0) {
    let spreadPool = pool.filter((t) =>
      state.scoreTokens.every((tk) => Math.abs(t.c - tk.c) + Math.abs(t.r - tk.r) >= 4)
    );
    if (spreadPool.length === 0) {
      spreadPool = pool.filter((t) =>
        state.scoreTokens.every((tk) => Math.abs(t.c - tk.c) + Math.abs(t.r - tk.r) >= 3)
      );
    }
    if (spreadPool.length > 0) pool = spreadPool;
  }

  let farPool = pool.filter((t) => Math.abs(t.c - pc) + Math.abs(t.r - pr) >= 8);
  if (farPool.length === 0) {
    farPool = pool.filter((t) => Math.abs(t.c - pc) + Math.abs(t.r - pr) >= 6);
  }
  if (farPool.length > 0) pool = farPool;

  pool.sort((a, b) => {
    const da = Math.abs(a.c - pc) + Math.abs(a.r - pr);
    const db = Math.abs(b.c - pc) + Math.abs(b.r - pr);
    return db - da;
  });
  const topSlice = Math.max(1, Math.ceil(pool.length * 0.40));
  return pool[Math.floor(Math.random() * topSlice)];
}

function updateScoreTokens(dt) {
  for (let i = state.scoreTokens.length - 1; i >= 0; i--) {
    const tk = state.scoreTokens[i];
    if (tk.appear < 1) {
      tk.appear = Math.min(1, tk.appear + dt / 0.85);
    }
    tk.age += dt;
    if (tk.age >= 16.0) {
      state.scoreTokens.splice(i, 1);
      state.nextTokenTimer = Math.min(state.nextTokenTimer, 0.5);
    }
  }

  if (state.scoreTokens.length >= MAX_SCORE_TOKENS) {
    state.nextTokenTimer = TOKEN_SPAWN_INTERVAL;
    return;
  }

  state.nextTokenTimer -= dt;
  if (state.nextTokenTimer <= 0) {
    state.nextTokenTimer = TOKEN_SPAWN_INTERVAL;

    const pc = Math.floor(state.player.x);
    const pr = Math.floor(state.player.y);
    const pick = pickSpreadTokenTile(pc, pr);

    if (pick) {
      state.scoreTokens.push({
        c: pick.c,
        r: pick.r,
        points: 1,
        appear: 0,
        age: 0,
        bob: Math.random() * 6
      });
    }
  }
}

// =========================================================================
// PLAYER MOVEMENT + CORNER ASSIST + MOUSE STEERING
// =========================================================================
function updatePlayer(dt) {
  const p = state.player;
  if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
  if (state.spawnHighlightTimer > 0) state.spawnHighlightTimer = Math.max(0, state.spawnHighlightTimer - dt);

  if (p.buffTimers.bomb > 0) {
    p.buffTimers.bomb = Math.max(0, p.buffTimers.bomb - dt);
    if (p.buffTimers.bomb === 0 && p.maxBombs > 1) {
      p.maxBombs = 1;
      addPopup(p.x, p.y - 0.5, "BOMBA SÜRESİ BİTTİ", "#94a3b8");
    }
  }
  if (p.buffTimers.range > 0) {
    p.buffTimers.range = Math.max(0, p.buffTimers.range - dt);
    if (p.buffTimers.range === 0 && p.blastRange > 1) {
      p.blastRange = 1;
      addPopup(p.x, p.y - 0.5, "MENZİL SÜRESİ BİTTİ", "#94a3b8");
    }
  }
  if (p.buffTimers.speed > 0) {
    p.buffTimers.speed = Math.max(0, p.buffTimers.speed - dt);
    if (p.buffTimers.speed === 0 && p.moveSpeed > 1.0) {
      p.moveSpeed = 1.0;
      addPopup(p.x, p.y - 0.5, "HIZ SÜRESİ BİTTİ", "#94a3b8");
    }
  }

  if (bombQueued) {
    bombQueued = false;
    tryPlaceBomb();
  }

  const rBox = 0.35;
  for (const b of state.bombs) {
    if (b.passableByPlayer) {
      const overlapX = p.x + rBox > b.c && p.x - rBox < b.c + 1;
      const overlapY = p.y + rBox > b.r && p.y - rBox < b.r + 1;
      if (!overlapX || !overlapY) {
        b.passableByPlayer = false;
      }
    }
  }

  let ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  let iy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);

  if (ix !== 0 || iy !== 0) {
    state.mouseControl.active = false;
    state.mouseControl.path = [];
  } else if (state.mouseControl.active) {
    const mc = state.mouseControl;
    mc.repathTimer -= dt;
    if (mc.repathTimer <= 0 && mc.targetTile) {
      mc.repathTimer = 0.20;
      const res = findPathBFS(Math.floor(p.x), Math.floor(p.y), mc.targetTile.c, mc.targetTile.r);
      mc.path = res.path;
    }

    while (mc.path.length > 0) {
      const wp = mc.path[0];
      if (Math.hypot(wp.c + 0.5 - p.x, wp.r + 0.5 - p.y) <= 0.14) {
        mc.path.shift();
      } else {
        break;
      }
    }

    if (mc.path.length === 0) {
      if (!mc.down) {
        mc.active = false;
        mc.targetTile = null;
      }
    } else {
      const wp = mc.path[0];
      const tx = wp.c + 0.5;
      const ty = wp.r + 0.5;
      const dx = tx - p.x;
      const dy = ty - p.y;
      const curCol = Math.floor(p.x);
      const curRow = Math.floor(p.y);

      if (Math.abs(dx) >= Math.abs(dy)) {
        ix = Math.abs(dx) > 0.03 ? Math.sign(dx) : 0;
        if (wp.r === curRow && Math.abs(p.y - (curRow + 0.5)) > 0.35) {
          iy = Math.sign((curRow + 0.5) - p.y);
        }
      } else {
        iy = Math.abs(dy) > 0.03 ? Math.sign(dy) : 0;
        if (wp.c === curCol && Math.abs(p.x - (curCol + 0.5)) > 0.35) {
          ix = Math.sign((curCol + 0.5) - p.x);
        }
      }
    }
  }

  const speed = 4.5 * p.moveSpeed;
  p.isMoving = ix !== 0 || iy !== 0;

  if (p.isMoving) {
    p.walkCycle += dt * 10 * p.moveSpeed;
    if (ix !== 0) p.facingX = ix;
    if (Math.abs(ix) >= Math.abs(iy)) {
      p.facing = ix > 0 ? "right" : "left";
    } else {
      p.facing = iy > 0 ? "down" : "up";
    }

    if (p.buffTimers.speed > 0) {
      p.trailAccum += dt;
      if (p.trailAccum >= 0.05) {
        p.trailAccum = 0;
        state.playerTrails.push({ x: p.x, y: p.y, life: 0.22, maxLife: 0.22 });
      }
    }
  }

  if (ix !== 0) {
    const curCol = Math.floor(p.x);
    const curRow = Math.floor(p.y);
    const rowCenter = curRow + 0.5;
    const offsetY = p.y - rowCenter;
    const targetCol = curCol + ix;

    if (!isSolidForPlayer(targetCol, curRow) && Math.abs(offsetY) <= 0.40) {
      const maxPull = speed * dt;
      if (Math.abs(offsetY) > 0.005) {
        p.y -= Math.sign(offsetY) * Math.min(Math.abs(offsetY), maxPull);
      } else {
        p.y = rowCenter;
      }
    }

    const nextX = p.x + ix * speed * dt;
    const checkCol = ix > 0 ? Math.floor(nextX + rBox) : Math.floor(nextX - rBox);
    const topRow = Math.floor(p.y - rBox + 0.02);
    const botRow = Math.floor(p.y + rBox - 0.02);

    if (!isSolidForPlayer(checkCol, topRow) && !isSolidForPlayer(checkCol, botRow)) {
      p.x = nextX;
    } else {
      p.x = ix > 0 ? checkCol - rBox - 0.001 : checkCol + 1 + rBox + 0.001;
    }
  }

  if (iy !== 0) {
    const curCol = Math.floor(p.x);
    const curRow = Math.floor(p.y);
    const colCenter = curCol + 0.5;
    const offsetX = p.x - colCenter;
    const targetRow = curRow + iy;

    if (!isSolidForPlayer(curCol, targetRow) && Math.abs(offsetX) <= 0.40) {
      const maxPull = speed * dt;
      if (Math.abs(offsetX) > 0.005) {
        p.x -= Math.sign(offsetX) * Math.min(Math.abs(offsetX), maxPull);
      } else {
        p.x = colCenter;
      }
    }

    const nextY = p.y + iy * speed * dt;
    const checkRow = iy > 0 ? Math.floor(nextY + rBox) : Math.floor(nextY - rBox);
    const leftCol = Math.floor(p.x - rBox + 0.02);
    const rightCol = Math.floor(p.x + rBox - 0.02);

    if (!isSolidForPlayer(leftCol, checkRow) && !isSolidForPlayer(rightCol, checkRow)) {
      p.y = nextY;
    } else {
      p.y = iy > 0 ? checkRow - rBox - 0.001 : checkRow + 1 + rBox + 0.001;
    }
  }

  const pc = Math.floor(p.x);
  const pr = Math.floor(p.y);

  for (let i = state.powerups.length - 1; i >= 0; i--) {
    const pu = state.powerups[i];
    if (pu.c === pc && pu.r === pr) {
      applyPowerUp(pu);
      state.powerups.splice(i, 1);
    }
  }

  for (let i = state.scoreTokens.length - 1; i >= 0; i--) {
    const tk = state.scoreTokens[i];
    if (tk.c === pc && tk.r === pr && tk.appear >= 0.35) {
      state.score += tk.points;
      state.stats.pixelsCollected++;
      state.lastTokenQuadrant = getQuadrant(tk.c, tk.r);
      state.recentTokenSpots.push({ c: tk.c, r: tk.r });
      if (state.recentTokenSpots.length > 3) state.recentTokenSpots.shift();

      AudioSys.token();
      addParticles(tk.c + 0.5, tk.r + 0.5, "#facc15", 8);
      addPopup(tk.c + 0.5, tk.r + 0.25, `+${tk.points}`, "#fde047");
      state.scoreTokens.splice(i, 1);
    }
  }
}

function applyPowerUp(pu) {
  const p = state.player;
  AudioSys.powerup();
  if (pu.type === PowerType.EXTRA_BOMB) {
    p.maxBombs = Math.min(6, p.maxBombs + 1);
    p.buffTimers.bomb = BUFF_DURATION;
    addPopup(p.x, p.y - 0.4, `+1 BOMBA (${BUFF_DURATION}s)`, "#60a5fa");
  } else if (pu.type === PowerType.BLAST_RANGE) {
    p.blastRange = Math.min(6, p.blastRange + 1);
    p.buffTimers.range = BUFF_DURATION;
    addPopup(p.x, p.y - 0.4, `+1 MENZİL (${BUFF_DURATION}s)`, "#fb923c");
  } else if (pu.type === PowerType.SPEED_UP) {
    p.moveSpeed = Math.min(1.75, Number((p.moveSpeed * 1.15).toFixed(2)));
    p.buffTimers.speed = BUFF_DURATION;
    addPopup(p.x, p.y - 0.4, `+%15 HIZ (${BUFF_DURATION}s)`, "#4ade80");
  }
}

function tryPlaceBomb() {
  const p = state.player;
  const activeCount = state.bombs.filter((b) => !b.exploded).length;
  if (activeCount >= p.maxBombs) return;

  const c = Math.floor(p.x);
  const r = Math.floor(p.y);
  if (state.grid[r][c] !== TileType.EMPTY || bombAt(c, r)) return;

  state.bombs.push({
    c,
    r,
    timer: 2.2,
    range: p.blastRange,
    passableByPlayer: true,
    exploded: false,
    smokeAccum: 0
  });
  AudioSys.placeBomb();
}

// =========================================================================
// BOMBS & FLAME PROPAGATION
// =========================================================================
function updateBombs(dt) {
  for (const b of state.bombs) {
    if (b.exploded) continue;
    b.timer -= dt;
    b.smokeAccum += dt;
    if (b.smokeAccum >= 0.14) {
      b.smokeAccum = 0;
      addSmokeParticle(b.c + 0.56, b.r + 0.35);
    }
    if (b.timer <= 0) {
      detonateBomb(b);
    }
  }
  state.bombs = state.bombs.filter((b) => !b.exploded);
}

function spawnFlame(c, r, source = "player", kind = "center", dir = "center") {
  for (let i = state.powerups.length - 1; i >= 0; i--) {
    const pu = state.powerups[i];
    if (pu.c === c && pu.r === r) {
      addParticles(c + 0.5, r + 0.5, "#f87171", 5);
      state.powerups.splice(i, 1);
    }
  }

  addScorchMark(c, r);

  const existing = state.flames.find((f) => f.c === c && f.r === r && f.source === source);
  if (existing) {
    existing.timer = 0.45;
    if (existing.kind === "center" || kind === "center") {
      existing.kind = "center";
      existing.dir = "center";
    } else if (existing.kind === "arm" && kind === "arm" && existing.dir !== dir) {
      existing.kind = "center";
      existing.dir = "center";
    } else if (existing.kind === "tip" && kind === "arm") {
      existing.kind = "arm";
      existing.dir = dir;
    } else if (existing.kind === "tip" && kind === "tip" && existing.dir !== dir) {
      existing.kind = "center";
      existing.dir = "center";
    }
  } else {
    state.flames.push({ c, r, timer: 0.45, source, kind, dir });
  }
}

function detonateBomb(bomb) {
  bomb.exploded = true;
  AudioSys.explode();
  triggerShake(4.5, 0.14);
  addParticles(bomb.c + 0.5, bomb.r + 0.5, "#f97316", 12);

  state.shockwaves.push({
    x: bomb.c + 0.5,
    y: bomb.r + 0.5,
    maxRadius: bomb.range + 0.65,
    life: 0.20,
    maxLife: 0.20
  });

  spawnFlame(bomb.c, bomb.r, "player", "center", "center");

  const dirs = [
    { dc: 0, dr: -1, name: "up", axis: "v" },
    { dc: 0, dr: 1, name: "down", axis: "v" },
    { dc: -1, dr: 0, name: "left", axis: "h" },
    { dc: 1, dr: 0, name: "right", axis: "h" }
  ];

  for (const d of dirs) {
    for (let step = 1; step <= bomb.range; step++) {
      const nc = bomb.c + d.dc * step;
      const nr = bomb.r + d.dr * step;
      if (nc < 0 || nr < 0 || nc >= GRID_SIZE || nr >= GRID_SIZE) break;

      const tile = state.grid[nr][nc];
      if (tile === TileType.SOLID_WALL) {
        break;
      }

      if (tile === TileType.BREAKABLE_CRATE) {
        spawnFlame(nc, nr, "player", "tip", d.name);
        breakCrate(nc, nr);
        break;
      }

      const otherBomb = bombAt(nc, nr);
      if (otherBomb) {
        otherBomb.timer = Math.min(otherBomb.timer, 0.05);
      }

      const isEnd = step === bomb.range;
      spawnFlame(nc, nr, "player", isEnd ? "tip" : "arm", isEnd ? d.name : d.axis);
    }
  }
}

function breakCrate(c, r) {
  state.grid[r][c] = TileType.EMPTY;
  state.stats.cratesBroken++;
  AudioSys.crateBreak();

  const dropType =
    state.crateDrops && state.crateDrops[r] ? state.crateDrops[r][c] : null;
  if (state.crateDrops && state.crateDrops[r]) {
    state.crateDrops[r][c] = null;
  }

  addParticles(c + 0.5, r + 0.5, "#b45309", 7);

  if (dropType) {
    const glowCol =
      dropType === PowerType.EXTRA_BOMB ? "#60a5fa" :
      dropType === PowerType.BLAST_RANGE ? "#fb923c" : "#4ade80";
    addParticles(c + 0.5, r + 0.5, glowCol, 6);
    state.powerups.push({ c, r, type: dropType, bob: Math.random() * 6 });
  } else {
    addParticles(c + 0.5, r + 0.5, "#94a3b8", 4);
  }
}

function updateFlames(dt) {
  for (const f of state.flames) {
    f.timer -= dt;
  }
  state.flames = state.flames.filter((f) => f.timer > 0);
}

// =========================================================================
// DIRECTOR AI (DENGELENMİŞ ZORLUK)
// =========================================================================
function spawnEnemies(type, count, minDistFromPlayer = 5, swoopDelay = false) {
  const px = state.player ? Math.floor(state.player.x) : 1;
  const py = state.player ? Math.floor(state.player.y) : 1;

  const reachable = getReachableMap(px, py, true).list;
  let candidates = reachable.filter((t) => Math.abs(t.c - px) + Math.abs(t.r - py) >= minDistFromPlayer);
  if (candidates.length < count) {
    candidates = reachable.filter((t) => Math.abs(t.c - px) + Math.abs(t.r - py) >= Math.max(3, minDistFromPlayer - 2));
  }
  if (candidates.length < count) {
    candidates = getEmptyTiles(Math.max(3, minDistFromPlayer - 2));
  }

  for (let i = 0; i < count && candidates.length > 0; i++) {
    const idx = Math.floor(Math.random() * candidates.length);
    const spot = candidates.splice(idx, 1)[0];
    state.enemies.push({
      type,
      x: spot.c + 0.5,
      y: spot.r + 0.5,
      col: spot.c,
      row: spot.r,
      targetCol: spot.c,
      targetRow: spot.r,
      dir: { dc: 0, dr: 0 },
      facingX: spot.c >= px ? -1 : 1,
      isHunter: false,
      baseSpeed: type === "slime" ? 1.75 : 2.35,
      spawnWait: swoopDelay ? 1.2 : 0,
      checkTimer: 0.8 + Math.random() * 0.6,
      trappedSeconds: 0,
      anim: Math.random() * 10
    });
  }
}

function countOpenAroundPlayer(px, py) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let open = 0;
  for (const [dc, dr] of dirs) {
    if (!isSolidForPlayer(px + dc, py + dr)) open++;
  }
  return open;
}

function countSafeEscapeNeighbors(px, py, extraHazards) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let safe = 0;
  for (const [dc, dr] of dirs) {
    const nc = px + dc;
    const nr = py + dr;
    if (isSolidForPlayer(nc, nr)) continue;
    const hasFlame = state.flames.some((f) => f.c === nc && f.r === nr);
    const hasHazard = state.hazards.some((h) => h.c === nc && h.r === nr);
    const hasExtra = extraHazards.some((h) => h.c === nc && h.r === nr);
    if (!hasFlame && !hasHazard && !hasExtra) safe++;
  }
  return safe;
}

function updateDifficultyAndHazards(dt) {
  const e = state.elapsed;

  let minBees = 2;
  let maxBees = 2;
  if (e >= 40) {
    minBees = 2;
    maxBees = 4;
  } else if (e >= 20) {
    minBees = 2;
    maxBees = 3;
  }

  if (state.breatherTimer > 0) {
    state.breatherTimer = Math.max(0, state.breatherTimer - dt);
  } else {
    if (e >= 22 && !state.spawnedPhase2) {
      state.spawnedPhase2 = true;
      if (state.enemies.length < maxBees) {
        spawnEnemies("mole", 1, 6, true);
        addPopup(state.player.x, state.player.y - 0.6, "1x HIZLI ARI GELDİ!", "#fb923c");
      }
    }
    if (e >= 40 && !state.spawnedPhase3a) {
      state.spawnedPhase3a = true;
      if (state.enemies.length < maxBees) {
        spawnEnemies("mole", 1, 5, true);
      }
      addPopup(state.player.x, state.player.y - 0.6, "FİNAL DALGASI!", "#ef4444");
    }
    if (e >= 50 && !state.spawnedPhase3b) {
      state.spawnedPhase3b = true;
      if (state.enemies.length < maxBees) {
        spawnEnemies("mole", 1, 5, true);
      }
    }

    if (state.enemies.length < minBees) {
      state.replenishTimer -= dt;
      if (state.replenishTimer <= 0) {
        state.replenishTimer = 3.5;
        const type = e >= 40 ? "mole" : "slime";
        spawnEnemies(type, 1, 5, true);
      }
    } else {
      state.replenishTimer = 3.5;
    }

    state.nextHazardTimer -= dt;
    if (state.nextHazardTimer <= 0) {
      let interval = 7.0;
      let count = 1;
      if (e >= 40) {
        interval = 3.2;
        count = e >= 50 ? 2 : 1;
      } else if (e >= 20) {
        interval = 5.0;
        count = 1;
      }
      state.nextHazardTimer = interval;

      const px = Math.floor(state.player.x);
      const py = Math.floor(state.player.y);
      const openAround = countOpenAroundPlayer(px, py);
      const minSafeRequired = Math.min(2, openAround);

      const emptySpots = getEmptyTiles(0).filter(
        (s) => !state.hazards.some((h) => h.c === s.c && h.r === s.r)
      );

      const chosenThisTick = [];
      for (let i = 0; i < count && emptySpots.length > 0; i++) {
        const safePool = emptySpots.filter((cand) => {
          if (openAround === 0) return true;
          const testList = [...chosenThisTick, cand];
          return countSafeEscapeNeighbors(px, py, testList) >= minSafeRequired;
        });

        const pool = safePool.length > 0 ? safePool : emptySpots;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        const removeIdx = emptySpots.indexOf(pick);
        if (removeIdx >= 0) emptySpots.splice(removeIdx, 1);

        chosenThisTick.push(pick);
        state.hazards.push({
          c: pick.c,
          r: pick.r,
          warnTimer: 0.75
        });
      }
    }
  }

  for (let i = state.hazards.length - 1; i >= 0; i--) {
    const h = state.hazards[i];
    h.warnTimer -= dt;
    if (h.warnTimer <= 0) {
      spawnFlame(h.c, h.r, "hazard", "center", "center");
      AudioSys.explode();
      state.hazards.splice(i, 1);
    }
  }
}

function chooseNPCDirection(npc) {
  const dirs = [
    { dc: 0, dr: -1 },
    { dc: 0, dr: 1 },
    { dc: -1, dr: 0 },
    { dc: 1, dr: 0 }
  ];

  const valid = dirs.filter((d) => !isSolidForNPC(npc.col + d.dc, npc.row + d.dr));
  if (valid.length === 0) return { dc: 0, dr: 0 };

  const revDc = -npc.dir.dc;
  const revDr = -npc.dir.dr;
  const nonReverse = valid.filter((d) => !(d.dc === revDc && d.dr === revDr));
  const pool = nonReverse.length > 0 ? nonReverse : valid;

  if (npc.type === "mole" && npc.isHunter) {
    const chaseChance = state.elapsed >= 40 ? 0.45 : 0.35;
    if (Math.random() < chaseChance) {
      const pCol = Math.floor(state.player.x);
      const pRow = Math.floor(state.player.y);
      const scored = pool.map((d) => {
        const nx = npc.col + d.dc;
        const ny = npc.row + d.dr;
        return { d, dist: Math.abs(pCol - nx) + Math.abs(pRow - ny) };
      });
      scored.sort((a, b) => a.dist - b.dist);
      return scored[0].d;
    }
    const straight = pool.find((d) => d.dc === npc.dir.dc && d.dr === npc.dir.dr);
    if (straight && Math.random() < 0.65) return straight;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  const straight = pool.find((d) => d.dc === npc.dir.dc && d.dr === npc.dir.dr);
  if (straight && Math.random() < 0.70) return straight;
  return pool[Math.floor(Math.random() * pool.length)];
}

function updateEnemies(dt) {
  const chaosMult = state.elapsed >= 40 ? 1.10 : 1.0;

  let bestHunter = null;
  let bestDist = Infinity;
  if (state.player) {
    for (const npc of state.enemies) {
      npc.isHunter = false;
      if (npc.type === "mole" && npc.spawnWait <= 0) {
        const d = Math.abs(npc.x - state.player.x) + Math.abs(npc.y - state.player.y);
        if (d < bestDist) {
          bestDist = d;
          bestHunter = npc;
        }
      }
    }
    if (bestHunter) bestHunter.isHunter = true;
  }

  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const npc = state.enemies[i];
    npc.anim += dt * 7;

    if (npc.spawnWait > 0) {
      npc.spawnWait -= dt;
      continue;
    }

    const nc = Math.floor(npc.x);
    const nr = Math.floor(npc.y);
    const hitFlame = state.flames.find((f) => f.c === nc && f.r === nr && f.source === "player");
    if (hitFlame) {
      const pts = npc.type === "slime" ? 3 : 5;
      state.score += pts;
      if (npc.type === "slime") state.stats.slimesKilled++;
      else state.stats.molesKilled++;

      state.hitFlashes.push({ x: npc.x, y: npc.y, life: 0.12, maxLife: 0.12 });
      AudioSys.kill();
      addParticles(npc.x, npc.y, npc.type === "slime" ? "#facc15" : "#fb923c", 12);
      addPopup(npc.x, npc.y - 0.3, `+${pts}`, npc.type === "slime" ? "#fde047" : "#fb923c");

      state.enemies.splice(i, 1);
      continue;
    }

    if (npc.type === "mole") {
      npc.checkTimer -= dt;
      if (npc.checkTimer <= 0) {
        npc.checkTimer = 1.5;
        const px = Math.floor(state.player.x);
        const py = Math.floor(state.player.y);
        const moleReach = getReachableMap(npc.col, npc.row, true);
        const canReachPlayer = moleReach.set.has(`${px},${py}`);

        if (!canReachPlayer || moleReach.list.length < 6) {
          npc.trappedSeconds += 1.5;
          if (npc.trappedSeconds >= 4.0) {
            const playerReach = getReachableMap(px, py, true);
            let spots = playerReach.list.filter(
              (t) => Math.abs(t.c - px) + Math.abs(t.r - py) >= 5 && !isSolidForNPC(t.c, t.r)
            );
            if (spots.length === 0) {
              spots = playerReach.list.filter(
                (t) => Math.abs(t.c - px) + Math.abs(t.r - py) >= 3 && !isSolidForNPC(t.c, t.r)
              );
            }
            if (spots.length > 0) {
              const dest = spots[Math.floor(Math.random() * spots.length)];
              addParticles(npc.x, npc.y, "#fbbf24", 8);
              npc.x = dest.c + 0.5;
              npc.y = dest.r + 0.5;
              npc.col = dest.c;
              npc.row = dest.r;
              npc.targetCol = dest.c;
              npc.targetRow = dest.r;
              npc.dir = { dc: 0, dr: 0 };
              npc.facingX = dest.c >= px ? -1 : 1;
              npc.spawnWait = 1.2;
              npc.trappedSeconds = 0;
              addPopup(npc.x, npc.y - 0.5, "HAVALANDI!", "#fb923c");
              continue;
            }
          }
        } else {
          npc.trappedSeconds = 0;
        }
      }
    }

    const speed = npc.baseSpeed * chaosMult;
    let rem = speed * dt;

    while (rem > 0.0001) {
      const tx = npc.targetCol + 0.5;
      const ty = npc.targetRow + 0.5;

      if ((npc.targetCol !== npc.col || npc.targetRow !== npc.row) && isSolidForNPC(npc.targetCol, npc.targetRow)) {
        npc.targetCol = npc.col;
        npc.targetRow = npc.row;
        npc.dir = { dc: -npc.dir.dc, dr: -npc.dir.dr };
        if (npc.dir.dc !== 0) npc.facingX = npc.dir.dc;
      }

      const dx = tx - npc.x;
      const dy = ty - npc.y;
      const dist = Math.hypot(dx, dy);

      if (dist <= 0.001) {
        npc.x = tx;
        npc.y = ty;
        npc.col = npc.targetCol;
        npc.row = npc.targetRow;
        npc.dir = chooseNPCDirection(npc);
        if (npc.dir.dc !== 0) npc.facingX = npc.dir.dc;
        npc.targetCol = npc.col + npc.dir.dc;
        npc.targetRow = npc.row + npc.dir.dr;
        if (npc.dir.dc === 0 && npc.dir.dr === 0) break;
      } else if (rem >= dist) {
        npc.x = tx;
        npc.y = ty;
        rem -= dist;
        npc.col = npc.targetCol;
        npc.row = npc.targetRow;
        npc.dir = chooseNPCDirection(npc);
        if (npc.dir.dc !== 0) npc.facingX = npc.dir.dc;
        npc.targetCol = npc.col + npc.dir.dc;
        npc.targetRow = npc.row + npc.dir.dr;
        if (npc.dir.dc === 0 && npc.dir.dr === 0) break;
      } else {
        npc.x += (dx / dist) * rem;
        npc.y += (dy / dist) * rem;
        rem = 0;
      }
    }
  }
}

// =========================================================================
// DAMAGE & INVULNERABILITY FRAMES + NEFES PENCERESİ
// =========================================================================
function checkPlayerDamage() {
  const p = state.player;
  if (p.invulnTimer > 0) return;

  const pc = Math.floor(p.x);
  const pr = Math.floor(p.y);

  const touchedFlame = state.flames.some((f) => f.c === pc && f.r === pr);
  const touchedEnemy = state.enemies.some(
    (e) => e.spawnWait <= 0 && Math.hypot(e.x - p.x, e.y - p.y) < 0.48
  );

  if (touchedFlame || touchedEnemy) {
    p.hp -= 1;
    p.invulnTimer = 1.8;
    state.breatherTimer = 4.0;
    state.damageFlashTimer = 0.30;
    triggerShake(5.0, 0.16);
    AudioSys.hurt();
    addParticles(p.x, p.y, "#ef4444", 12);
    addPopup(p.x, p.y - 0.5, "-1 CAN!", "#ef4444");

    if (p.hp <= 0) {
      p.hp = 0;
      updateHUD();
      endGame(false);
    }
  }
}

// =========================================================================
// VISUAL FX & HUD
// =========================================================================
function updateFX(dt) {
  if (state.damageFlashTimer > 0) {
    state.damageFlashTimer = Math.max(0, state.damageFlashTimer - dt);
  }

  if (state.shake && state.shake.timer > 0) {
    state.shake.timer = Math.max(0, state.shake.timer - dt);
    if (state.shake.timer === 0) state.shake.intensity = 0;
  }

  for (let i = state.scorchMarks.length - 1; i >= 0; i--) {
    state.scorchMarks[i].life -= dt;
    if (state.scorchMarks[i].life <= 0) state.scorchMarks.splice(i, 1);
  }

  for (let i = state.shockwaves.length - 1; i >= 0; i--) {
    state.shockwaves[i].life -= dt;
    if (state.shockwaves[i].life <= 0) state.shockwaves.splice(i, 1);
  }

  for (let i = state.playerTrails.length - 1; i >= 0; i--) {
    state.playerTrails[i].life -= dt;
    if (state.playerTrails[i].life <= 0) state.playerTrails.splice(i, 1);
  }

  for (let i = state.hitFlashes.length - 1; i >= 0; i--) {
    state.hitFlashes[i].life -= dt;
    if (state.hitFlashes[i].life <= 0) state.hitFlashes.splice(i, 1);
  }

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.life -= dt;
    if (pt.life <= 0) state.particles.splice(i, 1);
  }

  for (let i = state.popups.length - 1; i >= 0; i--) {
    const pop = state.popups[i];
    pop.y -= 0.7 * dt;
    pop.life -= dt;
    if (pop.life <= 0) state.popups.splice(i, 1);
  }
}

function updateHUD() {
  const p = state.player;
  if (!p) return;

  const hearts = hudHearts.querySelectorAll(".heart");
  hearts.forEach((el, idx) => {
    el.classList.toggle("lost", idx >= p.hp);
  });

  statBombs.textContent = p.maxBombs;
  statRange.textContent = p.blastRange;
  statSpeed.textContent = p.moveSpeed.toFixed(2) + "x";

  timerBomb.textContent = p.buffTimers.bomb > 0 ? `(${p.buffTimers.bomb.toFixed(1)}s)` : "";
  timerRange.textContent = p.buffTimers.range > 0 ? `(${p.buffTimers.range.toFixed(1)}s)` : "";
  timerSpeed.textContent = p.buffTimers.speed > 0 ? `(${p.buffTimers.speed.toFixed(1)}s)` : "";

  wrapBomb.classList.toggle("buff-on", p.buffTimers.bomb > 0);
  wrapRange.classList.toggle("buff-on", p.buffTimers.range > 0);
  wrapSpeed.classList.toggle("buff-on", p.buffTimers.speed > 0);

  hudTimer.textContent = state.remaining.toFixed(1);
  hudTimer.classList.toggle("urgent", state.remaining <= 10.0);

  hudScore.textContent = state.score;

  if (state.elapsed < 20) {
    hudPhase.textContent = "0-20s ISINMA";
    hudPhase.className = "phase-badge";
  } else if (state.elapsed < 40) {
    hudPhase.textContent = "20-40s BASKI";
    hudPhase.className = "phase-badge p2";
  } else {
    hudPhase.textContent = "40-60s KAOS!";
    hudPhase.className = "phase-badge p3";
  }

  if (typeof updateDailyLive === "function" && state && state.running) {
    updateDailyLive(state);
  }
}

function renderStartPreview(nowSec) {
  if (!previewCtx || !previewCanvas) return;
  previewCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);

  if (loadedCustomAvatar && loadedCustomAvatar.ready) {
    drawCustomAvatarFrame(previewCtx, loadedCustomAvatar, false, nowSec, 26, 54, 48, 1);
  } else {
    previewCtx.fillStyle = "#1d4ed8";
    previewCtx.fillRect(17, 29, 18, 16);
    previewCtx.fillStyle = "#fed7aa";
    previewCtx.fillRect(18, 19, 16, 11);
    previewCtx.fillStyle = "#fbbf24";
    previewCtx.fillRect(16, 13, 20, 7);
    previewCtx.fillStyle = "#fef08a";
    previewCtx.fillRect(23, 15, 6, 4);
    previewCtx.fillStyle = "#111827";
    previewCtx.fillRect(21, 23, 3, 4);
    previewCtx.fillRect(28, 23, 3, 4);
  }
}

// =========================================================================
// MAIN GAME LOOP
// =========================================================================
let lastTs = performance.now();

function loop(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;

  if (state.running) {
    state.elapsed += dt;
    state.remaining = Math.max(0, MATCH_DURATION - state.elapsed);

    updatePlayer(dt);
    updateBombs(dt);
    updateFlames(dt);
    updateScoreTokens(dt);
    updateDifficultyAndHazards(dt);
    updateEnemies(dt);
    if (state.running) checkPlayerDamage();
    updateFX(dt);
    updateHUD();

    if (state.running && state.remaining <= 0) {
      endGame(true);
    }
  } else {
    renderStartPreview(ts / 1000);
  }

  const renderCfg = { GRID_SIZE, TILE_PX, TileType, PowerType };
  if (state.grid.length > 0) {
    drawArena(ctx, state, renderCfg);
  } else {
    const previewArena = createArena({ c: 1, r: 1 });
    state.grid = previewArena.grid;
    state.crateDrops = previewArena.crateDrops;
    drawArena(ctx, state, renderCfg);
    state.grid = [];
    state.crateDrops = [];
  }

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);