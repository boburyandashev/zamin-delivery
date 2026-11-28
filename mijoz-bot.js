require('dotenv').config();
const { Telegraf, Markup } = require('telegraf');
const pool = require('./db');
const { t } = require('./langs');

const bot = new Telegraf(process.env.MIJOZ_BOT_TOKEN);
const adminBot = new Telegraf(process.env.ADMIN_BOT_TOKEN);
const kuryerBot = new Telegraf(process.env.KURYER_BOT_TOKEN);

const sessions = {};
function getSession(chatId) {
  if (!sessions[chatId]) sessions[chatId] = { cart: [], step: null, lang: 'uz' };
  return sessions[chatId];
}

async function getLang(chatId) {
  const res = await pool.query('SELECT language FROM clients WHERE telegram_id=$1', [chatId]);
  return res.rows.length ? res.rows[0].language || 'uz' : 'uz';
}

function mainMenu(lang) {
  return Markup.keyboard([
    [t(lang,'products'), t(lang,'cart')],
    [t(lang,'orders'), t(lang,'contact')]
  ]).resize();
}

// /start — til tanlash
bot.start(async (ctx) => {
  const chatId = ctx.chat.id;
  const name = ctx.from.first_name || 'Mijoz';
  await pool.query(
    `INSERT INTO clients (telegram_id, name) VALUES ($1,$2) ON CONFLICT (telegram_id) DO UPDATE SET name=$2`,
    [chatId, name]
  );
  sessions[chatId] = { cart: [], step: 'lang' };
  await ctx.reply('🌐 Tilni tanlang / Выберите язык / Choose language:',
    Markup.keyboard([
      ['🇺🇿 O\'zbek', '🇷🇺 Русский', '🇬🇧 English']
    ]).resize()
  );
});

// Til tanlash
bot.hears("🇺🇿 O'zbek", async (ctx) => setLang(ctx, 'uz'));
bot.hears('🇷🇺 Русский', async (ctx) => setLang(ctx, 'ru'));
bot.hears('🇬🇧 English', async (ctx) => setLang(ctx, 'en'));

async function setLang(ctx, lang) {
  const chatId = ctx.chat.id;
  const name = ctx.from.first_name || 'Mijoz';
  await pool.query('UPDATE clients SET language=$1 WHERE telegram_id=$2', [lang, chatId]);
  sessions[chatId] = { cart: [], step: null, lang };
  await ctx.reply(t(lang, 'welcome', name), mainMenu(lang));
}

// Mahsulotlar
bot.hears([/📦/, /Mahsulotlar/, /Товары/, /Products/], async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const session = getSession(chatId);
  const result = await pool.query(
    `SELECT DISTINCT category FROM products WHERE is_active=true AND stock>0 ORDER BY category`
  );
  if (!result.rows.length) return ctx.reply(t(lang, 'no_products'));
  const buttons = result.rows.map(r => [r.category || 'Boshqa']);
  buttons.push([t(lang, 'home')]);
  session.step = 'category';
  session.lang = lang;
  await ctx.reply(t(lang, 'choose_category'), Markup.keyboard(buttons).resize());
});

// Savatim
bot.hears([/🛒 Savatim/, /🛒 Корзина/, /🛒 My Cart/], async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const session = getSession(chatId);
  if (!session.cart.length) return ctx.reply(t(lang, 'cart_empty'));
  let text = t(lang, 'cart_title');
  let total = 0;
  session.cart.forEach((item, i) => {
    const sum = item.price * item.qty;
    total += sum;
    text += `${i+1}. ${item.name} × ${item.qty} = ${Number(sum).toLocaleString()}\n`;
  });
  text += `\n💰 *${t(lang,'total')}: ${Number(total).toLocaleString()} so'm*`;
  await ctx.reply(text, {
    parse_mode: 'Markdown',
    ...Markup.inlineKeyboard([
      [Markup.button.callback(t(lang,'order_btn'), 'checkout')],
      [Markup.button.callback(t(lang,'clear_cart'), 'clear_cart')]
    ])
  });
});

// Buyurtmalarim
bot.hears([/📋 Buyurtmalarim/, /📋 Мои заказы/, /📋 My Orders/], async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const result = await pool.query(
    `SELECT o.id, o.total_amount, o.delivery_fee, o.delivery_status, o.created_at
     FROM orders o JOIN clients c ON c.id=o.client_id
     WHERE c.telegram_id=$1 ORDER BY o.created_at DESC LIMIT 5`,
    [chatId]
  );
  if (!result.rows.length) return ctx.reply(t(lang, 'no_orders'));
  let text = t(lang, 'orders_title');
  result.rows.forEach(o => {
    const status = o.delivery_status === 'yangi' ? t(lang,'status_new') :
                   o.delivery_status === 'yetkazilmoqda' ? t(lang,'status_delivering') :
                   t(lang,'status_delivered');
    const jami = Number(o.total_amount) + Number(o.delivery_fee);
    text += `${status} #${o.id} — ${jami.toLocaleString()} so'm\n`;
  });
  await ctx.reply(text, { parse_mode: 'Markdown' });
});

