require('dotenv').config();
const { Telegraf, Markup } = require('telegraf');
const pool = require('./db');

const bot      = new Telegraf(process.env.KURYER_BOT_TOKEN);
const mijozBot = new Telegraf(process.env.MIJOZ_BOT_TOKEN);
const adminBot = new Telegraf(process.env.ADMIN_BOT_TOKEN);

const money = n => Number(n).toLocaleString('ru-RU');
const reg = {};   // ro'yxatdan o'tish bosqichlari

/* ---------- KURYER HOLATI ---------- */
async function getCourier(tgId) {
  const r = await pool.query('SELECT * FROM couriers WHERE telegram_id = $1', [tgId]);
  return r.rows[0] || null;
}

function menu(c) {
  const shift = c.on_shift
    ? ['🔴 Smenani yopish']
    : ['🟢 Smenani ochish'];
  if (!c.on_shift) return Markup.keyboard([shift]).resize();
  return Markup.keyboard([
    ['🆕 Yangi buyurtmalar'],
    ['📋 Mening buyurtmalarim', '✅ Yetkazilganlar'],
    shift
  ]).resize();
}

async function showMenu(ctx, c, text) {
  const head = c.on_shift
    ? `🟢 Smena ochiq  ·  ${c.code || '—'}`
    : `🔴 Smena yopiq  ·  ${c.code || '—'}`;
  await ctx.reply(text ? `${head}\n\n${text}` : head, menu(c));
}

/* ---------- /start ---------- */
require('./auth').guardCourier(bot);

bot.start(async (ctx) => {
  const tgId = ctx.chat.id;
  const c = await getCourier(tgId);

  if (!c) {
    reg[tgId] = { step: 'name' };
    return ctx.reply(
      '👋 Salom!\n\nKuryer sifatida ro\'yxatdan o\'tish uchun ism-familiyangizni yozing:',
      Markup.removeKeyboard()
    );
  }
  if (!c.approved) {
    return ctx.reply('⏳ Arizangiz ko\'rib chiqilmoqda.\nAdmin tasdiqlagach xabar beramiz.',
      Markup.removeKeyboard());
  }
  await showMenu(ctx, c, `Xush kelibsiz, ${c.name}!`);
});

/* ---------- SMENA ---------- */
bot.hears('🟢 Smenani ochish', async (ctx) => {
  const c = await getCourier(ctx.chat.id);
  if (!c || !c.approved) return;
  await pool.query('UPDATE couriers SET on_shift = true WHERE id = $1', [c.id]);
  await pool.query('INSERT INTO courier_shifts (courier_id) VALUES ($1)', [c.id]);
  c.on_shift = true;
  await showMenu(ctx, c, '✅ Smena ochildi — endi buyurtmalar sizga keladi.');

  const admins = await pool.query('SELECT telegram_id FROM admins');
  for (const a of admins.rows) {
    try { await adminBot.telegram.sendMessage(a.telegram_id,
      `🟢 ${c.code || ''} ${c.name} smenani ochdi`); } catch {}
  }
});

bot.hears('🔴 Smenani yopish', async (ctx) => {
  const c = await getCourier(ctx.chat.id);
  if (!c || !c.approved) return;

  const act = await pool.query(`
    SELECT COUNT(*) AS n FROM orders
    WHERE delivery_status = 'yetkazilmoqda' AND courier_id = $1`, [c.id]);
  if (Number(act.rows[0].n) > 0) {
    return ctx.reply(`⚠️ Sizda ${act.rows[0].n} ta yakunlanmagan buyurtma bor.\nAvval ularni yetkazing.`);
  }

  await pool.query('UPDATE couriers SET on_shift = false WHERE id = $1', [c.id]);
  await pool.query(`UPDATE courier_shifts SET ended_at = NOW()
                    WHERE courier_id = $1 AND ended_at IS NULL`, [c.id]);
  c.on_shift = false;
  await showMenu(ctx, c, '🔴 Smena yopildi. Rahmat!');

  const admins = await pool.query('SELECT telegram_id FROM admins');
  for (const a of admins.rows) {
    try { await adminBot.telegram.sendMessage(a.telegram_id,
      `🔴 ${c.code || ''} ${c.name} smenani yopdi`); } catch {}
  }
});

