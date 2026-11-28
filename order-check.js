/**
 * order-check.js — kuryer uchun mahsulot mavjudligini tekshirish ro'yxati
 *
 * Oqim:
 *   1. Buyurtma yaratiladi -> sendChecklist(orderId) kuryerlarga ro'yxat yuboradi
 *   2. Kuryer do'konda yo'q mahsulotlarni bosadi (toggle)
 *   3. "Yig'ildi" bosiladi -> summa qayta hisoblanadi, mijozga xabar ketadi
 */

require('dotenv').config();
const { Telegraf, Markup } = require('telegraf');
const pool = require('./db');

const kuryerBot = new Telegraf(process.env.KURYER_BOT_TOKEN);
const mijozBot  = new Telegraf(process.env.MIJOZ_BOT_TOKEN);
const adminBot  = new Telegraf(process.env.ADMIN_BOT_TOKEN);

const money = n => Number(n).toLocaleString('ru-RU');
const cut = (s, n) => String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s);

/** Buyurtma + mahsulotlarini bazadan oladi */
async function loadOrder(orderId) {
  const o = await pool.query(`
    SELECT o.*, c.name AS client_name, c.phone AS client_phone, c.telegram_id AS client_tg
    FROM orders o JOIN clients c ON c.id = o.client_id
    WHERE o.id = $1`, [orderId]);
  if (!o.rows.length) return null;

  const it = await pool.query(`
    SELECT oi.id, oi.product_id, oi.quantity, oi.price,
           COALESCE(oi.available, true) AS available, p.name
    FROM order_items oi JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = $1 ORDER BY oi.id`, [orderId]);

  return { order: o.rows[0], items: it.rows };
}

/** Xabar matni */
function buildText(order, items) {
  const yes = items.filter(i => i.available);
  const no  = items.filter(i => !i.available);
  const sum = yes.reduce((s, i) => s + Number(i.price) * i.quantity, 0);
  const fee = Number(order.delivery_fee || 0);

  let t = `🆕 Buyurtma #${order.id}\n\n`;
  t += `👤 ${order.client_name || '—'}\n`;
  t += `📞 ${order.client_phone || '—'}\n`;
  t += `📍 ${order.delivery_address || '—'}\n`;
  t += `💳 ${order.payment_method}\n\n`;
  t += `Do'konda yo'q mahsulotni bosing:\n\n`;
  if (no.length) t += `❌ Yo'q: ${no.length} ta\n`;
  t += `✅ Bor: ${yes.length} ta\n`;
  t += `💰 Mahsulot: ${money(sum)} so'm\n`;
  t += `🚗 Dostavka: ${money(fee)} so'm\n`;
  t += `💵 Jami: ${money(sum + fee)} so'm`;
  return t;
}

/** Tugmalar */
function buildKb(orderId, items) {
  const rows = items.map(i => [
    Markup.button.callback(
      `${i.available ? '✅' : '❌'} ${cut(i.name, 28)} × ${i.quantity}`,
      `chk_${orderId}_${i.id}`
    )
  ]);
  rows.push([Markup.button.callback('📦 Yig\'ildi — tasdiqlash', `fin_${orderId}`)]);
  return Markup.inlineKeyboard(rows);
}

/** Yangi buyurtma kelganda kuryerlarga yuborish */
async function sendChecklist(orderId) {
  const data = await loadOrder(orderId);
  if (!data) return;
  const { order, items } = data;
  if (!items.length) return;

  const couriers = await pool.query(
    'SELECT telegram_id FROM couriers WHERE is_active = true AND approved = true AND on_shift = true');

  for (const c of couriers.rows) {
    try {
      await kuryerBot.telegram.sendMessage(
        c.telegram_id, buildText(order, items), buildKb(orderId, items));
      if (order.delivery_lat) {
        await kuryerBot.telegram.sendLocation(
          c.telegram_id, order.delivery_lat, order.delivery_lon);
      }
    } catch (e) {
      console.error('[order-check] kuryerga yuborilmadi:', c.telegram_id, e.message);
    }
  }
}

