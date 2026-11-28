require('dotenv').config();
const { Telegraf, Markup } = require('telegraf');
const pool = require('./db');

const bot = new Telegraf(process.env.ADMIN_BOT_TOKEN);
const mijozBot = new Telegraf(process.env.MIJOZ_BOT_TOKEN);

const addSessions = {};

require('./auth').guardAdmin(bot);

bot.start(async (ctx) => {
  const chatId = ctx.chat.id;
  const name = ctx.from.first_name || 'Admin';
  await pool.query(
    `INSERT INTO admins (telegram_id, name) VALUES ($1,$2) ON CONFLICT (telegram_id) DO UPDATE SET name=$2`,
    [chatId, name]
  );
  await ctx.reply(`Salom ${name}! 👨‍💼\nAdmin paneliga xush kelibsiz!\n\n🆔 Chat ID: ${chatId}`,
    Markup.keyboard([
      ['📊 Statistika', '📋 Buyurtmalar'],
      ['📦 Mahsulotlar', '👥 Mijozlar'],
      ["➕ Mahsulot qo'shish", "📸 Rasm qo'shish"],
      ['📅 Haftalik hisobot']
    ]).resize()
  );
});

// Rasm qo'shish - mahsulot qidirish
const photoSessions = {};

require('./courier-admin').register(bot);
require('./photo-bulk').register(bot);
require('./photo-caption').register(bot);
require('./product-edit').register(bot);

bot.hears("📸 Rasm qo'shish", async (ctx) => {
  const chatId = ctx.chat.id;
  photoSessions[chatId] = { step: 'search' };
  await ctx.reply("🔍 Mahsulot nomini kiriting (yoki uning bir qismini):",
    Markup.keyboard([['❌ Bekor qilish']]).resize()
  );
});



bot.action(/^setphoto_(\d+)$/, async (ctx) => {
  const chatId = ctx.chat.id;
  const productId = parseInt(ctx.match[1]);
  const result = await pool.query('SELECT * FROM products WHERE id=$1', [productId]);
  if (!result.rows.length) return ctx.answerCbQuery('Topilmadi!');
  photoSessions[chatId] = { step: 'awaiting_photo', productId, productName: result.rows[0].name };
  await ctx.answerCbQuery();
  await ctx.reply(`📸 *${result.rows[0].name}* uchun rasm yuboring:`, { parse_mode: 'Markdown' });
});




/* ===== Qutqaruv: har qanday holatda menyuni qaytaradi ===== */
const MAIN_KB = () => Markup.keyboard([
  ['📊 Statistika', '📋 Buyurtmalar'],
  ['📦 Mahsulotlar', '👥 Mijozlar'],
  ["➕ Mahsulot qo'shish", "📸 Rasm qo'shish"],
  ["💰 Narx o'zgartirish", '🚚 Kuryerlar'],
  ['📅 Haftalik hisobot']
]).resize();

async function resetAll(ctx, msg) {
  const id = ctx.chat.id;
  try { if (typeof photoSessions !== 'undefined') delete photoSessions[id]; } catch {}
  try { if (typeof addSessions   !== 'undefined') delete addSessions[id];   } catch {}
  await ctx.reply(msg || '🏠 Asosiy menyu', MAIN_KB());
}

bot.hears('❌ Bekor qilish', (ctx) => resetAll(ctx, 'Bekor qilindi.'));
bot.command('menu',  (ctx) => resetAll(ctx));
bot.command('reset', (ctx) => resetAll(ctx, '♻️ Holat tozalandi.'));

bot.hears('📊 Statistika', async (ctx) => {
  const today = await pool.query(`
    SELECT COUNT(*) as buyurtmalar,
           COALESCE(SUM(total_amount),0) as tushum,
           COUNT(CASE WHEN delivery_status='yetkazildi' THEN 1 END) as yetkazildi,
           COUNT(CASE WHEN delivery_status='yangi' THEN 1 END) as yangi
    FROM orders WHERE DATE(created_at)=CURRENT_DATE
  `);
  const week = await pool.query(`
    SELECT COALESCE(SUM(total_amount),0) as haftalik
    FROM orders WHERE created_at >= NOW() - INTERVAL '7 days'
  `);
  const top = await pool.query(`
    SELECT c.name, COUNT(o.id) as soni
    FROM orders o JOIN clients c ON c.id=o.client_id
    WHERE DATE(o.created_at)=CURRENT_DATE
    GROUP BY c.name ORDER BY soni DESC LIMIT 3
  `);
  const s = today.rows[0];
  let text = `📊 *Bugungi hisobot:*\n\n`;
  text += `🆕 Yangi: ${s.yangi} ta\n`;
  text += `✅ Yetkazildi: ${s.yetkazildi} ta\n`;
  text += `📦 Jami: ${s.buyurtmalar} ta\n`;
  text += `💰 Bugungi tushum: ${Number(s.tushum).toLocaleString()} so'm\n`;
  text += `📅 Haftalik: ${Number(week.rows[0].haftalik).toLocaleString()} so'm`;
  if (top.rows.length) {
    text += `\n\n🏆 *Top mijozlar:*\n`;
    top.rows.forEach((r,i) => { text += `${i+1}. ${r.name} — ${r.soni} ta\n`; });
  }
  await ctx.reply(text, { parse_mode: 'Markdown' });
});

