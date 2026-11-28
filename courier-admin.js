/**
 * courier-admin.js — admin botida kuryer arizalarini tasdiqlash
 * Ulash: admin-bot.js ichida bot.launch() dan oldin
 *        require('./courier-admin').register(bot);
 */
const { Telegraf } = require('telegraf');
const pool = require('./db');
const kuryerBot = new Telegraf(process.env.KURYER_BOT_TOKEN);

async function nextCode() {
  const r = await pool.query(
    `SELECT code FROM couriers WHERE code ~ '^K-[0-9]+$'
     ORDER BY CAST(SUBSTRING(code FROM 3) AS INTEGER) DESC LIMIT 1`);
  const n = r.rows.length ? parseInt(r.rows[0].code.slice(2)) + 1 : 1;
  return 'K-' + String(n).padStart(2, '0');
}

function register(bot) {

  bot.action(/^cok_(\d+)$/, async (ctx) => {
    const tgId = ctx.match[1];
    try {
      const c = await pool.query('SELECT * FROM couriers WHERE telegram_id=$1', [tgId]);
      if (!c.rows.length) return ctx.answerCbQuery('Topilmadi');
      if (c.rows[0].approved) return ctx.answerCbQuery('Allaqachon tasdiqlangan');

      const code = c.rows[0].code || await nextCode();
      await pool.query(
        'UPDATE couriers SET approved=true, is_active=true, code=$1 WHERE telegram_id=$2',
        [code, tgId]);

      try {
        await kuryerBot.telegram.sendMessage(tgId,
          `✅ Tasdiqlandingiz!\n\n🆔 Sizning ID: ${code}\n\n` +
          `Ishni boshlash uchun «🟢 Smenani ochish» tugmasini bosing.`,
          { reply_markup: { keyboard: [['🟢 Smenani ochish']], resize_keyboard: true } });
      } catch {}

      await ctx.answerCbQuery('✅ Tasdiqlandi');
      await ctx.editMessageText(
        ctx.callbackQuery.message.text + `\n\n✅ TASDIQLANDI — ${code}`);
    } catch (e) {
      console.error('[courier-admin] ok:', e.message);
      try { await ctx.answerCbQuery('Xato'); } catch {}
    }
  });

  bot.action(/^cno_(\d+)$/, async (ctx) => {
    const tgId = ctx.match[1];
    try {
      await pool.query(
        'UPDATE couriers SET approved=false, is_active=false, on_shift=false WHERE telegram_id=$1',
        [tgId]);
      try {
        await kuryerBot.telegram.sendMessage(tgId,
          '❌ Arizangiz rad etildi.\nSavollar bo\'lsa do\'kon ma\'muriyatiga murojaat qiling.');
      } catch {}
      await ctx.answerCbQuery('Rad etildi');
      await ctx.editMessageText(ctx.callbackQuery.message.text + '\n\n❌ RAD ETILDI');
    } catch (e) {
      console.error('[courier-admin] no:', e.message);
      try { await ctx.answerCbQuery('Xato'); } catch {}
    }
  });

  // 🚚 Kuryerlar ro'yxati
  bot.hears('🚚 Kuryerlar', async (ctx) => {
    const r = await pool.query(
      `SELECT code, name, phone, approved, on_shift FROM couriers ORDER BY code NULLS LAST, id`);
    if (!r.rows.length) return ctx.reply('Kuryer yo\'q.');
    let t = '🚚 Kuryerlar:\n\n';
    r.rows.forEach(c => {
      const st = !c.approved ? '⏳ kutilmoqda' : (c.on_shift ? '🟢 smenada' : '🔴 smena yopiq');
      t += `${c.code || '—'}  ${c.name}\n📞 ${c.phone || '—'}  ·  ${st}\n\n`;
    });
    await ctx.reply(t);
  });
}

module.exports = { register };
