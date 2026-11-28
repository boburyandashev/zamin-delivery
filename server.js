require('dotenv').config();
const express = require('express');
const pool = require('./db');
const app = express();
app.disable('x-powered-by');

app.use(express.json());
const tgauth = require('./tgauth');
app.use('/api', tgauth.middleware);

// Oddiy rate limiter: IP bo'yicha daqiqasiga 120 so'rov
const rateBuckets = new Map();
setInterval(() => rateBuckets.clear(), 60000);
app.use('/api', (req, res, next) => {
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'x';
  const n = (rateBuckets.get(ip) || 0) + 1;
  rateBuckets.set(ip, n);
  if (n > 120) return res.status(429).json({ error: 'too_many_requests' });
  next();
});
app.use(express.static('webapp'));

// CORS
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  next();
});

// Mahsulotlar
app.get('/api/products', async (req, res) => {
  const { category, search } = req.query;
  let query = `SELECT * FROM products WHERE is_active=true`;
  const params = [];
  if (category) { params.push(category); query += ` AND category=$${params.length}`; }
  if (search) { params.push(`%${search}%`); query += ` AND name ILIKE $${params.length}`; }
  query += ` ORDER BY category, name`;
  const result = await pool.query(query, params);
  res.json(result.rows);
});

// Kategoriyalar
app.get('/api/categories', async (req, res) => {
  const result = await pool.query(
    `SELECT DISTINCT category FROM products WHERE is_active=true ORDER BY category`
  );
  res.json(result.rows.map(r => r.category));
});

// Buyurtma berish
app.post('/api/orders', async (req, res) => {
  const { name, phone, address, lat, lon, items, payment } = req.body;
    const telegram_id = tgauth.ownId(req, req.body.telegram_id);
  try {
    // Mijozni saqlash
    await pool.query(
      `INSERT INTO clients (telegram_id, name, phone) VALUES ($1,$2,$3)
       ON CONFLICT (telegram_id) DO UPDATE SET name=$2, phone=$3`,
      [telegram_id, name, phone]
    );
    const client = await pool.query('SELECT id FROM clients WHERE telegram_id=$1', [telegram_id]);
    const clientId = client.rows[0].id;

    // Og'irlikni hisoblash
    let totalWeight = 0;
    let totalAmount = 0;
    for (const item of items) {
      const p = await pool.query('SELECT * FROM products WHERE id=$1', [item.id]);
      if (p.rows.length) {
        const w = Number(p.rows[0].weight) > 0 ? Number(p.rows[0].weight) : require('./weight').unitWeight(p.rows[0].name);
        totalWeight += w * item.qty;
        totalAmount += Number(p.rows[0].price) * item.qty;
      }
    }

    // Dostavka narxi
    const deliveryFee = require('./weight').deliveryFee(totalWeight);

    // Buyurtma yaratish
    const order = await pool.query(
      `INSERT INTO orders (client_id, total_amount, delivery_fee, payment_method, delivery_address, delivery_lat, delivery_lon)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [clientId, totalAmount, deliveryFee, payment, address, lat||null, lon||null]
    );
    const orderId = order.rows[0].id;

    // bonus sarflash (faqat mahsulot summasi doirasida)
    let cashbackUsed = 0;
    if (req.body.use_cashback) {
      try {
        cashbackUsed = await require('./cashback')
          .spend(clientId, orderId, req.body.use_cashback, totalAmount);
      } catch (e) { console.error('cashback spend:', e.message); }
    }

    // Mahsulotlar
    for (const item of items) {
      const p = await pool.query('SELECT * FROM products WHERE id=$1', [item.id]);
      if (p.rows.length) {
        await pool.query(
          'INSERT INTO order_items (order_id,product_id,quantity,price) VALUES ($1,$2,$3,$4)',
          [orderId, item.id, item.qty, p.rows[0].price]
        );
        await pool.query('UPDATE products SET stock=stock-$1 WHERE id=$2', [item.qty, item.id]);
      }
    }

    // Admin va kuryerga xabar
    const { Telegraf } = require('telegraf');
    const adminBot = new Telegraf(process.env.ADMIN_BOT_TOKEN);
    const kuryerBot = new Telegraf(process.env.KURYER_BOT_TOKEN);

    const itemsText = items.map(i => `• ${i.name} × ${i.qty}`).join('\n');
    const notify = `🆕 *Yangi buyurtma #${orderId}*\n\n👤 ${name}\n📞 ${phone}\n📍 ${address}\n\n${itemsText}\n\n💰 Mahsulot: ${totalAmount.toLocaleString()} so'm\n🚗 Dostavka: ${deliveryFee.toLocaleString()} so'm\n💵 Jami: ${(totalAmount+deliveryFee).toLocaleString()} so'm\n💳 ${payment}`;

    const admins = await pool.query('SELECT telegram_id FROM admins');
    for (const a of admins.rows) {
      await adminBot.telegram.sendMessage(a.telegram_id, notify, { parse_mode: 'Markdown' });
    }

    require('./order-check').sendChecklist(orderId).catch(e=>console.error('checklist:',e.message));
    res.json({ success: true, orderId, deliveryFee, totalAmount, cashbackUsed, total: totalAmount + deliveryFee - cashbackUsed });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'server_error' });
  }
});