bot.hears('📋 Buyurtmalar', async (ctx) => {
  const result = await pool.query(`
    SELECT o.id, c.name, c.phone, o.total_amount, o.delivery_status,
           o.payment_method, o.delivery_address
    FROM orders o JOIN clients c ON c.id=o.client_id
    WHERE o.delivery_status != 'yetkazildi'
    ORDER BY o.created_at DESC LIMIT 10
  `);
  if (!result.rows.length) return ctx.reply('Hozircha faol buyurtma yo\'q. ✅');
  for (const o of result.rows) {
    const status = o.delivery_status === 'yangi' ? '🆕 Yangi' : '🚗 Yetkazilmoqda';
    const text = `${status}\n*Buyurtma #${o.id}*\n👤 ${o.name}\n📞 ${o.phone||'—'}\n📍 ${o.delivery_address||'—'}\n💰 ${Number(o.total_amount).toLocaleString()} so'm\n💳 ${o.payment_method}`;
    await ctx.reply(text, {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        [Markup.button.callback('🚗 Yolda', `st_yetkazilmoqda_${o.id}`),
         Markup.button.callback('✅ Yetkazildi', `st_yetkazildi_${o.id}`)]
      ])
    });
  }
});

bot.hears('📦 Mahsulotlar', async (ctx) => {
  const result = await pool.query(
    `SELECT * FROM products WHERE is_active=true ORDER BY category, name LIMIT 20`
  );
  if (!result.rows.length) return ctx.reply('Mahsulot yo\'q.');
  for (const p of result.rows) {
    const text = `📦 *${p.name}*\n💰 ${Number(p.price).toLocaleString()} so'm/${p.unit}\n📊 Qoldiq: ${p.stock} ${p.unit}\n🏷 ${p.category||'—'}`;
    await ctx.reply(text, {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([[
        Markup.button.callback('🗑 O\'chirish', `del_${p.id}`)
      ]])
    });
  }
});

bot.hears('👥 Mijozlar', async (ctx) => {
  const result = await pool.query(`
    SELECT c.name, c.phone, COUNT(o.id) as buyurtmalar,
           COALESCE(SUM(o.total_amount),0) as jami
    FROM clients c LEFT JOIN orders o ON o.client_id=c.id
    GROUP BY c.id, c.name, c.phone
    ORDER BY jami DESC LIMIT 10
  `);
  let text = '👥 *Top mijozlar:*\n\n';
  result.rows.forEach((r,i) => {
    text += `${i+1}. *${r.name}*\n📞 ${r.phone||'—'}\n📦 ${r.buyurtmalar} ta — 💰 ${Number(r.jami).toLocaleString()} so'm\n\n`;
  });
  await ctx.reply(text, { parse_mode: 'Markdown' });
});

bot.hears('📅 Haftalik hisobot', async (ctx) => {
  const result = await pool.query(`
    SELECT DATE(created_at) as kun,
           COUNT(*) as buyurtmalar,
           COALESCE(SUM(total_amount),0) as tushum
    FROM orders
    WHERE created_at >= NOW() - INTERVAL '7 days'
    GROUP BY DATE(created_at)
    ORDER BY kun DESC
  `);
  let text = '📅 *Haftalik hisobot:*\n\n';
  result.rows.forEach(r => {
    text += `📆 ${r.kun}: ${r.buyurtmalar} buyurtma — ${Number(r.tushum).toLocaleString()} so'm\n`;
  });
  if (!result.rows.length) text += 'Ma\'lumot yo\'q.';
  await ctx.reply(text, { parse_mode: 'Markdown' });
});

bot.hears("➕ Mahsulot qo'shish", async (ctx) => {
  const chatId = ctx.chat.id;
  addSessions[chatId] = { step: 'name' };
  await ctx.reply('📦 Mahsulot nomini kiriting:', Markup.keyboard([['❌ Bekor qilish']]).resize());
});



