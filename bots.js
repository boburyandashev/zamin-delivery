/**
 * bots.js — uchala Telegram botni WEBHOOK rejimida ishga tushiradi.
 * Polling yo'q -> 409 yo'q, "jim o'lish" yo'q, restartda zanjirli yiqilish yo'q.
 * nginx: /tg/  ->  127.0.0.1:3002
 */
require('dotenv').config();
const express = require('express');

// Bitta xato butun jarayonni yiqitmasin
process.on('unhandledRejection', (e) => {
  console.error('[unhandledRejection]', e && e.message ? e.message : e);
});
process.on('uncaughtException', (e) => {
  console.error('[uncaughtException]', e && e.stack ? e.stack : e);
  process.exit(1); // toza holatda qayta boshlansin (faqat bots jarayoni, web tegilmaydi)
});

const DOMAIN = (process.env.WEBHOOK_DOMAIN || 'https://zamindelivery.uz').replace(/\/$/, '');
const SECRET = process.env.WEBHOOK_SECRET;
const PATH   = process.env.WEBHOOK_PATH;
const PORT   = Number(process.env.BOTS_PORT || 3002);

if (!SECRET || !PATH) {
  console.error("❌ .env da WEBHOOK_SECRET yoki WEBHOOK_PATH yo'q");
  process.exit(1);
}

const bots = {
  mijoz:  require('./mijoz-bot'),
  admin:  require('./admin-bot'),
  kuryer: require('./kuryer-bot'),
};

for (const [name, bot] of Object.entries(bots)) {
  if (!bot || typeof bot.webhookCallback !== 'function') {
    console.error(`❌ ${name}-bot eksport qilinmagan (faylda module.exports = bot kerak)`);
    process.exit(1);
  }
}

const app = express();
app.disable('x-powered-by');

// Har bot o'z maxfiy yo'lida; secretToken bo'lmagan so'rov rad etiladi
for (const [name, bot] of Object.entries(bots)) {
  app.use(bot.webhookCallback(`/tg/${PATH}/${name}`, { secretToken: SECRET }));
}

// Faqat serverning o'zidan: curl 127.0.0.1:3002/health  (nginx buni tashqariga bermaydi)
app.get('/health', async (req, res) => {
  const out = {};
  for (const [name, bot] of Object.entries(bots)) {
    try {
      const i = await bot.telegram.getWebhookInfo();
      out[name] = {
        webhook: !!i.url,
        pending: i.pending_update_count,
        last_error: i.last_error_message || null,
        last_error_at: i.last_error_date ? new Date(i.last_error_date * 1000).toISOString() : null,
      };
    } catch (e) {
      out[name] = { webhook: false, error: e.message };
    }
  }
  res.json(out);
});

app.listen(PORT, '127.0.0.1', async () => {
  console.log(`✅ Webhook qabul qiluvchi 127.0.0.1:${PORT}`);
  for (const [name, bot] of Object.entries(bots)) {
    try {
      await bot.telegram.setWebhook(`${DOMAIN}/tg/${PATH}/${name}`, {
        secret_token: SECRET,
        max_connections: 20,
      });
      console.log(`🔗 ${name}-bot webhook o'rnatildi`);
    } catch (e) {
      console.error(`❌ ${name}-bot webhook xatosi:`, e.message);
    }
  }
});
