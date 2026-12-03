// Sunucu belleğinde koleksiyon şemalarını önbelleğe al (hız & ölçeklenme için)
const schemaCache = globalThis.__qbSchemaCache || (globalThis.__qbSchemaCache = new Map());

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function encodePathSegments(str) {
  return String(str)
    .split("/")
    .map((s) => encodeURIComponent(s.trim()))
    .join("/");
}

async function getAvatarSchema(avatarId) {
  const cached = schemaCache.get(avatarId);
  if (cached && Date.now() - cached.ts < 1000 * 60 * 60 * 12) {
    return cached.data;
  }

  const res = await fetch(
    `https://mixyero.online/game_avatar.php?id=${encodeURIComponent(avatarId)}`,
    {
      headers: {
        "Accept": "application/json, text/plain, */*",
        "Origin": "https://mixyero.online",
        "Referer": "https://mixyero.online/",
        "User-Agent": BROWSER_UA
      }
    }
  );

  if (!res.ok) return null;
  const data = await res.json();
  if (data) {
    schemaCache.set(avatarId, { ts: Date.now(), data });
  }
  return data;
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  // Başarılı cevapları Vercel CDN'de 5 dakika önbelleğe al (binlerce oyuncu için hız)
  res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const username = String((req.query && req.query.username) || "").trim();
  if (!username || username.length > 32) {
    return res.status(400).json({ ok: false, error: "Geçerli bir Pixels kullanıcı adı gir." });
  }

  try {
    const playerRes = await fetch("https://mixyero.online/playerpage.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "en-US,en;q=0.9",
        "Origin": "https://mixyero.online",
        "Referer": "https://mixyero.online/",
        "User-Agent": BROWSER_UA
      },
      body: JSON.stringify({ searchTerm: username, skipOnchain: true })
    });

    if (!playerRes.ok) {
      return res.status(502).json({
        ok: false,
        error: `Oyuncu verisi alınamadı (HTTP ${playerRes.status})`
      });
    }

    const playerJson = await playerRes.json();
    if (!playerJson || !playerJson.found || !playerJson.playerData) {
      return res.status(404).json({ ok: false, error: `"${username}" kullanıcısı bulunamadı.` });
    }

    const pData = playerJson.playerData;
    const metaKeys = new Set([
      "avatarId", "tokenId", "symbol", "nft", "image", "name", "chain", "background"
    ]);

    let avatarId = "players_v2";
    let rawPieces = {};
    let avatarName = "Pixels Avatar";

    if (pData.currentAvatar && pData.currentAvatar.id) {
      const cPieces = pData.currentAvatar.pieces || {};
      const hasUsable = Object.keys(cPieces).some(
        (k) => !metaKeys.has(k) && cPieces[k] && cPieces[k] !== "undefined" && cPieces[k] !== "none"
      );
      if (hasUsable || cPieces.tokenId || pData.currentAvatar.tokenId) {
        avatarId = pData.currentAvatar.id;
        rawPieces = cPieces;
        avatarName = cPieces.name || pData.currentAvatar.id;
      } else if (pData.playerAvatar) {
        avatarId = pData.playerAvatarId || "players_v2";
        rawPieces = pData.playerAvatar;
      }
    } else if (pData.playerAvatar) {
      avatarId = pData.playerAvatarId || "players_v2";
      rawPieces = pData.playerAvatar;
    }

    // Düz attribute sözlüğü oluştur (hem düz string hem iç içe obje desteği)
    const flatAttrs = {};
    for (const [k, rawVal] of Object.entries(rawPieces)) {
      let val = rawVal;
      if (val && typeof val === "object") {
        val = val[k] || Object.values(val).find((v) => typeof v === "string");
      }
      if (val === undefined || val === null) continue;
      const str = String(val).trim();
      if (!str || str === "undefined" || str === "none" || str === "null" || str === "false") {
        continue;
      }
      flatAttrs[k] = str;
    }

    if (!flatAttrs.tokenId && pData.currentAvatar && pData.currentAvatar.tokenId) {
      flatAttrs.tokenId = String(pData.currentAvatar.tokenId);
    }

    const schema = await getAvatarSchema(avatarId);
    const schemaPieces =
      schema && Array.isArray(schema.pieces) && schema.pieces.length > 0
        ? schema.pieces
        : Object.keys(flatAttrs)
            .filter((k) => !metaKeys.has(k))
            .map((k) => ({ id: k }));

    const layers = [];
    const baseCdn = `https://pixelscdn.xyz/game/avatars/${encodeURIComponent(avatarId)}`;

    for (const piece of schemaPieces) {
      const pieceId = piece.id;
      if (!pieceId || metaKeys.has(pieceId)) continue;

      // 1) url.override şablonlu parçalar (pixelweirdos /full/{tokenId}.png, players_v2 mouth/nose vb.)
      if (piece.url && Array.isArray(piece.url.override)) {
        let relPath = "";
        let valid = true;

        for (const seg of piece.url.override) {
          if (typeof seg.text === "string") {
            relPath += seg.text;
          } else if (seg.attribute) {
            const attrVal = flatAttrs[seg.attribute];
            if (!attrVal) {
              valid = false;
              break;
            }
            relPath += encodePathSegments(attrVal);
          }
        }

        if (valid && relPath) {
          const normalized = relPath.startsWith("/") ? relPath : "/" + relPath;
          layers.push(`${baseCdn}${normalized}`);
        }
        continue;
      }

      // 2) Standart katmanlı parçalar (genju, players_v2 body/eyes/hair/outfit vb.)
      let attrName = pieceId;
      if (!flatAttrs[attrName] && Array.isArray(piece.attributes) && piece.attributes[0]) {
        attrName = piece.attributes[0].id;
      }
      const val = flatAttrs[attrName];
      if (!val) continue;

      layers.push(`${baseCdn}/${encodeURIComponent(pieceId)}/${encodePathSegments(val)}.png`);
    }

    if (layers.length === 0) {
      return res.status(404).json({ ok: false, error: "Bu kullanıcı için avatar katmanı bulunamadı." });
    }

    const fw = (schema && schema.sprite && schema.sprite.size && schema.sprite.size.width) || 47;
    const fh = (schema && schema.sprite && schema.sprite.size && schema.sprite.size.height) || 64;
    const frames = (schema && schema.sprite && schema.sprite.frames) || 24;

    const anims = (schema && schema.animations) || {};
    const idleAnim = anims.idle || { start: 0, end: 7, frameRate: 8 };
    const walkAnim = anims.walk || { start: 8, end: 15, frameRate: 6 };

    return res.status(200).json({
      ok: true,
      username: pData.username || username,
      avatarId,
      avatarName,
      frameWidth: fw,
      frameHeight: fh,
      frames,
      animations: {
        idle: {
          start: Number(idleAnim.start ?? 0),
          end: Number(idleAnim.end ?? 7),
          frameRate: Number(idleAnim.frameRate ?? 8)
        },
        walk: {
          start: Number(walkAnim.start ?? 8),
          end: Number(walkAnim.end ?? 15),
          frameRate: Number(walkAnim.frameRate ?? 6)
        }
      },
      layers
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: "Sunucu hatası: " + err.message });
  }
};