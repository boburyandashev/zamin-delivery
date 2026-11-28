#!/bin/bash
# Webhook -> eski polling holatiga qaytarish
cd /var/www/dostavka-bot
B=$(ls -d backups/webhook_* 2>/dev/null | tail -1)
[ -n "$B" ] || { echo "❌ zaxira topilmadi"; exit 1; }
echo "Zaxira: $B"
cp "$B/mijoz-bot.js" "$B/admin-bot.js" "$B/kuryer-bot.js" "$B/index.js" .
cp "$B/nginx-default" /etc/nginx/sites-enabled/default && nginx -t && systemctl reload nginx
[ -f "$B/bot-health.sh" ] && cp "$B/bot-health.sh" /root/bot-health.sh
for b in MIJOZ ADMIN KURYER; do
  t=$(grep "^${b}_BOT_TOKEN=" .env | cut -d= -f2)
  curl -s "https://api.telegram.org/bot$t/deleteWebhook" > /dev/null
done
pm2 delete dostavka-web dostavka-bots 2>/dev/null
pm2 start index.js --name dostavka-bot --max-memory-restart 200M
pm2 save
echo "✅ Eski holatga qaytarildi"