// Aloqa
bot.hears([/📞 Aloqa/, /📞 Контакты/, /📞 Contact/], async (ctx) => {
  const lang = await getLang(ctx.chat.id);
  await ctx.reply(t(lang, 'contact_text'), {
    ...Markup.inlineKeyboard([
      [Markup.button.url('🛒 Mini App orqali buyurtma berish', 'https://zamindelivery.uz')]
    ])
  });
});

// Bosh sahifa
bot.hears([/🏠 Bosh sahifa/, /🏠 Главная/, /🏠 Home/], async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  getSession(chatId).step = null;
  await ctx.reply('✅', mainMenu(lang));
});

// Inline tugmalar
// Tanaffus vaqtini tekshirish
function isBreakTime() {
  const now = new Date();
  const hours = now.getHours();
  const minutes = now.getMinutes();
  const time = hours * 60 + minutes;

  const lunchStart = 13 * 60 + 0;   // 13:00
  const lunchEnd = 13 * 60 + 40;    // 13:40
  const dinnerStart = 20 * 60 + 0;  // 20:00
  const dinnerEnd = 20 * 60 + 40;   // 20:40

  return (time >= lunchStart && time <= lunchEnd) ||
         (time >= dinnerStart && time <= dinnerEnd);
}

function breakMessage(lang) {
  const msgs = {
    uz: '🕐 Hozir tanaffus vaqti.\n\n🍽 Tushlik: 13:00 — 13:40\n🌙 Kechlik: 20:00 — 20:40\n\nIltimos, keyinroq buyurtma bering!',
    ru: '🕐 Сейчас перерыв.\n\n🍽 Обед: 13:00 — 13:40\n🌙 Ужин: 20:00 — 20:40\n\nПожалуйста, сделайте заказ позже!',
    en: '🕐 Break time now.\n\n🍽 Lunch: 13:00 — 13:40\n🌙 Dinner: 20:00 — 20:40\n\nPlease order later!'
  };
  return msgs[lang] || msgs.uz;
}

bot.action('checkout', async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const session = getSession(chatId);
  if (!session.cart.length) return ctx.answerCbQuery(t(lang,'cart_empty'));
  await ctx.answerCbQuery();

  // Saqlangan manzilni tekshirish
  // Tanaffus vaqtini tekshirish
  if (isBreakTime()) {
    await ctx.answerCbQuery('⏸ Tanaffus vaqti!');
    return ctx.reply(breakMessage(lang));
  }

  const clientData = await pool.query(
    'SELECT * FROM clients WHERE telegram_id=$1', [chatId]
  );
  const client = clientData.rows[0];

  if (client && client.saved_address) {
    session.step = 'confirm_address';
    session.savedAddress = client.saved_address;
    await ctx.reply(
      `📍 *Oldingi manzilingiz:*
${client.saved_address}

Shu manzilga yetkazaylikmi?`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('✅ Ha, shu manzilga', 'use_saved_address')],
          [Markup.button.callback('📍 Yangi manzil kiritish', 'new_address')]
        ])
      }
    );
  } else {
    session.step = 'phone';
    await ctx.reply(t(lang, 'send_phone'),
      Markup.keyboard([
        [Markup.button.contactRequest(t(lang,'send_phone_btn'))],
        [t(lang,'home')]
      ]).resize()
    );
  }
});

bot.action('clear_cart', async (ctx) => {
  const lang = await getLang(ctx.chat.id);
  getSession(ctx.chat.id).cart = [];
  await ctx.answerCbQuery(t(lang,'cart_cleared'));
  await ctx.reply('🗑 ' + t(lang,'cart_cleared'));
});

bot.action(/add_(.+)/, async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const productId = parseInt(ctx.match[1]);
  const result = await pool.query('SELECT * FROM products WHERE id=$1', [productId]);
  const product = result.rows[0];
  if (!product) return ctx.answerCbQuery('❌');
  const session = getSession(chatId);
  const existing = session.cart.find(i => i.id === productId);
  if (existing) existing.qty++;
  else session.cart.push({ id: productId, name: product.name, price: Number(product.price), qty: 1, unit: product.unit, weight: Number(product.weight||0) });
  await ctx.answerCbQuery(t(lang, 'added_to_cart', product.name));
});