/* ---------- BUYURTMALAR ---------- */
bot.hears('🆕 Yangi buyurtmalar', async (ctx) => {
  const c = await getCourier(ctx.chat.id);
  if (!c || !c.approved) return;
  if (!c.on_shift) return ctx.reply('🔴 Avval smenani oching.');

  const r = await pool.query(`
    SELECT o.id, cl.name, cl.phone, o.total_amount, o.delivery_fee,
           o.delivery_address, o.payment_method
    FROM orders o JOIN clients cl ON cl.id = o.client_id
    WHERE o.delivery_status = 'yangi'
    ORDER BY o.created_at`);
  if (!r.rows.length) return ctx.reply('✅ Yangi buyurtma yo\'q.');

  for (const o of r.rows) {
    const tot = Number(o.total_amount) + Number(o.delivery_fee || 0);
    await ctx.reply(
      `🆕 #${o.id}\n👤 ${o.name}\n📞 ${o.phone || '—'}\n📍 ${o.delivery_address || '—'}\n` +
      `💵 ${money(tot)} so'm  ·  ${o.payment_method}`,
      Markup.inlineKeyboard([[Markup.button.callback('🚗 Men olaman', `take_${o.id}`)]])
    );
  }
});

bot.hears('📋 Mening buyurtmalarim', async (ctx) => {
  const c = await getCourier(ctx.chat.id);
  if (!c || !c.approved) return;

  const r = await pool.query(`
    SELECT o.id, cl.name, cl.phone, o.total_amount, o.delivery_fee,
           o.delivery_address, o.delivery_lat, o.delivery_lon
    FROM orders o JOIN clients cl ON cl.id = o.client_id
    WHERE o.delivery_status = 'yetkazilmoqda' AND o.courier_id = $1
    ORDER BY o.created_at`, [c.id]);
  if (!r.rows.length) return ctx.reply('Faol buyurtma yo\'q.');

  for (const o of r.rows) {
    const tot = Number(o.total_amount) + Number(o.delivery_fee || 0);
    await ctx.reply(
      `🚗 #${o.id}\n👤 ${o.name}\n📞 ${o.phone || '—'}\n📍 ${o.delivery_address || '—'}\n` +
      `💵 ${money(tot)} so'm`,
      Markup.inlineKeyboard([[Markup.button.callback('🏁 Yetkazib berdim', `done_${o.id}`)]])
    );
    if (o.delivery_lat) await ctx.replyWithLocation(o.delivery_lat, o.delivery_lon);
  }
});

bot.hears('✅ Yetkazilganlar', async (ctx) => {
  const c = await getCourier(ctx.chat.id);
  if (!c || !c.approved) return;

  const r = await pool.query(`
    SELECT o.id, cl.name, o.total_amount, o.delivery_fee, o.delivered_at
    FROM orders o JOIN clients cl ON cl.id = o.client_id
    WHERE o.delivery_status = 'yetkazildi' AND o.courier_id = $1
      AND DATE(o.delivered_at) = CURRENT_DATE
    ORDER BY o.delivered_at DESC`, [c.id]);
  if (!r.rows.length) return ctx.reply('Bugun yetkazilgan buyurtma yo\'q.');

  let t = '✅ Bugun yetkazilganlar:\n\n', sum = 0;
  r.rows.forEach((o, i) => {
    const v = Number(o.total_amount) + Number(o.delivery_fee || 0);
    sum += v;
    t += `${i + 1}. #${o.id} — ${o.name} — ${money(v)} so'm\n`;
  });
  t += `\n📦 Jami: ${r.rows.length} ta  ·  ${money(sum)} so'm`;
  await ctx.reply(t);
});

/* ---------- INLINE ---------- */
bot.action(/^take_(\d+)$/, async (ctx) => {
  const id = +ctx.match[1];
  const c = await getCourier(ctx.chat.id);
  if (!c || !c.approved) return ctx.answerCbQuery('Ruxsat yo\'q');
  if (!c.on_shift) return ctx.answerCbQuery('Smena yopiq', { show_alert: true });

  const r = await pool.query(
    `UPDATE orders SET delivery_status='yetkazilmoqda', courier_id=$1
     WHERE id=$2 AND delivery_status='yangi' RETURNING id`, [c.id, id]);
  if (!r.rows.length) return ctx.answerCbQuery('Boshqa kuryer olib ulgurdi', { show_alert: true });

  const o = await pool.query(
    `SELECT cl.telegram_id FROM orders o JOIN clients cl ON cl.id=o.client_id WHERE o.id=$1`, [id]);
  if (o.rows[0]?.telegram_id) {
    try { await mijozBot.telegram.sendMessage(o.rows[0].telegram_id,
      `🚗 Buyurtmangiz yo'lda!\n📋 #${id}`); } catch {}
  }
  await ctx.answerCbQuery('✅ Sizniki');
  await ctx.editMessageReplyMarkup({ inline_keyboard: [[
    { text: '🏁 Yetkazib berdim', callback_data: `done_${id}` }]] });
});