/** Kuryer botiga handlerlarni ulash */
function register(bot) {

  // bitta mahsulotni bor/yo'q qilib belgilash
  bot.action(/^chk_(\d+)_(\d+)$/, async (ctx) => {
    const orderId = +ctx.match[1], itemId = +ctx.match[2];
    try {
      const cur = await pool.query(
        'SELECT COALESCE(available, true) AS a FROM order_items WHERE id = $1', [itemId]);
      if (!cur.rows.length) return ctx.answerCbQuery('Topilmadi');

      const next = !cur.rows[0].a;
      await pool.query('UPDATE order_items SET available = $1 WHERE id = $2', [next, itemId]);

      const data = await loadOrder(orderId);
      if (!data) return ctx.answerCbQuery('Buyurtma topilmadi');

      await ctx.answerCbQuery(next ? '✅ Bor' : '❌ Yo\'q');
      await ctx.editMessageText(buildText(data.order, data.items), buildKb(orderId, data.items));
    } catch (e) {
      if (String(e.message).includes('message is not modified')) return;
      console.error('[order-check] toggle:', e.message);
      try { await ctx.answerCbQuery('Xato'); } catch {}
    }
  });

  // yig'ildi — yakunlash
  bot.action(/^fin_(\d+)$/, async (ctx) => {
    const orderId = +ctx.match[1];
    try {
      const data = await loadOrder(orderId);
      if (!data) return ctx.answerCbQuery('Buyurtma topilmadi');
      const { order, items } = data;

      const yes = items.filter(i => i.available);
      const no  = items.filter(i => !i.available);

      if (!yes.length) {
        return ctx.answerCbQuery('Hech narsa qolmadi — buyurtmani bekor qiling', { show_alert: true });
      }

      const sum = yes.reduce((s, i) => s + Number(i.price) * i.quantity, 0);
      const fee = Number(order.delivery_fee || 0);

      // yo'q mahsulotlarning zaxirasini qaytaramiz
      for (const i of no) {
        await pool.query('UPDATE products SET stock = stock + $1 WHERE id = $2',
          [i.quantity, i.product_id]);
      }

      await pool.query(
        `UPDATE orders SET total_amount = $1, items_confirmed = true,
                           delivery_status = 'yetkazilmoqda'
         WHERE id = $2`, [sum, orderId]);

      // mijozga xabar
      if (order.client_tg && order.client_tg !== 0) {
        let m = `🚗 Buyurtmangiz yo'lda!\n📋 Buyurtma #${orderId}\n\n`;
        if (no.length) {
          m += `⚠️ Quyidagilar do'konda tugagan:\n`;
          no.forEach(i => { m += `   • ${i.name} × ${i.quantity}\n`; });
          m += `\nUlar hisobdan chiqarildi.\n\n`;
        }
        m += `💰 Mahsulot: ${money(sum)} so'm\n`;
        m += `🚗 Dostavka: ${money(fee)} so'm\n`;
        m += `💵 To'lov: ${money(sum + fee)} so'm`;
        try { await mijozBot.telegram.sendMessage(order.client_tg, m); } catch {}
      }

      // adminlarga xabar
      const admins = await pool.query('SELECT telegram_id FROM admins');
      let am = `📦 #${orderId} yig'ildi\n💵 ${money(sum + fee)} so'm`;
      if (no.length) am += `\n⚠️ Yo'q: ${no.map(i => i.name).join(', ')}`;
      for (const a of admins.rows) {
        try { await adminBot.telegram.sendMessage(a.telegram_id, am); } catch {}
      }

      await ctx.answerCbQuery('✅ Tasdiqlandi');
      await ctx.editMessageText(
        buildText(order, items) + `\n\n━━━━━━━━━━\n✅ YIG'ILDI — yetkazishga tayyor`,
        Markup.inlineKeyboard([[
          Markup.button.callback('🏁 Yetkazib berdim', `done_${orderId}`)
        ]])
      );
    } catch (e) {
      console.error('[order-check] finish:', e.message);
      try { await ctx.answerCbQuery('Xato: ' + e.message); } catch {}
    }
  });
}

module.exports = { sendChecklist, register };
