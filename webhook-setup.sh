#!/bin/bash
# Polling -> Webhook o'tish. Xato bo'lsa to'xtaydi; orqaga: bash webhook-rollback.sh
set -e
cd /var/www/dostavka-bot

echo "═══ 0. Oldindan tekshiruv ═══"
for f in bots.js web.js; do [ -f "$f" ] || { echo "❌ $f yo'q — avval scp qiling"; exit 1; }; done
grep -q "secretToken" node_modules/telegraf/lib/telegraf.js \
  || { echo "❌ Telegraf secretToken'ni qo'llamaydi"; exit 1; }
other=$(grep -lE "require\('\./(mijoz|admin|kuryer)-bot'\)" *.js | grep -vE '^(index|bots)\.js$' || true)
[ -z "$other" ] || { echo "❌ Bot fayllarini boshqa fayl yuklayapti: $other"; exit 1; }
node --check bots.js && node --check web.js
echo "  ✅ tayyor"

echo "═══ 1. Zaxira ═══"
TS=$(date +%Y%m%d_%H%M)
B=backups/webhook_$TS
mkdir -p "$B"
cp mijoz-bot.js admin-bot.js kuryer-bot.js index.js "$B/"
cp /etc/nginx/sites-enabled/default "$B/nginx-default"
cp /root/bot-health.sh "$B/" 2>/dev/null || true
echo "  ✅ $B"

echo "═══ 2. .env ═══"
grep -q '^WEBHOOK_SECRET=' .env || echo "WEBHOOK_SECRET=$(openssl rand -hex 32)" >> .env
grep -q '^WEBHOOK_PATH='   .env || echo "WEBHOOK_PATH=$(openssl rand -hex 12)"   >> .env
grep -q '^WEBHOOK_DOMAIN=' .env || echo "WEBHOOK_DOMAIN=https://zamindelivery.uz" >> .env
chmod 600 .env
echo "  ✅ maxfiy kalitlar yaratildi (ekranga chiqarilmaydi)"

echo "═══ 3. Bot fayllari: launch -> export ═══"
python3 - << 'PY'
import re
for f in ['mijoz-bot.js', 'admin-bot.js', 'kuryer-bot.js']:
    s = open(f, encoding='utf-8').read()
    if 'module.exports = bot;' in s:
        print('  ⚠️ ', f, 'allaqachon'); continue
    n = s.count('bot.launch();')
    if n != 1:
        raise SystemExit(f'  ❌ {f}: bot.launch() soni {n} (1 bo\'lishi kerak)')
    s = s.replace('bot.launch();', 'module.exports = bot;', 1)
    s = re.sub(r"^process\.once\('SIG(?:INT|TERM)',\s*\(\)\s*=>\s*bot\.stop\('SIG(?:INT|TERM)'\)\);[ \t]*\n?",
               '', s, flags=re.M)
    open(f, 'w', encoding='utf-8').write(s)
    print('  ✅', f)
PY
for f in mijoz-bot.js admin-bot.js kuryer-bot.js; do node --check "$f"; done

cat > index.js << 'JS'
// ESKIRGAN. Endi ikki alohida jarayon: web.js (Mini App) va bots.js (webhook).
console.error("index.js eskirgan: pm2 'dostavka-web' (web.js) va 'dostavka-bots' (bots.js) ishlating");
process.exit(1);
JS

echo "═══ 4. Nginx: /tg/ -> 3002 ═══"
python3 - << 'PY'
p = '/etc/nginx/sites-enabled/default'
s = open(p).read()
if 'location /tg/' in s:
    print("  ⚠️  allaqachon"); raise SystemExit(0)
i = s.find('server_name zamindelivery.uz')
j = s.find('location / {', i)
if i < 0 or j < 0:
    raise SystemExit("  ❌ zamindelivery bloki topilmadi")
block = ("location /tg/ {\n"
         "        proxy_pass http://127.0.0.1:3002;\n"
         "        proxy_set_header Host $host;\n"
         "        proxy_set_header X-Real-IP $remote_addr;\n"
         "        client_max_body_size 2m;\n"
         "    }\n\n    ")
open(p, 'w').write(s[:j] + block + s[j:])
print("  ✅ qo'shildi")
PY
nginx -t
systemctl reload nginx

echo "═══ 5. PM2: ikki alohida jarayon ═══"
pm2 delete dostavka-bot 2>/dev/null || true
pm2 start web.js  --name dostavka-web  --max-memory-restart 200M
pm2 start bots.js --name dostavka-bots --max-memory-restart 200M
pm2 save

echo "═══ 6. Health-check yangilash ═══"
cat > /root/bot-health.sh << 'SH'
#!/bin/bash
for n in dostavka-web dostavka-bots; do
  st=$(pm2 jlist 2>/dev/null | python3 -c "
import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$n': print(p['pm2_env']['status']); break
" 2>/dev/null)
  if [ "$st" != "online" ]; then
    echo "$(date) — $n status=$st, restart" >> /root/bot-health.log
    pm2 restart "$n"
  fi
done
SH
chmod +x /root/bot-health.sh

echo "═══ 7. Tekshiruv ═══"
sleep 8
pm2 status | grep -E "dostavka"
echo
echo "Webhook holati:"
curl -s 127.0.0.1:3002/health | python3 -m json.tool
echo
curl -s -o /dev/null -w "Mini App API: %{http_code}\n" https://zamindelivery.uz/api/products
echo
echo "✅ Tayyor. Muammo bo'lsa: bash webhook-rollback.sh"
