/**
 * product-edit.js — mahsulot narxi va qoldig'ini o'zgartirish
 *
 * Oqim: "💰 Narx o'zgartirish" -> nom yozish -> mahsulot tanlash -> yangi narx
 */
const { Markup } = require('telegraf');
const pool = require('./db');

const S = {};            // chatId -> {step, productId, productName}
const money = n => Number(n).toLocaleString('ru-RU');

const MAIN = () => Markup.keyboard([
  ['📊 Statistika', '📋 Buyurtmalar'],
  ['📦 Mahsulotlar', '👥 Mijozlar'],
  ["➕ Mahsulot qo'shish", "📸 Rasm qo'shish"],
  ["💰 Narx o'zgartirish", '🚚 Kuryerlar'],
  ['📅 Haftalik hisobot']
]).resize();

function register(bot) {

  bot.hears("💰 Narx o'zgartirish", async (ctx) => {
    S[ctx.chat.id] = { step: 'search' };
    await ctx.reply('🔍 Mahsulot nomini yozing:',
      Markup.keyboard([['❌ Bekor qilish']]).resize());
  });

  // matn — faqat shu modul sessiyasi ochiq bo'lsa
  bot.on('text', async (ctx, next) => {
    const id = ctx.chat.id, s = S[id];
    if (!s) return next();

    const txt = ctx.message.text.trim();

    if (txt === '❌ Bekor qilish') {
      delete S[id];
      return ctx.reply('Bekor qilindi.', MAIN());
    }

    if (s.step === 'search') {
      const words = txt.toLowerCase().split(/\s+/).filter(w => w.length > 1);
      if (!words.length) return ctx.reply('Kamida 2 belgi yozing:');
      const args = [];
      const cond = words.map(w => { args.push('%' + w + '%'); return `name ILIKE $${args.length}`; }).join(' AND ');
      const r = await pool.query(
        `SELECT id, name, price, stock FROM products
         WHERE is_active = true AND ${cond} ORDER BY name LIMIT 10`, args);

      if (!r.rows.length) return ctx.reply('❌ Topilmadi. Boshqa nom bilan urinib ko\'ring:');

      for (const p of r.rows) {
        await ctx.reply(
          `${p.name}\n💰 ${money(p.price)} so'm  ·  📦 ${p.stock} dona`,
          Markup.inlineKeyboard([[
            Markup.button.callback('💰 Narx', `pe_price_${p.id}`),
            Markup.button.callback('📦 Qoldiq', `pe_stock_${p.id}`)
          ],[
            Markup.button.callback('✏️ Nom', `pe_name_${p.id}`),
            Markup.button.callback('🗑 O\'chirish', `pe_del_${p.id}`)
          ]]));
      }
      return;
    }

    if (s.step === 'price' || s.step === 'stock' || s.step === 'name') {
      const v = parseFloat(txt.replace(/\s/g, '').replace(',', '.'));
      if (isNaN(v) || v < 0) return ctx.reply('❌ Faqat musbat raqam kiriting:');

      if (s.step === 'name') {
        const newName = ctx.message.text.trim();
        if (newName.length < 2) return ctx.reply('Nom juda qisqa, qaytadan:');
        await pool.query('UPDATE products SET name=$1 WHERE id=$2', [newName, s.productId]);
        S[id] = { step: 'search' };
        return ctx.reply('✅ Nom o\'zgartirildi: ' + newName + '\n\n🔍 Keyingi mahsulot nomini yozing:');
      }
      const col = s.step === 'price' ? 'price' : 'stock';
      const val = s.step === 'price' ? v : Math.floor(v);
      await pool.query(`UPDATE products SET ${col} = $1 WHERE id = $2`, [val, s.productId]);

      const lbl = s.step === 'price' ? `💰 ${money(val)} so'm` : `📦 ${val} dona`;
      S[id] = { step: 'search' };
      return ctx.reply(
        `✅ ${s.productName}\n${lbl}\n\n🔍 Keyingi mahsulot nomini yozing:`,
        Markup.keyboard([['❌ Bekor qilish']]).resize());
    }
  });

  bot.action(/^pe_name_(\d+)$/, async (ctx) => {
    const pid = +ctx.match[1];
    const r = await pool.query('SELECT name FROM products WHERE id=$1', [pid]);
    if (!r.rows.length) return ctx.answerCbQuery('Topilmadi');
    S[ctx.chat.id] = { step: 'name', productId: pid, productName: r.rows[0].name };
    await ctx.answerCbQuery();
    await ctx.reply('✏️ ' + r.rows[0].name + '\n\nYangi nomни yozing:',
      Markup.keyboard([['❌ Bekor qilish']]).resize());
  });

  bot.action(/^pe_del_(\d+)$/, async (ctx) => {
    const pid = +ctx.match[1];
    const r = await pool.query('SELECT name FROM products WHERE id=$1', [pid]);
    if (!r.rows.length) return ctx.answerCbQuery('Topilmadi');
    await ctx.answerCbQuery();
    await ctx.reply('🗑 "' + r.rows[0].name + '"\nRostan o\'chirasizmi?',
      Markup.inlineKeyboard([[
        Markup.button.callback('✅ Ha, o\'chir', `pe_delyes_${pid}`),
        Markup.button.callback('❌ Yo\'q', `pe_delno`)
      ]]));
  });

  bot.action(/^pe_delyes_(\d+)$/, async (ctx) => {
    const pid = +ctx.match[1];
    const r = await pool.query('UPDATE products SET is_active=false WHERE id=$1 RETURNING name', [pid]);
    await ctx.answerCbQuery('O\'chirildi');
    await ctx.editMessageText('🗑 O\'chirildi: ' + (r.rows[0]?.name||'') + '\n(Mini App\'dan yo\'qoldi, tiklash mumkin)');
  });

  bot.action(/^pe_delno$/, async (ctx) => {
    await ctx.answerCbQuery('Bekor');
    await ctx.editMessageText('❌ Bekor qilindi.');
  });

  bot.action(/^pe_(price|stock)_(\d+)$/, async (ctx) => {
    const what = ctx.match[1], pid = +ctx.match[2];
    const r = await pool.query('SELECT name, price, stock FROM products WHERE id=$1', [pid]);
    if (!r.rows.length) return ctx.answerCbQuery('Topilmadi');
    const p = r.rows[0];

    S[ctx.chat.id] = { step: what, productId: pid, productName: p.name };
    await ctx.answerCbQuery();
    await ctx.reply(
      what === 'price'
        ? `💰 ${p.name}\nHozirgi narx: ${money(p.price)} so'm\n\nYangi narxni yozing:`
        : `📦 ${p.name}\nHozirgi qoldiq: ${p.stock} dona\n\nYangi qoldiqni yozing:`,
      Markup.keyboard([['❌ Bekor qilish']]).resize());
  });
}

module.exports = { register, MAIN };