// ===== Ko'p tilli qidiruv =====
app.get('/api/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json([]);

    const words = require('./synonyms').expand(q);
    const args = [];
    const conds = words.slice(0, 25).map(w => {
      if (w.length <= 4) {
        // qisqa so'z: faqat butun so'z sifatida (non != Danone)
        args.push('(^|[^a-zа-яё])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-zа-яё]|$)');
        return `name ~* $${args.length}`;
      }
      args.push('%' + w + '%');
      return `name ILIKE $${args.length}`;
    });
    args.push(50);

    const r = await pool.query(
      `SELECT * FROM products
       WHERE is_active = true AND (${conds.join(' OR ')})
       ORDER BY (photo_id IS NOT NULL) DESC, name
       LIMIT $${args.length}`, args);
    res.json(r.rows);
  } catch (err) {
    console.error('search:', err.message);
    res.status(500).json({ error: 'server_error' });
  }
});

// Mahsulot rasmini Telegram'dan olib berish
const photoCache = {};
app.get('/api/photo/:id', async (req, res) => {
  try {
    const id = req.params.id;

    // Keshdan tekshirish (1 soat)
    if (photoCache[id] && Date.now() - photoCache[id].ts < 3600000) {
      return res.redirect(photoCache[id].url);
    }

    const result = await pool.query('SELECT photo_id FROM products WHERE id=$1', [id]);
    if (!result.rows.length || !result.rows[0].photo_id) {
      return res.status(404).send('No photo');
    }

    const fileId = result.rows[0].photo_id;
    const token = process.env.ADMIN_BOT_TOKEN;

    const fileRes = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${fileId}`);
    const fileData = await fileRes.json();

    if (!fileData.ok) {
      console.error('getFile xato:', fileData);
      return res.status(404).send('File not found');
    }

    const fileUrl = `https://api.telegram.org/file/bot${token}/${fileData.result.file_path}`;
    photoCache[id] = { url: fileUrl, ts: Date.now() };

    const imgRes = await fetch(fileUrl);
    const buffer = Buffer.from(await imgRes.arrayBuffer());
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=3600');
    res.send(buffer);
  } catch (err) {
    console.error('Photo API xato:', err.message);
    res.status(500).send('Error');
  }
});

// ===== PROFIL: ma'lumotlarni saqlash =====
app.post('/api/client/:tg/profile', async (req, res) => {
  try {
    const { name, phone, dom, pod, etaj, kvart } = req.body;
    const address = dom
      ? `Dom ${dom}${pod ? ' Pod.' + pod : ''}${etaj ? ' Etaj ' + etaj : ''}${kvart ? ' Kv.' + kvart : ''}`
      : null;
    await pool.query(
      `INSERT INTO clients (telegram_id, name, phone, saved_dom, saved_pod, saved_etaj, saved_kvart, saved_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (telegram_id) DO UPDATE SET
         name=COALESCE(NULLIF($2,''), clients.name),
         phone=COALESCE(NULLIF($3,''), clients.phone),
         saved_dom=$4, saved_pod=$5, saved_etaj=$6, saved_kvart=$7,
         saved_address=COALESCE($8, clients.saved_address)`,
      [tgauth.ownId(req, req.params.tg), name || '', phone || '', dom || null, pod || null,
       etaj || null, kvart || null, address]);
    res.json({ success: true });
  } catch (err) {
    console.error('profile:', err.message);
    res.status(500).json({ error: 'server_error' });
  }
});

// ===== BONUS: balans va tarix =====
app.get('/api/cashback/:tg', async (req, res) => {
  try {
    const cb = require('./cashback');
    const b = await cb.getBalance(tgauth.ownId(req, req.params.tg));
    const h = await cb.history(tgauth.ownId(req, req.params.tg), 15);
    res.json({ balance: Number(b.balance), earned: Number(b.earned),
               percent: cb.PERCENT, history: h });
  } catch (err) {
    console.error('cashback:', err.message);
    res.status(500).json({ error: 'server_error' });
  }
});

// Saqlangan manzilni olish
app.get('/api/client/:telegram_id', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT saved_address, saved_dom, saved_pod, saved_etaj, saved_kvart, phone, cashback_balance FROM clients WHERE telegram_id=$1',
      [tgauth.ownId(req, req.params.telegram_id)]
    );
    res.json(result.rows[0] || {});
  } catch(err) {
    res.status(500).json({ error: 'server_error' });
  }
});

