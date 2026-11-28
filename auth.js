/**
 * auth.js — botlar uchun ruxsat nazorati
 *
 * ADMIN:  faqat .env dagi ADMIN_CHAT_ID ro'yxatidagilar
 * KURYER: faqat admin tasdiqlaganlar (approved = true)
 * MIJOZ:  hamma uchun ochiq (nazorat shart emas)
 */
const pool = require('./db');

const ADMIN_IDS = String(process.env.ADMIN_CHAT_ID || '')
  .split(',').map(s => s.trim()).filter(Boolean);

function isAdminId(id) {
  return ADMIN_IDS.includes(String(id));
}

/** Admin botga himoya o'rnatadi — barcha handlerlardan OLDIN chaqirilsin */
function guardAdmin(bot) {
  if (!ADMIN_IDS.length) {
    console.warn('⚠️  ADMIN_CHAT_ID .env da bo\'sh — admin bot HIMOYASIZ!');
    return;
  }

  bot.use(async (ctx, next) => {
    const id = ctx.chat?.id ?? ctx.from?.id;
    if (isAdminId(id)) return next();

    // ruxsatsiz urinish
    const who = ctx.from || {};
    console.warn(`[RUXSATSIZ] admin-bot: ${id} (@${who.username || '—'} ${who.first_name || ''})`);

    try {
      if (ctx.callbackQuery) await ctx.answerCbQuery('Ruxsat yo\'q');
      else await ctx.reply('⛔️ Sizda bu botdan foydalanish huquqi yo\'q.');
    } catch {}

    // mavjud adminlarga ogohlantirish
    try {
      const { Telegraf } = require('telegraf');
      const b = new Telegraf(process.env.ADMIN_BOT_TOKEN);
      for (const a of ADMIN_IDS) {
        if (String(a) === String(id)) continue;
        await b.telegram.sendMessage(a,
          `⚠️ Ruxsatsiz kirish urinishi\n\n` +
          `ID: ${id}\n` +
          `Ism: ${who.first_name || '—'} ${who.last_name || ''}\n` +
          `Username: @${who.username || '—'}\n\n` +
          `Agar bu tanish odam bo'lsa, .env dagi ADMIN_CHAT_ID ga qo'shing.`);
      }
    } catch {}

    // next() chaqirilmaydi — zanjir shu yerda to'xtaydi
  });

  console.log(`🔒 Admin bot himoyalandi (${ADMIN_IDS.length} ta ruxsat)`);
}

/** Kuryer botiga himoya — tasdiqlanmaganlar faqat /start qila oladi */
function guardCourier(bot) {
  bot.use(async (ctx, next) => {
    const id = ctx.chat?.id ?? ctx.from?.id;

    // /start va ro'yxatdan o'tish har doim ochiq
    const txt = ctx.message?.text || '';
    if (txt.startsWith('/start')) return next();

    const r = await pool.query(
      'SELECT approved FROM couriers WHERE telegram_id = $1', [id]);

    // hali ro'yxatdan o'tmagan -> ro'yxatdan o'tish oqimiga ruxsat
    if (!r.rows.length) return next();

    if (r.rows[0].approved) return next();

    try {
      if (ctx.callbackQuery) await ctx.answerCbQuery('Tasdiqlanmagansiz');
      else await ctx.reply('⏳ Arizangiz hali tasdiqlanmagan.');
    } catch {}
  });

  console.log('🔒 Kuryer bot himoyalandi');
}

module.exports = { guardAdmin, guardCourier, isAdminId, ADMIN_IDS };
