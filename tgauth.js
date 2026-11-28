/**
 * tgauth.js — Telegram Mini App initData imzosini tekshirish
 *
 * Telegram har initData ni bot tokeni bilan HMAC-SHA256 imzolaydi.
 * Server o'sha imzoni qayta hisoblab solishtiradi.
 * Imzo to'g'ri bo'lsa — so'rov haqiqatan o'sha foydalanuvchidan.
 *
 * Rejim: SOFT (o'tish davri) — imzo bo'lsa tekshiradi, yo'q bo'lsa o'tkazadi.
 *        HARD — imzosiz so'rov rad etiladi.
 * .env:  TG_AUTH_MODE=soft | hard   (sukut: soft)
 */
const crypto = require('crypto');

const BOT_TOKEN = process.env.MIJOZ_BOT_TOKEN;
const MODE = (process.env.TG_AUTH_MODE || 'soft').toLowerCase();

// Telegram "WebAppData" kaliti
let secretKey = null;
if (BOT_TOKEN) {
  secretKey = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
}

/**
 * initData string'ini tekshiradi.
 * @returns {number|null} — imzo to'g'ri bo'lsa foydalanuvchi ID si, aks holda null
 */
function verify(initData) {
  if (!initData || !secretKey) return null;
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return null;
    params.delete('hash');

    // qolgan maydonlarni alifbo tartibida yig'ish
    const dataCheck = [...params.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');

    const calc = crypto.createHmac('sha256', secretKey).update(dataCheck).digest('hex');
    if (calc !== hash) return null;

    // eskirganini tekshirish (24 soat)
    const authDate = Number(params.get('auth_date') || 0);
    if (authDate && (Date.now() / 1000 - authDate) > 86400) return null;

    const user = JSON.parse(params.get('user') || '{}');
    return user.id || null;
  } catch {
    return null;
  }
}

/**
 * Express middleware. So'rovdan initData ni oladi (sarlavha yoki tana yoki query),
 * tekshiradi va req.tgUserId ga haqiqiy ID ni qo'yadi.
 */
function middleware(req, res, next) {
  const initData =
    req.get('X-Telegram-InitData') ||
    req.body?._initData ||
    req.query._initData ||
    '';

  const id = verify(initData);
  req.tgUserId = id;          // null yoki haqiqiy ID

  // Ommaviy yo'llar — imzo shart emas (mahsulot, kategoriya, qidiruv, rasm)
  const PUBLIC = ['/products', '/categories', '/search', '/photo'];
  const isPublic = PUBLIC.some(p => req.path === p || req.path.startsWith(p + '/'));

  if (MODE === 'hard' && !id && !isPublic) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

/**
 * URL/tanadagi :tg ni imzodagi ID bilan solishtiradi.
 * Imzo bor va boshqa ID so'ralsa — rad.
 * Imzo yo'q (soft) — so'ralgan ID ni ishonib ishlatadi (o'tish davri).
 */
function ownId(req, requested) {
  if (req.tgUserId) return req.tgUserId;      // imzo bor — faqat o'ziniki
  if (MODE === 'hard') return null;
  return requested;                            // soft — eski xatti-harakat
}

module.exports = { verify, middleware, ownId, MODE };
