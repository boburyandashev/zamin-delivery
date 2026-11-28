/**
 * photo-caption.js — rasmni izoh (caption) bilan yuborib, bir yo'la qo'llash
 *
 * Izoh formatlari:
 *   #14378 #14389 #14390     -> aniq ID lar (eng ishonchli)
 *   fanta -dyushes -anor     -> kalit so'z, minus bilan istisno
 *   fuse tea                 -> oddiy kalit so'z
 */
const { Markup } = require('telegraf');
const pool = require('./db');

const pending = new Map();      // token -> {fileId, ids, names}
let seq = 0;

const STOP = new Set(['gr','g','гр','г','kg','кг','ml','мл','l','л','sht','шт','dona','дона',
  'пэт','бутилка','банка','пакет','қути','таъми','таъмли','билан','учун','va','ва']);

function parseCaption(cap) {
  const raw = String(cap).trim();

  // 1) #ID ro'yxati
  const ids = [...raw.matchAll(/#(\d+)/g)].map(m => +m[1]);
  if (ids.length) return { mode: 'ids', ids };

  // 2) kalit so'z + istisnolar
  const inc = [], exc = [];
  raw.toLowerCase().split(/\s+/).forEach(t => {
    if (t.startsWith('-') && t.length > 2) exc.push(t.slice(1));
    else if (t.length > 1 && !STOP.has(t)) inc.push(t);
  });
  return { mode: 'words', inc, exc };
}

async function findProducts(p) {
  if (p.mode === 'ids') {
    const r = await pool.query(
      `SELECT id, name, photo_id FROM products WHERE id = ANY($1::int[]) ORDER BY name`, [p.ids]);
    return r.rows;
  }
  if (!p.inc.length) return [];
  const args = [];
  const inc = p.inc.map(t => { args.push('%' + t + '%'); return `name ILIKE $${args.length}`; }).join(' AND ');
  const exc = p.exc.map(t => { args.push('%' + t + '%'); return `name NOT ILIKE $${args.length}`; }).join(' AND ');
  const where = [inc, exc].filter(Boolean).join(' AND ');
  const r = await pool.query(
    `SELECT id, name, photo_id FROM products
     WHERE is_active = true AND ${where} ORDER BY name LIMIT 60`, args);
  return r.rows;
}

function register(bot) {

  bot.on('photo', async (ctx, next) => {
    const cap = ctx.message.caption;
    if (!cap || !cap.trim()) return next();          // izohsiz -> eski oqimga

    try {
      const photos = ctx.message.photo;
      const fileId = photos[photos.length - 1].file_id;

      const parsed = await parseCaption(cap);
      const rows = await findProducts(parsed);

      if (!rows.length) {
        return ctx.reply(`❌ Topilmadi: "${cap}"\n\nID bilan urinib ko'ring: #14378 #14389`);
      }

      const token = String(++seq);
      pending.set(token, { fileId, ids: rows.map(r => r.id) });
      setTimeout(() => pending.delete(token), 30 * 60 * 1000);

      const have = rows.filter(r => r.photo_id).length;
      let t = `📸 Topildi: ${rows.length} ta\n`;
      if (have) t += `⚠️ Ulardan ${have} tasida rasm bor — ustidan yoziladi\n`;
      t += `\n`;
      rows.slice(0, 20).forEach(r => { t += `${r.photo_id ? '📷' : '⬜'} ${r.id}  ${r.name}\n`; });
      if (rows.length > 20) t += `… va yana ${rows.length - 20} ta\n`;

      await ctx.reply(t, Markup.inlineKeyboard([
        [Markup.button.callback(`✅ Qo'llash (${rows.length})`, `cap_${token}`)],
        [Markup.button.callback('✖️ Bekor', `capno_${token}`)]
      ]));
    } catch (e) {
      console.error('[photo-caption]', e.message);
      await ctx.reply('Xato: ' + e.message);
    }
  });

  bot.action(/^cap_(\d+)$/, async (ctx) => {
    const d = pending.get(ctx.match[1]);
    if (!d) return ctx.answerCbQuery('Muddati tugadi, rasmni qayta yuboring', { show_alert: true });
    try {
      await pool.query('UPDATE products SET photo_id = $1 WHERE id = ANY($2::int[])',
        [d.fileId, d.ids]);
      pending.delete(ctx.match[1]);
      await ctx.answerCbQuery(`✅ ${d.ids.length} ta`);
      await ctx.editMessageText(`✅ Rasm ${d.ids.length} ta mahsulotga qo'llandi.\n\nKeyingi rasmni izoh bilan yuboring.`);
    } catch (e) {
      console.error('[photo-caption apply]', e.message);
      try { await ctx.answerCbQuery('Xato'); } catch {}
    }
  });

  bot.action(/^capno_(\d+)$/, async (ctx) => {
    pending.delete(ctx.match[1]);
    try { await ctx.answerCbQuery(); await ctx.editMessageText('✖️ Bekor qilindi.'); } catch {}
  });
}

module.exports = { register };
