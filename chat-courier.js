// chat-courier.js — kuryer bot tomoni: mijoz bilan yozishma
require('dotenv').config();
const { Markup } = require('telegraf');
const pool = require('./db');
const { Telegraf } = require('telegraf');
const mijozBot = new Telegraf(process.env.MIJOZ_BOT_TOKEN);
const adminBot = new Telegraf(process.env.ADMIN_BOT_TOKEN);
const ADMIN_IDS = String(process.env.ADMIN_CHAT_ID||'').split(',').map(x=>x.trim()).filter(Boolean);

const S = {};  // chatId -> {awaitOrderId}

function register(bot) {

  // "Javob yozish" tugmasi (mijoz xabaridan keyin keladi)
  bot.action(/^chat_(\d+)$/, async (ctx) => {
    const orderId = +ctx.match[1];
    S[ctx.chat.id] = { awaitOrderId: orderId };
    await ctx.answerCbQuery();
    await ctx.reply(`✍️ #${orderId} — mijozga javob yozing:`,
      Markup.keyboard([['❌ Bekor qilish']]).resize());
  });

  // Kuryer matn yozganda — agar javob kutilayotgan bo'lsa
  bot.on('text', async (ctx, next) => {
    const s = S[ctx.chat.id];
    if (!s || !s.awaitOrderId) return next();

    const text = ctx.message.text.trim();
    if (text === '❌ Bekor qilish') {
      delete S[ctx.chat.id];
      return ctx.reply('Bekor qilindi.', Markup.removeKeyboard());
    }
    if (text.length < 1) return;

    const orderId = s.awaitOrderId;
    // kuryer haqiqatan shu buyurtma egasimi
    const chk = await pool.query(
      `SELECT o.id, cl.telegram_id AS mijoz_tg, cl.name AS mijoz_nom
       FROM orders o JOIN clients cl ON cl.id=o.client_id
       JOIN couriers cr ON cr.id=o.courier_id
       WHERE o.id=$1 AND cr.telegram_id=$2`, [orderId, ctx.chat.id]);
    if (!chk.rows.length) {
      delete S[ctx.chat.id];
      return ctx.reply('Bu buyurtma sizга tegishli emas.');
    }

    // bazaga yozish
    await pool.query(
      `INSERT INTO chat_messages (order_id, sender, sender_id, text)
       VALUES ($1,'kuryer',$2,$3)`, [orderId, ctx.chat.id, text]);

    // mijozga xabar (bot push — Mini App polling ham ko'radi)
    const mijozTg = chk.rows[0].mijoz_tg;
    if (mijozTg && mijozTg !== 0) {
      try {
        await mijozBot.telegram.sendMessage(mijozTg,
          `💬 Kuryer (#${orderId}):\n${text}\n\n(Javob berish uchun ilovada chatni oching)`);
      } catch(e) {}
    }

    // adminga nusxa
    for (const a of ADMIN_IDS) {
      try { await adminBot.telegram.sendMessage(a, `💬 #${orderId} 🚗 Kuryer:\n${text}`); } catch(e){}
    }

    // kuryer sessiyasini davom ettiramiz — ketma-ket yoza olsin
    await ctx.reply('✅ Yuborildi. Yana yozishingiz yoki ❌ Bekor qilish mumkin.');
  });
}

module.exports = { register };