bot.action(/^st_(.+)_(\d+)$/, async (ctx) => {
  const status = ctx.match[1];
  const orderId = ctx.match[2];
  await pool.query(
    `UPDATE orders SET delivery_status=$1 ${status==='yetkazildi'?', delivered_at=NOW()':''} WHERE id=$2`,
    [status, orderId]
  );
  const order = await pool.query(
    `SELECT o.*, c.telegram_id FROM orders o JOIN clients c ON c.id=o.client_id WHERE o.id=$1`, [orderId]
  );
  if (order.rows.length) {
    const msg = status === 'yetkazilmoqda'
      ? `🚗 Buyurtmangiz yo'lda!\n📋 #${orderId}`
      : `✅ Buyurtmangiz yetkazildi!\n📋 #${orderId}\nRahmat! 🙏`;
    await mijozBot.telegram.sendMessage(order.rows[0].telegram_id, msg);
  }
  await ctx.answerCbQuery(`Holat: ${status}`);
  await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
});

bot.action(/^del_(\d+)$/, async (ctx) => {
  await pool.query('UPDATE products SET is_active=false WHERE id=$1', [ctx.match[1]]);
  await ctx.answerCbQuery('Mahsulot o\'chirildi!');
  await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
});

// ======================= RASM QO'SHISH (mavjud mahsulotga) =======================
const photoEditSessions = {};

bot.hears("📷 Rasm qo'shish", async (ctx) => {
  const chatId = ctx.chat.id;
  photoEditSessions[chatId] = { step: 'search' };
  await ctx.reply('🔍 Mahsulot nomini kiriting (qidirish uchun, masalan: "Coca Cola"):',
    Markup.keyboard([['❌ Bekor qilish']]).resize()
  );
});



bot.action(/^pf_(\d+)$/, async (ctx) => {
  const chatId = ctx.chat.id;
  const productId = parseInt(ctx.match[1]);
  const result = await pool.query('SELECT * FROM products WHERE id=$1', [productId]);
  if (!result.rows.length) return ctx.answerCbQuery('Mahsulot topilmadi!');
  photoEditSessions[chatId] = { step: 'upload', productId, productName: result.rows[0].name };
  await ctx.answerCbQuery();
  await ctx.reply(`📸 *${result.rows[0].name}* uchun rasmni yuboring:`, { parse_mode: 'Markdown' });
});




// ===== Umumiy matn/rasm handlerlari (OXIRIDA bo'lishi shart) =====
bot.on('text', async (ctx) => {
  const chatId = ctx.chat.id;
  const text = ctx.message.text;
  const session = photoSessions[chatId];
  if (!session) return;

  if (text === '❌ Bekor qilish') {
    delete photoSessions[chatId];
    return ctx.reply('Bekor qilindi.', Markup.keyboard([
      ['📊 Statistika', '📋 Buyurtmalar'],
      ['📦 Mahsulotlar', '👥 Mijozlar'],
      ["➕ Mahsulot qo'shish", "📸 Rasm qo'shish"],
      ['📅 Haftalik hisobot']
    ]).resize());
  }

  if (session.step === 'search') {
    const result = await pool.query(
      `SELECT id, name, category, photo_id FROM products
       WHERE name ILIKE $1 AND is_active=true
       ORDER BY (photo_id IS NULL) DESC, name LIMIT 8`,
      [`%${text}%`]
    );
    if (!result.rows.length) {
      return ctx.reply("Mahsulot topilmadi. Qayta urinib ko'ring:");
    }
    for (const p of result.rows) {
      const hasPhoto = p.photo_id ? '✅' : '⬜';
      await ctx.reply(`${hasPhoto} ${p.name}\n🏷 ${p.category}`, {
        ...Markup.inlineKeyboard([[
          Markup.button.callback('📸 Rasm biriktirish', `setphoto_${p.id}`)
        ]])
      });
    }
  }
});

bot.on('photo', async (ctx) => {
  const chatId = ctx.chat.id;
  const session = photoSessions[chatId];
  if (session && session.step === 'awaiting_photo') {
    const photos = ctx.message.photo;
    const photoId = photos[photos.length - 1].file_id;
    await pool.query('UPDATE products SET photo_id=$1 WHERE id=$2', [photoId, session.productId]);
    require('./photo-bulk').offerBulk(ctx, session.productId, photoId).catch(e=>console.error('bulk:',e.message));
    await ctx.reply(`✅ *${session.productName}* uchun rasm saqlandi!`, { parse_mode: 'Markdown' });
    photoSessions[chatId] = { step: 'search' };
    await ctx.reply("🔍 Keyingi mahsulotni qidiring yoki bekor qiling:",
      Markup.keyboard([['❌ Bekor qilish']]).resize()
    );
  }
});

