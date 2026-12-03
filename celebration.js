// =========================================================================
// QUARRY BLAST — Tebrik Penceresi, Sürekli Konfeti & Kutlama Sesi
// =========================================================================

(function () {
  const overlay = document.getElementById("endOverlay");
  const cCanvas = document.getElementById("confettiCanvas");
  const cCtx = cCanvas ? cCanvas.getContext("2d") : null;
  const celMessage = document.getElementById("celMessage");
  const endTitle = document.getElementById("endTitle");

  const COLORS = [
    "#fde047",
    "#f97316",
    "#ec4899",
    "#38bdf8",
    "#4ade80",
    "#a855f7",
    "#ffffff"
  ];

  let active = false;
  let pieces = [];
  let rafId = null;
  let lastTime = 0;
  let burstTimer = 0;
  let soundBurstsLeft = 0;

  function playCelebrationSound() {
    if (typeof AudioSys === "undefined" || AudioSys.muted) return;
    AudioSys.ensure();
    // Neşeli kutlama akoru + konfeti patlama sesi
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      setTimeout(() => AudioSys.tone(f, 0.16, "triangle", 0.08), i * 75);
    });
  }

  function playPopSound() {
    if (typeof AudioSys === "undefined" || AudioSys.muted || soundBurstsLeft <= 0) return;
    soundBurstsLeft--;
    AudioSys.tone(320, 0.06, "triangle", 0.04, 720);
  }

  function spawnBurst(originX, originY, count, spreadAngle, baseAngle) {
    if (!cCanvas) return;
    for (let i = 0; i < count; i++) {
      const angle = baseAngle + (Math.random() - 0.5) * spreadAngle;
      const speed = 170 + Math.random() * 270;
      pieces.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 4 + Math.floor(Math.random() * 5),
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 10,
        wobble: Math.random() * 10,
        life: 2.2 + Math.random() * 1.2,
        maxLife: 3.4
      });
    }
  }

  function triggerDoubleCannon() {
    if (!cCanvas) return;
    const w = cCanvas.width;
    const h = cCanvas.height;
    // Sol ve sağ alttan merkeze doğru konfeti patlamaları
    spawnBurst(24, h - 24, 24, 0.9, -Math.PI * 0.32);
    spawnBurst(w - 24, h - 24, 24, 0.9, -Math.PI * 0.68);
    // Üst ortadan hafif serpme
    spawnBurst(w / 2, 18, 16, Math.PI * 0.8, Math.PI * 0.5);
    playPopSound();
  }

  function tick(ts) {
    if (!active || !cCtx || !cCanvas) return;

    const dt = Math.min(0.05, (ts - lastTime) / 1000);
    lastTime = ts;

    burstTimer -= dt;
    if (burstTimer <= 0) {
      burstTimer = 0.72; // Pencere kapanana kadar sürekli konfeti patlar
      triggerDoubleCannon();
    }

    cCtx.clearRect(0, 0, cCanvas.width, cCanvas.height);

    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      p.life -= dt;
      if (p.life <= 0 || p.y > cCanvas.height + 20) {
        pieces.splice(i, 1);
        continue;
      }

      p.vy += 320 * dt; // Yerçekimi
      p.vx *= 0.985;    // Hava sürtünmesi
      p.wobble += dt * 8;
      p.x += (p.vx + Math.sin(p.wobble) * 28) * dt;
      p.y += p.vy * dt;
      p.rot += p.rotSpeed * dt;

      const alpha = Math.min(1, p.life / 0.6);
      cCtx.save();
      cCtx.globalAlpha = alpha;
      cCtx.translate(Math.round(p.x), Math.round(p.y));
      cCtx.rotate(p.rot);
      cCtx.fillStyle = p.color;
      cCtx.fillRect(-p.size / 2, -p.size / 3, p.size, Math.max(3, p.size * 0.65));
      cCtx.restore();
    }

    rafId = requestAnimationFrame(tick);
  }

  function openCelebration() {
    if (active) return;
    active = true;
    pieces = [];
    burstTimer = 0.72;
    soundBurstsLeft = 3;

    const finalScore = typeof state !== "undefined" && state ? state.score : 0;
    if (endTitle) endTitle.textContent = "TEBRİKLER!";
    if (celMessage) {
      celMessage.innerHTML = `Tebrikler, <b>${finalScore} Puan</b> kazandınız!`;
    }

    playCelebrationSound();
    triggerDoubleCannon();

    lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function closeCelebration() {
    active = false;
    pieces = [];
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (cCtx && cCanvas) {
      cCtx.clearRect(0, 0, cCanvas.width, cCanvas.height);
    }
  }

  window.closeCelebrationWindow = function () {
    if (overlay) overlay.classList.add("hidden");
    const startOv = document.getElementById("startOverlay");
    if (startOv) startOv.classList.remove("hidden");
    closeCelebration();
  };

  // #endOverlay açılıp kapandıkça konfetiyi otomatik başlat / durdur
  if (overlay) {
    const obs = new MutationObserver(() => {
      const isOpen = !overlay.classList.contains("hidden");
      if (isOpen) openCelebration();
      else closeCelebration();
    });
    obs.observe(overlay, { attributes: true, attributeFilter: ["class"] });
  }
})();