// Manzilni saqlash
app.post('/api/client/:telegram_id/address', async (req, res) => {
  try {
    const { dom, pod, etaj, kvart, address } = req.body;
    await pool.query(
      `UPDATE clients SET saved_address=$1, saved_dom=$2, saved_pod=$3, saved_etaj=$4, saved_kvart=$5 WHERE telegram_id=$6`,
      [address, dom, pod, etaj, kvart, req.params.telegram_id]
    );
    res.json({ success: true });
  } catch(err) {
    res.status(500).json({ error: 'server_error' });
  }
});

// Buyurtmalar tarixi
// ═══════════ CHAT: mijoz-kuryer yozishmasi ═══════════

// Buyurtma mijoznikimi — tekshiradi
async function ownsOrder(tgId, orderId) {
  const r = await pool.query(
    `SELECT o.id FROM orders o JOIN clients c ON c.id=o.client_id
     WHERE o.id=$1 AND c.telegram_id=$2`, [orderId, tgId]);
  return r.rows.length > 0;
}

// Xabarlarni o'qish
app.get('/api/chat/:orderId', async (req, res) => {
  try {
    const tgId = tgauth.ownId(req, req.query.tg);
    const orderId = parseInt(req.params.orderId);
    if (!tgId || !await ownsOrder(tgId, orderId))
      return res.status(403).json({ error: 'forbidden' });
    const r = await pool.query(
      `SELECT id, sender, text, created_at FROM chat_messages
       WHERE order_id=$1 ORDER BY id`, [orderId]);
    res.json(r.rows);
  } catch (e) { console.error('chat get:', e.message); res.status(500).json({error:'server_error'}); }
});

// Faqat yangi xabarlar (polling)
app.get('/api/chat/:orderId/since/:msgId', async (req, res) => {
  try {
    const tgId = tgauth.ownId(req, req.query.tg);
    const orderId = parseInt(req.params.orderId);
    if (!tgId || !await ownsOrder(tgId, orderId))
      return res.status(403).json({ error: 'forbidden' });
    const r = await pool.query(
      `SELECT id, sender, text, created_at FROM chat_messages
       WHERE order_id=$1 AND id>$2 ORDER BY id`, [orderId, parseInt(req.params.msgId)||0]);
    res.json(r.rows);
  } catch (e) { console.error('chat since:', e.message); res.status(500).json({error:'server_error'}); }
});

// Mijoz xabar yuboradi
app.post('/api/chat/:orderId', async (req, res) => {
  try {
    const tgId = tgauth.ownId(req, req.body.tg);
    const orderId = parseInt(req.params.orderId);
    const text = String(req.body.text || '').trim().slice(0, 500);
    if (!tgId || !await ownsOrder(tgId, orderId))
      return res.status(403).json({ error: 'forbidden' });
    if (!text) return res.status(400).json({ error: 'empty' });

    const ins = await pool.query(
      `INSERT INTO chat_messages (order_id, sender, sender_id, text)
       VALUES ($1,'mijoz',$2,$3) RETURNING id, created_at`, [orderId, tgId, text]);

    // kuryerга va adminга yuborish (fon rejimida)
    require('./chat-relay').toCourierAndAdmin(orderId, 'mijoz', text).catch(e=>console.error('relay:',e.message));

    res.json({ success: true, id: ins.rows[0].id, created_at: ins.rows[0].created_at });
  } catch (e) { console.error('chat post:', e.message); res.status(500).json({error:'server_error'}); }
});

app.get('/api/orders/:telegram_id', async (req, res) => {
  const result = await pool.query(`
    SELECT o.id, o.total_amount, o.delivery_fee, o.delivery_status,
           o.created_at, COALESCE(o.items_confirmed,false) AS confirmed,
           COALESCE(json_agg(json_build_object(
             'name', p.name, 'qty', oi.quantity, 'price', oi.price,
             'ok', COALESCE(oi.available,true)
           ) ORDER BY oi.id) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
    FROM orders o
    JOIN clients c ON c.id = o.client_id
    LEFT JOIN order_items oi ON oi.order_id = o.id
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE c.telegram_id = $1
    GROUP BY o.id
    ORDER BY o.created_at DESC LIMIT 10
  `, [tgauth.ownId(req, req.params.telegram_id)]);
  res.json(result.rows);
});

// Global xato ishlovchisi — ichki tafsilot chiqmaydi
app.use((err, req, res, next) => {
  console.error('[ERR]', req.method, req.path, '-', err.message);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'server_error' });
});

const PORT = process.env.WEBAPP_PORT || 3001;
app.listen(PORT, '127.0.0.1', () => console.log(`✅ WebApp server 127.0.0.1:${PORT} da ishga tushdi!`));
