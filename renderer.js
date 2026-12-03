// =========================================================================
// QUARRY BLAST — Renkli Chestler, Koyu Taş Kaidede Büyük Meşaleler & Işık
// =========================================================================

const BEE_SPRITE_FACES = "right";

function loadSprite(src) {
  const entry = { img: new Image(), loaded: false };
  entry.img.onload = () => {
    entry.loaded = true;
  };
  entry.img.src = "img/" + src;
  return entry;
}

const sprites = {
  boskutu: loadSprite("boskutu.png"),
  speedkutu: loadSprite("speedkutu.png"),
  menzilkutu: loadSprite("menzilkutu.png"),
  bombakutu: loadSprite("bombakutu.png"),
  mesale: loadSprite("mesale.png"),
  pixel: loadSprite("pixel.png"),
  speed: loadSprite("speed.png"),
  bomba: loadSprite("bomba.png"),
  fire: loadSprite("fire.png"),
  sap: loadSprite("sap.png"),
  wall: loadSprite("wall.png"),
  bee1: loadSprite("bee1.png"),
  bee2: loadSprite("bee2.png")
};

function getCornerTorches(GRID_SIZE) {
  return [
    { c: 0, r: 0 },
    { c: GRID_SIZE - 1, r: 0 },
    { c: 0, r: GRID_SIZE - 1 },
    { c: GRID_SIZE - 1, r: GRID_SIZE - 1 }
  ];
}

function drawCustomAvatarFrame(targetCtx, avatar, isMoving, elapsed, cx, footY, targetHeight, facingX) {
  if (!avatar || !avatar.ready || !avatar.sheet) return false;
  targetCtx.imageSmoothingEnabled = false;

  const anim = isMoving ? avatar.animations.walk : avatar.animations.idle;
  const start = anim.start || 0;
  const end = Math.max(start, anim.end || start);
  const count = end - start + 1;
  const fps = anim.frameRate || 6;

  const frameIdx = start + (Math.floor(elapsed * fps) % count);
  const cols = Math.max(1, Math.round(avatar.sheet.width / avatar.fw));
  const col = frameIdx % cols;
  const row = Math.floor(frameIdx / cols);
  const sx = col * avatar.fw;
  const sy = row * avatar.fh;

  const dh = targetHeight;
  const dw = Math.round(dh * (avatar.fw / avatar.fh));

  targetCtx.save();
  targetCtx.translate(Math.round(cx), Math.round(footY));
  targetCtx.scale(facingX >= 0 ? 1 : -1, 1);
  targetCtx.drawImage(
    avatar.sheet,
    sx, sy, avatar.fw, avatar.fh,
    Math.round(-dw / 2), Math.round(-dh), dw, dh
  );
  targetCtx.restore();
  return true;
}