// Xabarlar
bot.on('text', async (ctx) => {
  const chatId = ctx.chat.id;
  const text = ctx.message.text;
  const session = getSession(chatId);
  const lang = session.lang || await getLang(chatId);

  if (session.step === 'category') {
    const result = await pool.query(
      `SELECT * FROM products WHERE is_active=true AND stock>0 AND category=$1 ORDER BY name`, [text]
    );
    if (!result.rows.length) return ctx.reply(t(lang, 'no_category'));
    session.step = 'product';
    for (const p of result.rows) {
      const caption = `*${p.name}*\n💰 ${Number(p.price).toLocaleString()} so'm/${p.unit}\n📦 ${t(lang,'stock')}: ${p.stock} ${p.unit}\n⚖️ ${p.weight||0}${t(lang,'weight')}`;
      if (p.photo_id) {
        await ctx.replyWithPhoto(p.photo_id, {
          caption,
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([[Markup.button.callback('🛒 +', `add_${p.id}`)]])
        });
      } else {
        await ctx.reply(caption, {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([[Markup.button.callback('🛒 +', `add_${p.id}`)]])
        });
      }
    }
    await ctx.reply(t(lang,'select_product'), Markup.keyboard([
      [t(lang,'cart'), t(lang,'products')], [t(lang,'home')]
    ]).resize());
  }

  else if (session.step === 'phone') {
    if (text.match(/[\d\+]{9,13}/)) {
      session.phone = text;
      // Telefon raqamni saqlash
      await pool.query(
        'UPDATE clients SET phone=$1 WHERE telegram_id=$2',
        [text, chatId]
      );
      // Saqlangan manzil bormi?
      const clientCheck = await pool.query(
        'SELECT saved_address FROM clients WHERE telegram_id=$1', [chatId]
      );
      if (clientCheck.rows[0] && clientCheck.rows[0].saved_address) {
        session.address = clientCheck.rows[0].saved_address;
        session.step = 'payment';
        await ctx.reply(
          `📍 *Saqlangan manzil:*\n${clientCheck.rows[0].saved_address}\n\nShu manzilga yetkazaylikmi?`,
          {
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard([
              [Markup.button.callback('✅ Ha', 'use_saved_address')],
              [Markup.button.callback('📍 Yangi manzil', 'new_address')]
            ])
          }
        );
      } else {
        session.step = 'address';
        await ctx.reply(t(lang, 'send_address'),
          Markup.keyboard([
            [Markup.button.locationRequest(t(lang,'send_location_btn'))],
            [t(lang,'home')]
          ]).resize()
        );
      }
    } else {
      await ctx.reply(t(lang, 'invalid_phone'));
    }
  }

  else if (session.step === 'address') {
    session.address = text;
    // Manzilni bazaga saqlash
    await pool.query(
      'UPDATE clients SET saved_address=$1 WHERE telegram_id=$2',
      [text, chatId]
    );
    session.step = 'payment';
    await ctx.reply(t(lang, 'choose_payment'),
      Markup.keyboard([
        [t(lang,'cash'), '💳 Kartaga o\'tkazma'],
        [t(lang,'home')]
      ]).resize()
    );
  }

  else if (session.step === 'payment') {
    const payMap = {
      '💵 Naqd': 'naqd', '💵 Наличные': 'naqd', '💵 Cash': 'naqd',
      '💵 Cash': 'naqd',
      '💳 Kartaga o\'tkazma': 'karta',
      '💳 Картой': 'karta',
      '💳 Card': 'karta',
    };
    if (payMap[text]) {
      session.payment = payMap[text];
      await createOrder(ctx, session, lang);
    }
  }
});

// Ma'lumotlar to'g'ri — to'lov tanlash
bot.action('confirm_info', async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const session = getSession(chatId);
  session.step = 'payment';
  await ctx.answerCbQuery();
  await ctx.reply(t(lang, 'choose_payment'),
    Markup.keyboard([
      [t(lang,'cash'), '💳 Kartaga o\'tkazma'],
      [t(lang,'home')]
    ]).resize()
  );
});

// Telefon yangilash
bot.action('update_phone', async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const session = getSession(chatId);
  session.step = 'phone';
  await ctx.answerCbQuery();
  await ctx.reply(t(lang, 'send_phone'),
    Markup.keyboard([
      [Markup.button.contactRequest(t(lang,'send_phone_btn'))],
      [t(lang,'home')]
    ]).resize()
  );
});