bot.on('text', async (ctx) => {
  const chatId = ctx.chat.id;
  const text = ctx.message.text;
  const session = addSessions[chatId];
  if (!session) return;

  if (text === '❌ Bekor qilish') {
    delete addSessions[chatId];
    return ctx.reply('Bekor qilindi.', Markup.keyboard([
      ['📊 Statistika', '📋 Buyurtmalar'],
      ['📦 Mahsulotlar', '👥 Mijozlar'],
      ["➕ Mahsulot qo'shish", "📷 Rasm qo'shish"],
      ['📅 Haftalik hisobot']
    ]).resize());
  }

  if (session.step === 'name') {
    session.name = text; session.step = 'price';
    await ctx.reply('💰 Narxini kiriting (so\'mda):');
  } else if (session.step === 'price') {
    const price = parseFloat(text.replace(/\s/g,''));
    if (isNaN(price)) return ctx.reply('Faqat raqam kiriting!');
    session.price = price; session.step = 'stock';
    await ctx.reply('📊 Qoldiqni kiriting:');
  } else if (session.step === 'stock') {
    const stock = parseInt(text);
    if (isNaN(stock)) return ctx.reply('Faqat raqam kiriting!');
    session.stock = stock; session.step = 'unit';
    await ctx.reply('📏 O\'lchov birligi:', Markup.keyboard([['dona','kg','litr','quti','pachka']]).resize());
  } else if (session.step === 'unit') {
    session.unit = text; session.step = 'category';
    await ctx.reply('🏷 Kategoriyasini kiriting:');
  } else if (session.step === 'category') {
    session.category = text;
    await pool.query(
      `INSERT INTO products (name,price,stock,unit,category) VALUES ($1,$2,$3,$4,$5)`,
      [session.name, session.price, session.stock, session.unit, session.category]
    );
    delete addSessions[chatId];
    await ctx.reply(`✅ *${session.name}* qo'shildi!`, {
      parse_mode: 'Markdown',
      ...Markup.keyboard([
        ['📊 Statistika', '📋 Buyurtmalar'],
        ['📦 Mahsulotlar', '👥 Mijozlar'],
        ["➕ Mahsulot qo'shish", '📅 Haftalik hisobot']
      ]).resize()
    });
  }
});

bot.on('text', async (ctx) => {
  const chatId = ctx.chat.id;
  const text = ctx.message.text;
  const session = photoEditSessions[chatId];
  if (!session) return;

  if (text === '❌ Bekor qilish') {
    delete photoEditSessions[chatId];
    return ctx.reply('Bekor qilindi.', Markup.keyboard([
      ['📊 Statistika', '📋 Buyurtmalar'],
      ['📦 Mahsulotlar', '👥 Mijozlar'],
      ["➕ Mahsulot qo'shish", "📷 Rasm qo'shish"],
      ['📅 Haftalik hisobot']
    ]).resize());
  }

  if (session.step === 'search') {
    const result = await pool.query(
      `SELECT id, name, price, category, photo_id FROM products
       WHERE name ILIKE $1 AND is_active=true ORDER BY name LIMIT 8`,
      [`%${text}%`]
    );
    if (!result.rows.length) {
      return ctx.reply('❌ Mahsulot topilmadi. Boshqa nom bilan qidiring:');
    }
    for (const p of result.rows) {
      const hasPhoto = p.photo_id ? '📷' : '⬜️';
      await ctx.reply(
        `${hasPhoto} *${p.name}*\n💰 ${Number(p.price).toLocaleString()} so'm\n🏷 ${p.category}`,
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([[
            Markup.button.callback('📸 Rasm biriktirish', `pf_${p.id}`)
          ]])
        }
      );
    }
  }
});

bot.on('photo', async (ctx) => {
  const chatId = ctx.chat.id;
  const session = photoEditSessions[chatId];
  if (session && session.step === 'upload') {
    const photos = ctx.message.photo;
    const fileId = photos[photos.length - 1].file_id;
    await pool.query('UPDATE products SET photo_id=$1 WHERE id=$2', [fileId, session.productId]);

    require('./photo-bulk').offerBulk(ctx, session.productId, fileId).catch(e=>console.error('bulk:',e.message));
    photoEditSessions[chatId] = { step: 'search' };
    await ctx.replyWithPhoto(fileId, {
      caption: `✅ *${session.productName}* uchun rasm saqlandi!\n\n🔍 Keyingi mahsulot nomini yozing:`,
      parse_mode: 'Markdown',
      ...Markup.keyboard([['❌ Bekor qilish']]).resize()
    });
  }
});

bot.catch((err, ctx) => {
  console.error('[ADMIN-BOT XATO]', ctx.updateType, '->', err.message);
  console.error(err.stack);
});


module.exports = bot;
console.log('✅ Admin boti ishga tushdi!');