function drawArena(ctx, state, cfg) {
  const { GRID_SIZE, TILE_PX, TileType, PowerType } = cfg;
  const totalPx = GRID_SIZE * TILE_PX;
  const cornerTorches = getCornerTorches(GRID_SIZE);

  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = "#09080d";
  ctx.fillRect(0, 0, totalPx, totalPx);

  ctx.save();

  // Tam-piksel ekran sarsıntısı
  if (state.shake && state.shake.timer > 0) {
    const progress = state.shake.timer / state.shake.duration;
    const mag = state.shake.intensity * progress;
    const ox = Math.round((Math.random() * 2 - 1) * mag);
    const oy = Math.round((Math.random() * 2 - 1) * mag);
    ctx.translate(ox, oy);
  }

  // 1. Zenginleştirilmiş Taş Ocağı Zemini
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const x = c * TILE_PX;
      const y = r * TILE_PX;
      const checker = (r + c) % 2 === 0;

      ctx.fillStyle = checker ? "#272331" : "#211d2a";
      ctx.fillRect(x, y, TILE_PX, TILE_PX);

      ctx.fillStyle = checker ? "#302b3d" : "#292435";
      ctx.fillRect(x + 1, y + 1, TILE_PX - 2, 2);
      ctx.fillRect(x + 1, y + 1, 2, TILE_PX - 2);
      ctx.fillStyle = "#17141f";
      ctx.fillRect(x, y + TILE_PX - 2, TILE_PX, 2);
      ctx.fillRect(x + TILE_PX - 2, y, 2, TILE_PX);

      const hash = (r * 41 + c * 23) % 13;
      if (hash < 4) {
        ctx.fillStyle = "#353044";
        ctx.fillRect(x + 8 + hash * 4, y + 9 + (hash % 3) * 6, 4, 3);
        ctx.fillStyle = "#191622";
        ctx.fillRect(x + 24 - hash * 2, y + 26, 3, 3);
      } else if (hash === 7) {
        ctx.fillStyle = "#16131e";
        ctx.fillRect(x + 11, y + 17, 9, 2);
        ctx.fillRect(x + 18, y + 19, 5, 2);
        ctx.fillRect(x + 21, y + 21, 3, 2);
      } else if (hash === 10) {
        ctx.fillStyle = "rgba(77, 124, 15, 0.38)";
        ctx.fillRect(x + 5, y + 5, 6, 3);
        ctx.fillRect(x + 7, y + 8, 4, 2);
      } else if (hash === 12) {
        ctx.fillStyle = "rgba(251, 191, 36, 0.16)";
        ctx.fillRect(x + 28, y + 12, 2, 2);
      }
    }
  }

  // 1.5 Yanık / İs İzleri
  if (state.scorchMarks) {
    for (const sc of state.scorchMarks) {
      const alpha = Math.min(0.45, (sc.life / sc.maxLife) * 0.45);
      const cx = sc.c * TILE_PX + TILE_PX / 2;
      const cy = sc.r * TILE_PX + TILE_PX / 2;
      ctx.fillStyle = `rgba(9, 7, 13, ${alpha})`;
      ctx.fillRect(cx - 13, cy - 11, 26, 22);
      ctx.fillRect(cx - 10, cy - 14, 20, 28);
      ctx.fillStyle = `rgba(34, 20, 14, ${alpha * 0.75})`;
      ctx.fillRect(cx - 6, cy - 6, 12, 12);
    }
  }

  // 1.8 Oyuncu Feneri
  if (state.player) {
    const lx = state.player.x * TILE_PX;
    const ly = state.player.y * TILE_PX;
    const lanternGrad = ctx.createRadialGradient(lx, ly, 8, lx, ly, 130);
    lanternGrad.addColorStop(0, "rgba(251, 191, 36, 0.15)");
    lanternGrad.addColorStop(0.55, "rgba(245, 158, 11, 0.05)");
    lanternGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = lanternGrad;
    ctx.fillRect(0, 0, totalPx, totalPx);
  }

  // 2. Doğuş Karesi Vurgusu
  if (state.spawnHighlightTimer > 0 && state.spawnTile) {
    const sx = state.spawnTile.c * TILE_PX;
    const sy = state.spawnTile.r * TILE_PX;
    const alpha = Math.min(0.75, state.spawnHighlightTimer / 1.6);
    ctx.fillStyle = `rgba(250, 204, 21, ${alpha * 0.18})`;
    ctx.fillRect(sx + 2, sy + 2, TILE_PX - 4, TILE_PX - 4);
    ctx.strokeStyle = `rgba(250, 204, 21, ${alpha})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(sx + 3, sy + 3, TILE_PX - 6, TILE_PX - 6);
  }

  // 3. Mouse Rota Göstergesi
  if (state.mouseControl && state.mouseControl.active && state.mouseControl.targetTile) {
    const path = state.mouseControl.path || [];
    ctx.fillStyle = "rgba(56, 189, 248, 0.45)";
    for (let i = 0; i < path.length - 1; i++) {
      const step = path[i];
      ctx.fillRect(step.c * TILE_PX + TILE_PX / 2 - 2, step.r * TILE_PX + TILE_PX / 2 - 2, 5, 5);
    }

    const tgt = state.mouseControl.targetTile;
    const tx = tgt.c * TILE_PX;
    const ty = tgt.r * TILE_PX;
    ctx.fillStyle = "rgba(56, 189, 248, 0.15)";
    ctx.fillRect(tx + 4, ty + 4, TILE_PX - 8, TILE_PX - 8);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.9)";
    ctx.lineWidth = 2;
    ctx.strokeRect(tx + 5, ty + 5, TILE_PX - 10, TILE_PX - 10);
  }

  // 4. Tehlike Karesi Uyarıları
  for (const h of state.hazards) {
    const x = h.c * TILE_PX;
    const y = h.r * TILE_PX;
    const progress = 1 - Math.max(0, h.warnTimer / 0.75);
    const flash = Math.floor(h.warnTimer * 14) % 2 === 0;

    ctx.fillStyle = flash ? "rgba(239, 68, 68, 0.36)" : "rgba(250, 204, 21, 0.30)";
    ctx.fillRect(x + 2, y + 2, TILE_PX - 4, TILE_PX - 4);

    const fillSize = Math.floor((TILE_PX - 12) * progress);
    ctx.fillStyle = "rgba(239, 68, 68, 0.52)";
    ctx.fillRect(x + (TILE_PX - fillSize) / 2, y + (TILE_PX - fillSize) / 2, fillSize, fillSize);

    ctx.strokeStyle = flash ? "#ef4444" : "#facc15";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 3, y + 3, TILE_PX - 6, TILE_PX - 6);

    ctx.fillStyle = "#fff";
    ctx.font = "800 18px 'Inter', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
    ctx.strokeText("!", x + TILE_PX / 2, y + TILE_PX / 2 + 6);
    ctx.fillText("!", x + TILE_PX / 2, y + TILE_PX / 2 + 6);
  }

  // 5. Duvarlar (4 köşe hariç wall.png) & Renkli Chestler
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const t = state.grid[r][c];
      const x = c * TILE_PX;
      const y = r * TILE_PX;

      if (t === TileType.SOLID_WALL) {
        const isCornerTorch = (r === 0 || r === GRID_SIZE - 1) && (c === 0 || c === GRID_SIZE - 1);

        // Meşale bulunan 4 köşede çimenli duvar yerine koyu taş kaide çiz
        if (isCornerTorch) {
          ctx.fillStyle = "#14111c";
          ctx.fillRect(x, y, TILE_PX, TILE_PX);
          ctx.fillStyle = "#231e30";
          ctx.fillRect(x + 3, y + 3, TILE_PX - 6, TILE_PX - 6);
          ctx.fillStyle = "#191524";
          ctx.fillRect(x + 6, y + 6, TILE_PX - 12, TILE_PX - 12);
          continue;
        }

        const isOuter = r === 0 || r === GRID_SIZE - 1 || c === 0 || c === GRID_SIZE - 1;

        if (r + 1 < GRID_SIZE && state.grid[r + 1][c] !== TileType.SOLID_WALL) {
          ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
          ctx.fillRect(x, y + TILE_PX, TILE_PX, 6);
        }
        if (c + 1 < GRID_SIZE && state.grid[r][c + 1] !== TileType.SOLID_WALL) {
          ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
          ctx.fillRect(x + TILE_PX, y + 2, 3, TILE_PX - 2);
        }

        if (sprites.wall.loaded && sprites.wall.img.naturalWidth > 0) {
          ctx.drawImage(sprites.wall.img, x, y, TILE_PX, TILE_PX);
          if (isOuter) {
            ctx.fillStyle = "rgba(10, 8, 18, 0.30)";
            ctx.fillRect(x, y, TILE_PX, TILE_PX);
          }
        } else {
          ctx.fillStyle = isOuter ? "#332f42" : "#4a455c";
          ctx.fillRect(x, y, TILE_PX, TILE_PX);
          ctx.fillStyle = isOuter ? "#474259" : "#625c78";
          ctx.fillRect(x + 2, y + 2, TILE_PX - 4, TILE_PX - 10);
          ctx.fillStyle = "#262331";
          ctx.fillRect(x, y + TILE_PX - 6, TILE_PX, 6);
        }

        if (!isOuter) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
          ctx.fillRect(x + 2, y + 1, TILE_PX - 4, 2);
        }
      } else if (t === TileType.BREAKABLE_CRATE) {
        ctx.fillStyle = "rgba(0, 0, 0, 0.40)";
        ctx.fillRect(x + 3, y + TILE_PX - 1, TILE_PX - 5, 5);
        ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
        ctx.fillRect(x + TILE_PX - 2, y + 4, 3, TILE_PX - 5);

        const dropType =
          state.crateDrops && state.crateDrops[r] ? state.crateDrops[r][c] : null;

        let chestSp = sprites.boskutu;
        if (dropType === PowerType.SPEED_UP) chestSp = sprites.speedkutu;
        else if (dropType === PowerType.BLAST_RANGE) chestSp = sprites.menzilkutu;
        else if (dropType === PowerType.EXTRA_BOMB) chestSp = sprites.bombakutu;

        if (chestSp.loaded && chestSp.img.naturalWidth > 0) {
          ctx.drawImage(chestSp.img, x + 2, y + 2, TILE_PX - 4, TILE_PX - 4);
        } else {
          const fallbackOuter =
            dropType === PowerType.SPEED_UP ? "#15803d" :
            dropType === PowerType.BLAST_RANGE ? "#c2410c" :
            dropType === PowerType.EXTRA_BOMB ? "#1d4ed8" : "#5c280a";
          const fallbackInner =
            dropType === PowerType.SPEED_UP ? "#22c55e" :
            dropType === PowerType.BLAST_RANGE ? "#f97316" :
            dropType === PowerType.EXTRA_BOMB ? "#3b82f6" : "#9a4512";
          ctx.fillStyle = fallbackOuter;
          ctx.fillRect(x + 2, y + 2, TILE_PX - 4, TILE_PX - 4);
          ctx.fillStyle = fallbackInner;
          ctx.fillRect(x + 5, y + 5, TILE_PX - 10, TILE_PX - 10);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(x + 17, y + 17, 6, 6);
        }

        if (dropType && Math.floor(state.elapsed * 4 + c * 3 + r * 5) % 4 === 0) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
          ctx.fillRect(x + TILE_PX - 9, y + 5, 3, 3);
        }
      }
    }
  }

  // 5.5 Haritanın 4 Köşesinde Büyük Meşale (mesale.png)
  for (let i = 0; i < cornerTorches.length; i++) {
    const t = cornerTorches[i];
    const x = t.c * TILE_PX;
    const y = t.r * TILE_PX;
    const pulse = 1 + Math.sin(state.elapsed * 12 + i * 1.7) * 0.05;
    const size = Math.round(44 * pulse);
    const drawX = x + Math.round((TILE_PX - size) / 2);
    const drawY = y + Math.round((TILE_PX - size) / 2);

    if (sprites.mesale.loaded && sprites.mesale.img.naturalWidth > 0) {
      ctx.drawImage(sprites.mesale.img, drawX, drawY, size, size);
    } else {
      const fx = x + TILE_PX / 2;
      const fy = y + TILE_PX / 2;
      ctx.fillStyle = "#78350f";
      ctx.fillRect(fx - 4, fy, 8, 14);
      ctx.fillStyle = "#ea580c";
      ctx.fillRect(fx - 7, fy - 12, 14, 13);
      ctx.fillStyle = "#facc15";
      ctx.fillRect(fx - 5, fy - 10, 10, 9);
    }
  }

  // 5.8 Çukur Arena İç Çerçeve Gölgesi
  ctx.strokeStyle = "rgba(0, 0, 0, 0.45)";
  ctx.lineWidth = 4;
  ctx.strokeRect(TILE_PX + 2, TILE_PX + 2, totalPx - TILE_PX * 2 - 4, totalPx - TILE_PX * 2 - 4);
  ctx.strokeStyle = "rgba(245, 158, 11, 0.14)";
  ctx.lineWidth = 1;
  ctx.strokeRect(TILE_PX, TILE_PX, totalPx - TILE_PX * 2, totalPx - TILE_PX * 2);

  // 6. Puan Simgeleri (pixel.png)
  for (const tk of state.scoreTokens) {
    const cx = tk.c * TILE_PX + TILE_PX / 2;
    const baseY = tk.r * TILE_PX + TILE_PX / 2;
    const bob = Math.sin(state.elapsed * 5 + tk.bob) * 2.5;
    const cy = baseY + bob;
    const scale = 0.25 + 0.75 * tk.appear;
    const pulseRing = 14 + Math.sin(state.elapsed * 6 + tk.bob) * 2;

    ctx.save();
    ctx.globalAlpha = Math.min(1, tk.appear);

    ctx.fillStyle = "rgba(0, 0, 0, 0.36)";
    ctx.fillRect(cx - 8, tk.r * TILE_PX + TILE_PX - 8, 16, 4);

    ctx.strokeStyle = "rgba(250, 204, 21, 0.48)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, baseY, pulseRing, 0, Math.PI * 2);
    ctx.stroke();

    if (Math.floor(state.elapsed * 5 + tk.bob) % 2 === 0) {
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(cx + 9, cy - 12, 3, 3);
    }

    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    if (sprites.pixel.loaded && sprites.pixel.img.naturalWidth > 0) {
      ctx.drawImage(sprites.pixel.img, -12, -12, 24, 24);
    } else {
      ctx.fillStyle = "#a16207";
      ctx.fillRect(-10, -10, 20, 20);
      ctx.fillStyle = "#fde047";
      ctx.fillRect(-8, -8, 16, 16);
      ctx.fillStyle = "#fff";
      ctx.font = "800 13px 'Inter', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(0, 0, 0, 0.8)";
      ctx.strokeText("P", 0, 5);
      ctx.fillText("P", 0, 5);
    }

    ctx.restore();
  }

  // 7. Güçlendirmeler (bomba.png, sap.png, speed.png)
  for (const pu of state.powerups) {
    const cx = pu.c * TILE_PX + TILE_PX / 2;
    const bob = Math.sin(state.elapsed * 6 + pu.bob) * 2;
    const cy = pu.r * TILE_PX + TILE_PX / 2 + bob;

    const ringCol =
      pu.type === PowerType.EXTRA_BOMB ? "rgba(96, 165, 250, 0.62)" :
      pu.type === PowerType.BLAST_RANGE ? "rgba(251, 146, 60, 0.62)" : "rgba(74, 222, 128, 0.62)";

    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fillRect(cx - 9, pu.r * TILE_PX + TILE_PX - 8, 18, 4);

    ctx.strokeStyle = ringCol;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, pu.r * TILE_PX + TILE_PX / 2, 14, 0, Math.PI * 2);
    ctx.stroke();

    const sp =
      pu.type === PowerType.EXTRA_BOMB ? sprites.bomba :
      pu.type === PowerType.BLAST_RANGE ? sprites.sap : sprites.speed;

    if (sp.loaded && sp.img.naturalWidth > 0) {
      ctx.drawImage(sp.img, cx - 12, cy - 12, 24, 24);
    } else {
      const borderCol =
        pu.type === PowerType.EXTRA_BOMB ? "#60a5fa" :
        pu.type === PowerType.BLAST_RANGE ? "#fb923c" : "#4ade80";
      const bgCol =
        pu.type === PowerType.EXTRA_BOMB ? "#1d4ed8" :
        pu.type === PowerType.BLAST_RANGE ? "#c2410c" : "#15803d";
      ctx.fillStyle = borderCol;
      ctx.fillRect(cx - 12, cy - 12, 24, 24);
      ctx.fillStyle = bgCol;
      ctx.fillRect(cx - 10, cy - 10, 20, 20);
    }
  }

  // 8. Aktif Bombalar (bomba.png)
  for (const b of state.bombs) {
    const urgent = b.timer < 0.7;
    const pulse = 1 + Math.sin(state.elapsed * (urgent ? 26 : 12)) * 0.08;
    const cx = b.c * TILE_PX + TILE_PX / 2;
    const cy = b.r * TILE_PX + TILE_PX / 2;
    const size = 28 * pulse;

    if (urgent) {
      ctx.strokeStyle = "rgba(239, 68, 68, 0.85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 17, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(cx - 9, cy + 10, 18, 4);

    if (sprites.bomba.loaded && sprites.bomba.img.naturalWidth > 0) {
      ctx.drawImage(sprites.bomba.img, cx - size / 2, cy - size / 2, size, size);
      if (urgent && Math.floor(b.timer * 20) % 2 === 0) {
        ctx.fillStyle = "rgba(239, 68, 68, 0.35)";
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const bodyCol = urgent && Math.floor(b.timer * 20) % 2 === 0 ? "#b91c1c" : "#18181b";
      ctx.fillStyle = bodyCol;
      ctx.fillRect(cx - 10, cy - 10, 20, 20);
    }
  }

  // 9. Yerdeki Ateşler (fire.png)
  for (const f of state.flames) {
    const cx = f.c * TILE_PX + TILE_PX / 2;
    const cy = f.r * TILE_PX + TILE_PX / 2;
    const alpha = Math.min(1, f.timer / 0.14);
    const flicker = 0.86 + Math.sin(state.elapsed * 32 + f.c * 5 + f.r * 3) * 0.10;
    const size = 36 * flicker;

    ctx.save();
    ctx.globalAlpha = alpha;

    if (f.source === "hazard") {
      ctx.fillStyle = "rgba(239, 68, 68, 0.28)";
      ctx.fillRect(f.c * TILE_PX + 2, f.r * TILE_PX + 2, TILE_PX - 4, TILE_PX - 4);
    }

    if (sprites.fire.loaded && sprites.fire.img.naturalWidth > 0) {
      ctx.drawImage(sprites.fire.img, cx - size / 2, cy - size / 2, size, size);
    } else {
      ctx.fillStyle = f.source === "hazard" ? "rgba(220, 38, 38, 0.9)" : "rgba(234, 88, 12, 0.9)";
      ctx.fillRect(f.c * TILE_PX + 2, f.r * TILE_PX + 2, TILE_PX - 4, TILE_PX - 4);
      ctx.fillStyle = "#fde047";
      ctx.fillRect(f.c * TILE_PX + 9, f.r * TILE_PX + 9, TILE_PX - 18, TILE_PX - 18);
    }

    ctx.restore();
  }

  // 9.5 Patlama Şok Dalgası
  if (state.shockwaves) {
    for (const sw of state.shockwaves) {
      const p = 1 - sw.life / sw.maxLife;
      const rad = (0.35 + p * sw.maxRadius) * TILE_PX;
      ctx.strokeStyle = `rgba(254, 240, 138, ${(1 - p) * 0.55})`;
      ctx.lineWidth = 3 * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(sw.x * TILE_PX, sw.y * TILE_PX, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // 10. Uçan Arılar (bee1.png / bee2.png)
  for (const npc of state.enemies) {
    const cx = npc.x * TILE_PX;
    const cy = npc.y * TILE_PX;

    if (npc.spawnWait > 0) {
      const pulse = Math.floor(npc.spawnWait * 10) % 2 === 0;
      ctx.strokeStyle = pulse ? "#fde047" : "#fb923c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy + 4, 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "rgba(251, 191, 36, 0.35)";
      ctx.beginPath();
      ctx.arc(cx, cy + 4, 7, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    const speedWave = npc.type === "slime" ? 6.0 : 8.5;
    const floatWave = Math.sin(state.elapsed * speedWave + npc.anim);
    const hoverY = Math.round(floatWave * 4) - 6;

    const shadowW = Math.round(16 + floatWave * 3);
    ctx.fillStyle = "rgba(0, 0, 0, 0.32)";
    ctx.fillRect(cx - Math.floor(shadowW / 2), cy + 12, shadowW, 4);

    const wingFlutter = Math.floor(state.elapsed * 36 + npc.anim) % 2 === 0;
    const desiredDir = npc.facingX || 1;
    const flipX = BEE_SPRITE_FACES === "right" ? desiredDir : -desiredDir;

    const sp = npc.type === "slime" ? sprites.bee1 : sprites.bee2;
    const drawSize = npc.type === "slime" ? 28 : 30;

    ctx.save();
    ctx.translate(Math.round(cx), Math.round(cy + hoverY));
    ctx.scale(flipX, 1);

    if (wingFlutter) {
      ctx.fillStyle = npc.type === "slime" ? "rgba(255, 255, 255, 0.28)" : "rgba(254, 240, 138, 0.36)";
      ctx.fillRect(-4, -drawSize / 2 - 2, 7, 3);
    }

    if (sp.loaded && sp.img.naturalWidth > 0) {
      ctx.drawImage(sp.img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    } else {
      ctx.fillStyle = npc.type === "slime" ? "#facc15" : "#fb923c";
      ctx.fillRect(-10, -8, 20, 16);
      ctx.fillStyle = "#111";
      ctx.fillRect(-4, -8, 4, 16);
      ctx.fillRect(4, -8, 4, 16);
      ctx.fillStyle = "rgba(224, 242, 254, 0.85)";
      ctx.fillRect(-5, -13, 8, 5);
    }

    ctx.restore();
  }

  if (state.hitFlashes) {
    for (const hf of state.hitFlashes) {
      const a = hf.life / hf.maxLife;
      ctx.fillStyle = `rgba(255, 255, 255, ${a})`;
      ctx.fillRect(hf.x * TILE_PX - 12, hf.y * TILE_PX - 16, 24, 24);
    }
  }

  // 10.5 Hız İzi
  if (state.playerTrails) {
    for (const tr of state.playerTrails) {
      const a = (tr.life / tr.maxLife) * 0.38;
      ctx.fillStyle = `rgba(74, 222, 128, ${a})`;
      ctx.fillRect(tr.x * TILE_PX - 8, tr.y * TILE_PX - 10, 16, 20);
    }
  }

  // 11. Oyuncu
  const p = state.player;
  if (p) {
    const blinkHide = p.invulnTimer > 0 && Math.floor(p.invulnTimer * 16) % 2 === 0;
    if (!blinkHide) {
      const cx = p.x * TILE_PX;
      const cy = p.y * TILE_PX;

      ctx.fillStyle = "rgba(0,0,0,0.42)";
      ctx.fillRect(cx - 9, cy + 11, 18, 4);

      const drewCustom = drawCustomAvatarFrame(
        ctx,
        state.customAvatar,
        p.isMoving,
        state.elapsed,
        cx,
        cy + 15,
        46,
        p.facingX || 1
      );

      if (!drewCustom) {
        const step = Math.sin(p.walkCycle) * 2;

        ctx.fillStyle = "#451a03";
        ctx.fillRect(cx - 8, cy + 9 + step * 0.5, 6, 5);
        ctx.fillRect(cx + 2, cy + 9 - step * 0.5, 6, 5);

        ctx.fillStyle = "#1d4ed8";
        ctx.fillRect(cx - 9, cy - 4, 18, 14);
        ctx.fillStyle = "#3b82f6";
        ctx.fillRect(cx - 7, cy - 3, 14, 7);
        ctx.fillStyle = "#78350f";
        ctx.fillRect(cx - 9, cy + 4, 18, 3);
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(cx - 2, cy + 4, 4, 3);

        ctx.fillStyle = "#fed7aa";
        ctx.fillRect(cx - 8, cy - 13 + step * 0.25, 16, 10);

        ctx.fillStyle = "#d97706";
        ctx.fillRect(cx - 10, cy - 18 + step * 0.25, 20, 7);
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(cx - 8, cy - 19 + step * 0.25, 16, 4);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(cx - 3, cy - 17 + step * 0.25, 6, 4);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - 1, cy - 16 + step * 0.25, 2, 2);

        ctx.fillStyle = "#111827";
        const eyeOff = p.facing === "left" ? -3 : p.facing === "right" ? 3 : 0;
        if (p.facing !== "up") {
          ctx.fillRect(cx - 5 + eyeOff, cy - 9 + step * 0.25, 3, 4);
          ctx.fillRect(cx + 2 + eyeOff, cy - 9 + step * 0.25, 3, 4);
        }
      }
    }
  }

  // 12. Parçacıklar
  for (const pt of state.particles) {
    if (pt.alphaScale) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife) * pt.alphaScale;
    }
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x * TILE_PX - pt.size / 2, pt.y * TILE_PX - pt.size / 2, pt.size, pt.size);
    ctx.globalAlpha = 1;
  }

  // 12.5 Madende Süzülen Hafif Köz & Altın Tozları
  for (let i = 0; i < 14; i++) {
    const mx = ((i * 97 + state.elapsed * (7 + (i % 4) * 3)) % (totalPx - 80)) + 40;
    const my = ((i * 151 + Math.sin(state.elapsed * 0.9 + i) * 18 + state.elapsed * 4) % (totalPx - 80)) + 40;
    const ma = Math.max(0.05, 0.14 + 0.14 * Math.sin(state.elapsed * 2.5 + i * 1.7));
    ctx.fillStyle = i % 3 === 0 ? `rgba(253, 224, 71, ${ma})` : `rgba(251, 146, 60, ${ma * 0.85})`;
    ctx.fillRect(Math.round(mx), Math.round(my), 2, 2);
  }

  // 13. Dinamik Işıklandırma (4 Köşe Meşaleleri + Alevler + Pixeller + Acil Bombalar)
  ctx.save();
  ctx.globalCompositeOperation = "lighter";

  for (let i = 0; i < cornerTorches.length; i++) {
    const t = cornerTorches[i];
    const fx = t.c * TILE_PX + TILE_PX / 2;
    const fy = t.r * TILE_PX + TILE_PX / 2;
    const flickerR = 96 + Math.sin(state.elapsed * 9 + i * 2.1) * 8;
    const tg = ctx.createRadialGradient(fx, fy, 8, fx, fy, flickerR);
    tg.addColorStop(0, "rgba(251, 146, 60, 0.30)");
    tg.addColorStop(0.5, "rgba(245, 158, 11, 0.12)");
    tg.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = tg;
    ctx.fillRect(fx - flickerR, fy - flickerR, flickerR * 2, flickerR * 2);
  }

  for (const f of state.flames) {
    const fx = f.c * TILE_PX + TILE_PX / 2;
    const fy = f.r * TILE_PX + TILE_PX / 2;
    const rGlow = 56;
    const fg = ctx.createRadialGradient(fx, fy, 4, fx, fy, rGlow);
    fg.addColorStop(0, f.source === "hazard" ? "rgba(239, 68, 68, 0.22)" : "rgba(251, 146, 60, 0.22)");
    fg.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = fg;
    ctx.fillRect(fx - rGlow, fy - rGlow, rGlow * 2, rGlow * 2);
  }

  for (const tk of state.scoreTokens) {
    const tx = tk.c * TILE_PX + TILE_PX / 2;
    const ty = tk.r * TILE_PX + TILE_PX / 2;
    const g = ctx.createRadialGradient(tx, ty, 2, tx, ty, 30);
    g.addColorStop(0, "rgba(250, 204, 21, 0.20)");
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(tx - 30, ty - 30, 60, 60);
  }

  for (const b of state.bombs) {
    if (b.timer < 0.7) {
      const bx = b.c * TILE_PX + TILE_PX / 2;
      const by = b.r * TILE_PX + TILE_PX / 2;
      const g = ctx.createRadialGradient(bx, by, 4, bx, by, 38);
      g.addColorStop(0, "rgba(239, 68, 68, 0.22)");
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(bx - 38, by - 38, 76, 76);
    }
  }
  ctx.restore();

  // 14. Vignette + Hasar Kırmızı Parlaması
  const vig = ctx.createRadialGradient(totalPx / 2, totalPx / 2, totalPx * 0.36, totalPx / 2, totalPx / 2, totalPx * 0.74);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.36)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, totalPx, totalPx);

  if (state.damageFlashTimer > 0) {
    const da = (state.damageFlashTimer / 0.30) * 0.48;
    const dmgVig = ctx.createRadialGradient(totalPx / 2, totalPx / 2, totalPx * 0.25, totalPx / 2, totalPx / 2, totalPx * 0.72);
    dmgVig.addColorStop(0, "rgba(239, 68, 68, 0)");
    dmgVig.addColorStop(1, `rgba(239, 68, 68, ${da})`);
    ctx.fillStyle = dmgVig;
    ctx.fillRect(0, 0, totalPx, totalPx);
  }

  // 15. Puan / Bilgi Popupları
  for (const pop of state.popups) {
    ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
    ctx.font = "800 16px 'Inter', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(0, 0, 0, 0.9)";
    ctx.strokeText(pop.text, pop.x * TILE_PX, pop.y * TILE_PX);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, pop.x * TILE_PX, pop.y * TILE_PX);
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}