// Manzil yangilash
bot.action('update_address', async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const session = getSession(chatId);
  session.step = 'address';
  await ctx.answerCbQuery();
  await ctx.reply('📍 Yangi manzilingizni kiriting:',
    Markup.keyboard([
      [Markup.button.locationRequest('📍 Lokatsiyamni yuborish')],
      [t(lang,'home')]
    ]).resize()
  );
});

// use_saved_address (eski — mos kelishi uchun)
bot.action('use_saved_address', async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const session = getSession(chatId);
  session.step = 'payment';
  await ctx.answerCbQuery();
  await ctx.reply(t(lang, 'choose_payment'),
    Markup.keyboard([
      [t(lang,'cash'), '💳 Kartaga o\'tkazma'],
      [t(lang,'home')]
    ]).resize()
  );
});

// new_address (eski — mos kelishi uchun)
bot.action('new_address', async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const session = getSession(chatId);
  session.step = 'address';
  await ctx.answerCbQuery();
  await ctx.reply('📍 Yangi manzilingizni kiriting:',
    Markup.keyboard([
      [Markup.button.locationRequest('📍 Lokatsiyamni yuborish')],
      [t(lang,'home')]
    ]).resize()
  );
});

// Kontakt
bot.on('contact', async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const session = getSession(chatId);
  if (session.step === 'phone') {
    session.phone = ctx.message.contact.phone_number;
    session.step = 'address';
    await ctx.reply(t(lang, 'send_address'),
      Markup.keyboard([
        [Markup.button.locationRequest(t(lang,'send_location_btn'))],
        [t(lang,'home')]
      ]).resize()
    );
  }
});

// Lokatsiya
bot.on('location', async (ctx) => {
  const chatId = ctx.chat.id;
  const lang = await getLang(chatId);
  const session = getSession(chatId);
  if (session.step === 'address') {
    session.lat = ctx.message.location.latitude;
    session.lon = ctx.message.location.longitude;
    session.address = 'Lokatsiya orqali';
    session.step = 'payment';
    await ctx.reply(t(lang, 'choose_payment'),
      Markup.keyboard([
        [t(lang,'cash'), t(lang,'payme'), t(lang,'click')],
        [t(lang,'home')]
      ]).resize()
    );
  }
});

async function createOrder(ctx, session, lang) {
  const chatId = ctx.chat.id;
  const client = await pool.query('SELECT * FROM clients WHERE telegram_id=$1', [chatId]);
  const clientId = client.rows[0].id;
  await pool.query('UPDATE clients SET phone=$1 WHERE telegram_id=$2', [session.phone, chatId]);
  const total = session.cart.reduce((s, i) => s + i.price * i.qty, 0);
  const totalWeight = session.cart.reduce((s, i) => s + (i.weight||0) * i.qty, 0);
  const deliveryFee = totalWeight > 20 ? 20000 : 10000;

  const order = await pool.query(
    `INSERT INTO orders (client_id, total_amount, delivery_fee, payment_method, delivery_address, delivery_lat, delivery_lon)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [clientId, total, deliveryFee, session.payment, session.address, session.lat||null, session.lon||null]
  );
  const orderId = order.rows[0].id;

  for (const item of session.cart) {
    await pool.query('INSERT INTO order_items (order_id,product_id,quantity,price) VALUES ($1,$2,$3,$4)',
      [orderId, item.id, item.qty, item.price]);
    await pool.query('UPDATE products SET stock=stock-$1 WHERE id=$2', [item.qty, item.id]);
  }

  await ctx.reply(
    t(lang, 'order_success', orderId, total, deliveryFee, session.payment),
    { parse_mode: 'Markdown', ...mainMenu(lang) }
  );

  let itemsText = session.cart.map(i => `• ${i.name} × ${i.qty}`).join('\n');
  const notify = `🆕 *Yangi buyurtma #${orderId}*\n\n👤 ${client.rows[0].name}\n📞 ${session.phone}\n📍 ${session.address}\n\n${itemsText}\n\n💰 Mahsulot: ${total.toLocaleString()} so'm\n🚗 Dostavka: ${deliveryFee.toLocaleString()} so'm\n💵 Jami: ${(total+deliveryFee).toLocaleString()} so'm\n💳 ${session.payment}`;

  const admins = await pool.query('SELECT telegram_id FROM admins');
  for (const a of admins.rows) {
    await adminBot.telegram.sendMessage(a.telegram_id, notify, { parse_mode: 'Markdown' });
  }

  require('./order-check').sendChecklist(orderId).catch(e=>console.error('checklist:',e.message));
  session.cart = [];
  session.step = null;
}

module.exports = bot;
console.log('✅ Mijoz boti (ko\'p tilli) ishga tushdi!');
