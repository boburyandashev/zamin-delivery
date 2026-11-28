/**
 * cashback.js — dostavka buyurtmalari uchun bonus tizimi
 *
 * Hisoblash: buyurtma YETKAZILGANDA (yangi yoki yo'lda emas)
 * Foiz:      .env dagi CASHBACK_PERCENT, sukut bo'yicha 1%
 * Sarflash:  savatda, faqat mahsulot summasidan (dostavka haqi naqd to'lanadi)
 */
const pool = require('./db');
const PERCENT = Number(process.env.CASHBACK_PERCENT || 1);

/** Buyurtma yetkazilganda bonus yozadi */
async function accrue(orderId) {
  const o = await pool.query(
    `SELECT id, client_id, total_amount, COALESCE(cashback_earned,0) AS earned
     FROM orders WHERE id = $1`, [orderId]);
  if (!o.rows.length) return null;
  const order = o.rows[0];

  if (Number(order.earned) > 0) return null;          // allaqachon yozilgan

  const bonus = Math.floor(Number(order.total_amount) * PERCENT / 100);
  if (bonus <= 0) return null;

  await pool.query(
    `UPDATE clients SET cashback_balance = COALESCE(cashback_balance,0) + $1,
                        total_cashback_earned = COALESCE(total_cashback_earned,0) + $1
     WHERE id = $2`, [bonus, order.client_id]);

  await pool.query('UPDATE orders SET cashback_earned = $1 WHERE id = $2', [bonus, orderId]);

  await pool.query(
    `INSERT INTO cashback_history (client_id, amount, type, description, order_id)
     VALUES ($1,$2,'earned',$3,$4)`,
    [order.client_id, bonus, `Dostavka #${orderId}`, orderId]);

  const b = await pool.query('SELECT cashback_balance FROM clients WHERE id = $1', [order.client_id]);
  return { bonus, balance: Number(b.rows[0].cashback_balance) };
}

/** Buyurtma berishda bonus sarflaydi. Qaytaradi: haqiqatda ishlatilgan summa */
async function spend(clientId, orderId, requested, maxAllowed) {
  const req = Math.max(0, Math.floor(Number(requested) || 0));
  if (req <= 0) return 0;

  const c = await pool.query('SELECT COALESCE(cashback_balance,0) AS b FROM clients WHERE id=$1', [clientId]);
  if (!c.rows.length) return 0;

  const use = Math.min(req, Number(c.rows[0].b), Math.floor(maxAllowed));
  if (use <= 0) return 0;

  await pool.query(
    'UPDATE clients SET cashback_balance = cashback_balance - $1 WHERE id = $2', [use, clientId]);
  await pool.query('UPDATE orders SET cashback_used = $1 WHERE id = $2', [use, orderId]);
  await pool.query(
    `INSERT INTO cashback_history (client_id, amount, type, description, order_id)
     VALUES ($1,$2,'used',$3,$4)`,
    [clientId, use, `Dostavka #${orderId}`, orderId]);

  return use;
}

/** Bekor qilingan buyurtmada sarflangan bonusni qaytaradi */
async function refund(orderId) {
  const o = await pool.query(
    'SELECT client_id, COALESCE(cashback_used,0) AS used FROM orders WHERE id=$1', [orderId]);
  if (!o.rows.length || Number(o.rows[0].used) <= 0) return 0;
  const { client_id, used } = o.rows[0];

  await pool.query(
    'UPDATE clients SET cashback_balance = cashback_balance + $1 WHERE id = $2', [used, client_id]);
  await pool.query('UPDATE orders SET cashback_used = 0 WHERE id = $1', [orderId]);
  await pool.query(
    `INSERT INTO cashback_history (client_id, amount, type, description, order_id)
     VALUES ($1,$2,'refund',$3,$4)`, [client_id, used, `Qaytarildi #${orderId}`, orderId]);
  return Number(used);
}

async function getBalance(telegramId) {
  const r = await pool.query(
    `SELECT COALESCE(cashback_balance,0) AS balance,
            COALESCE(total_cashback_earned,0) AS earned
     FROM clients WHERE telegram_id = $1`, [telegramId]);
  return r.rows[0] || { balance: 0, earned: 0 };
}

async function history(telegramId, limit = 15) {
  const r = await pool.query(
    `SELECT h.amount, h.type, h.description, h.created_at
     FROM cashback_history h JOIN clients c ON c.id = h.client_id
     WHERE c.telegram_id = $1 ORDER BY h.created_at DESC LIMIT $2`,
    [telegramId, limit]);
  return r.rows;
}

module.exports = { accrue, spend, refund, getBalance, history, PERCENT };