bot.action(/^done_(\d+)$/, async (ctx) => {
  const id = +ctx.match[1];
  const c = await getCourier(ctx.chat.id);
  if (!c || !c.approved) return ctx.answerCbQuery('Ruxsat yo\'q');

  await pool.query(
    `UPDATE orders SET delivery_status='yetkazildi', delivered_at=NOW(),
                       courier_id=COALESCE(courier_id,$1) WHERE id=$2`, [c.id, id]);

  let cbMsg = '';
  try {
    const r = await require('./cashback').accrue(id);
    if (r) cbMsg = `\n\n🎁 Bonus: +${r.bonus.toLocaleString('ru-RU')} so'm\n💳 Balans: ${r.balance.toLocaleString('ru-RU')} so'm`;
  } catch (e) { console.error('cashback accrue:', e.message); }

  const o = await pool.query(
    `SELECT cl.telegram_id FROM orders o JOIN clients cl ON cl.id=o.client_id WHERE o.id=$1`, [id]);
  if (o.rows[0]?.telegram_id) {
    try { await mijozBot.telegram.sendMessage(o.rows[0].telegram_id,
      `✅ Buyurtmangiz yetkazildi!\n📋 #${id}\nXarid uchun rahmat! 🙏` + cbMsg); } catch {}
  }
  const admins = await pool.query('SELECT telegram_id FROM admins');
  for (const a of admins.rows) {
    try { await adminBot.telegram.sendMessage(a.telegram_id,
      `🏁 #${id} yetkazildi — ${c.code || ''} ${c.name}`); } catch {}
  }
  await ctx.answerCbQuery('✅ Yetkazildi');
  await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
});

/* ---------- RO'YXATDAN O'TISH (oxirida bo'lishi shart) ---------- */
bot.on('contact', async (ctx) => {
  const tgId = ctx.chat.id, st = reg[tgId];
  if (!st || st.step !== 'phone') return;
  st.phone = ctx.message.contact.phone_number;
  await finishReg(ctx, st);
});

bot.on('text', async (ctx, next) => {
  const tgId = ctx.chat.id, st = reg[tgId];
  if (!st) return next();
  const txt = ctx.message.text.trim();

  if (st.step === 'name') {
    if (txt.length < 3) return ctx.reply('Ism juda qisqa. Qaytadan yozing:');
    st.name = txt; st.step = 'phone';
    return ctx.reply('📞 Telefon raqamingizni yuboring:',
      Markup.keyboard([[Markup.button.contactRequest('📞 Raqamimni yuborish')]])
        .resize().oneTime());
  }
  if (st.step === 'phone') {
    if (!/[\d+]{9,13}/.test(txt)) return ctx.reply('Raqam noto\'g\'ri. Qaytadan:');
    st.phone = txt;
    await finishReg(ctx, st);
  }
});

async function finishReg(ctx, st) {
  const tgId = ctx.chat.id;
  await pool.query(
    `INSERT INTO couriers (telegram_id, name, phone, is_active, approved, on_shift)
     VALUES ($1,$2,$3,true,false,false)
     ON CONFLICT (telegram_id) DO UPDATE SET name=$2, phone=$3`,
    [tgId, st.name, st.phone]);
  delete reg[tgId];

  await ctx.reply('✅ Ariza yuborildi.\n⏳ Admin tasdiqlashini kuting.',
    Markup.removeKeyboard());

  const admins = await pool.query('SELECT telegram_id FROM admins');
  for (const a of admins.rows) {
    try {
      await adminBot.telegram.sendMessage(a.telegram_id,
        `👤 Yangi kuryer arizasi\n\nIsm: ${st.name}\nTel: ${st.phone}\nID: ${tgId}`,
        { reply_markup: { inline_keyboard: [[
            { text: '✅ Tasdiqlash', callback_data: `cok_${tgId}` },
            { text: '❌ Rad etish',  callback_data: `cno_${tgId}` }
        ]] } });
    } catch {}
  }
}

bot.catch((err, ctx) => console.error('[KURYER-BOT]', ctx.updateType, err.message));

require('./chat-courier').register(bot);

module.exports = bot;
console.log('✅ Kuryer boti ishga tushdi!');
