// chat-relay.js — chat xabarини kuryer botiga va adminga yetkazadi
require('dotenv').config();
const { Telegraf } = require('telegraf');
const pool = require('./db');

const kuryerBot = new Telegraf(process.env.KURYER_BOT_TOKEN);
const adminBot  = new Telegraf(process.env.ADMIN_BOT_TOKEN);
const ADMIN_IDS = String(process.env.ADMIN_CHAT_ID||'').split(',').map(x=>x.trim()).filter(Boolean);

async function toCourierAndAdmin(orderId, sender, text) {
  // buyurtma + kuryer + mijoz ma'lumoti
  const r = await pool.query(
    `SELECT o.courier_id, cl.name AS mijoz_nom,
            cr.telegram_id AS kuryer_tg
     FROM orders o
     JOIN clients cl ON cl.id=o.client_id
     LEFT JOIN couriers cr ON cr.id=o.courier_id
     WHERE o.id=$1`, [orderId]);
  if (!r.rows.length) return;
  const { kuryer_tg, mijoz_nom } = r.rows[0];

  // kuryerга (agar qabul qilgan bo'lsa)
  if (sender === 'mijoz' && kuryer_tg) {
    try {
      await kuryerBot.telegram.sendMessage(kuryer_tg,
        `💬 #${orderId} — ${mijoz_nom}:\n${text}`,
        { reply_markup: { inline_keyboard: [[
          { text: '✍️ Javob yozish', callback_data: `chat_${orderId}` }
        ]] } });
    } catch(e) {}
  }

  // adminга nusxa
  const who = sender === 'mijoz' ? `👤 ${mijoz_nom}` : '🚗 Kuryer';
  for (const a of ADMIN_IDS) {
    try { await adminBot.telegram.sendMessage(a, `💬 #${orderId} ${who}:\n${text}`); } catch(e){}
  }
}

module.exports = { toCourierAndAdmin };
