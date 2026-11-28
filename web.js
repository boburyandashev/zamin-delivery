/**
 * web.js — faqat Mini App serveri (127.0.0.1:3001). Botlardan alohida jarayon.
 */
require('dotenv').config();
process.on('unhandledRejection', (e) => {
  console.error('[web unhandledRejection]', e && e.message ? e.message : e);
});
process.on('uncaughtException', (e) => {
  console.error('[web uncaughtException]', e && e.stack ? e.stack : e);
  process.exit(1);
});
require('./server');
