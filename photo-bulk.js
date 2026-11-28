/**
 * photo-bulk.js — bitta rasmni o'xshash mahsulotlarning hammasiga qo'llash
 *
 * Mantiq: "Lays paprika 70gr" -> kalit so'zlar [lays, paprika]
 *         -> shu so'zlar bor, rasmi yo'q barcha mahsulotlar topiladi
 *         -> admin ro'yxatni ko'rib tasdiqlaydi
 */
const { Markup } = require('telegraf');
const pool = require('./db');

// o'lcham, qadoq va umumiy so'zlar — kalit so'z sifatida hisobga olinmaydi
const STOP = new Set([
  'gr','g','гр','г','kg','кг','ml','мл','l','л','sht','шт','dona','дона','pcs',
  'пэт','бутилка','банка','пакет','қути','қадоқ','упак','кор','box',
  'таъми','таъмли','вкус','вкусом','со','с','и','va','ва','bilan','билан',
  'нав','sort','сорт','new','yangi','нов'
]);

/** Nomdan kalit so'zlarni ajratadi */
function keyTokens(name) {
  return String(name).toLowerCase()
    .replace(/[«»"'`()\[\],.;:!?№#*\/\\|+-]/g, ' ')
    .replace(/\d+[.,]?\d*\s*(гр|г|kg|кг|ml|мл|l|л|шт|dona|дона|gr|g|%)\b/gi, ' ')
    .replace(/\b\d+[.,]?\d*\b/g, ' ')
    .split(/\s+/)
    .filter(t => t.length > 2 && !STOP.has(t))
    .slice(0, 3);
}

/** Shu kalit so'zlarga mos, rasmi yo'q mahsulotlar */
async function findSimilar(productId) {
  const p = await pool.query('SELECT name FROM products WHERE id = $1', [productId]);
  if (!p.rows.length) return { tokens: [], rows: [] };

  const toks = keyTokens(p.rows[0].name);
  if (toks.length < 1) return { tokens: [], rows: [] };

  const cond = toks.map((_, i) => `name ILIKE $${i + 2}`).join(' AND ');
  const args = [productId, ...toks.map(t => `%${t}%`)];

  const r = await pool.query(
    `SELECT id, name FROM products
     WHERE id <> $1 AND is_active = true AND photo_id IS NULL AND ${cond}
     ORDER BY name LIMIT 60`, args);

  return { tokens: toks, rows: r.rows };
}

/** Rasm saqlangandan keyin taklif ko'rsatadi */
async function offerBulk(ctx, productId, fileId) {
  const { tokens, rows } = await findSimilar(productId);
  if (!rows.length) return;

  const shown = rows.slice(0, 12);
  let t = `🔁 Shu rasmni yana ${rows.length} ta o'xshash mahsulotga qo'llash mumkin\n`;
  t += `🔑 Kalit: ${tokens.join(' + ')}\n\n`;
  shown.forEach(r => { t += `• ${r.name}\n`; });
  if (rows.length > shown.length) t += `… va yana ${rows.length - shown.length} ta\n`;

  await ctx.reply(t, Markup.inlineKeyboard([
    [Markup.button.callback(`✅ Hammasiga qo'llash (${rows.length})`, `bulk_${productId}`)],
    [Markup.button.callback('✖️ Kerak emas', 'bulk_no')]
  ]));
}

function register(bot) {
  bot.action(/^bulk_(\d+)$/, async (ctx) => {
    const srcId = +ctx.match[1];
    try {
      const src = await pool.query('SELECT photo_id, name FROM products WHERE id = $1', [srcId]);
      if (!src.rows.length || !src.rows[0].photo_id) return ctx.answerCbQuery('Rasm topilmadi');

      const { rows } = await findSimilar(srcId);
      if (!rows.length) return ctx.answerCbQuery('Qo\'llaydigan mahsulot qolmadi');

      const ids = rows.map(r => r.id);
      await pool.query(
        'UPDATE products SET photo_id = $1 WHERE id = ANY($2::int[])',
        [src.rows[0].photo_id, ids]);

      await ctx.answerCbQuery(`✅ ${ids.length} ta mahsulotga qo'llandi`);
      await ctx.editMessageText(
        `✅ Rasm ${ids.length} ta mahsulotga qo'llandi\n\n🔍 Keyingi mahsulot nomini yozing:`);
    } catch (e) {
      console.error('[photo-bulk]', e.message);
      try { await ctx.answerCbQuery('Xato: ' + e.message); } catch {}
    }
  });

  bot.action('bulk_no', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      await ctx.editMessageText('✖️ O\'tkazib yuborildi.\n\n🔍 Keyingi mahsulot nomini yozing:');
    } catch {}
  });
}

module.exports = { offerBulk, register, findSimilar };
