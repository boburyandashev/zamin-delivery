# Zamin Delivery — Telegram orqali market yetkazib berish tizimi

Telegram botlari va Mini App asosida qurilgan, to'liq ishlaydigan yetkazib berish (dostavka) platformasi. Mijoz mahsulot tanlab buyurtma beradi, admin buyurtmani ko'radi va tasdiqlaydi, kuryer esa uni yetkazib beradi — barchasi Telegram ichida, alohida ilova o'rnatmasdan.

🔗 **Demo bot:** [@Sohilmarket_bot](https://t.me/Sohilmarket_bot)
🌐 **Mini App domen:** zamindelivery.uz

## Asosiy imkoniyatlar

- **Uch alohida bot — bitta tizim**: mijoz boti (buyurtma berish), admin boti (buyurtmalarni boshqarish, hisobot), kuryer boti (yetkazib berish holatini belgilash).
- **Telegram Mini App (WebApp)**: savat, mahsulotlar katalogi, buyurtmalar tarixi, profil — barchasi Telegram ichida, veb-sahifa sifatida.
- **Xavfsiz avtorizatsiya**: Telegram WebApp `initData` HMAC-SHA256 orqali serverda tekshiriladi (soxta so'rovlarning oldini olish uchun).
- **Vazn asosida dinamik yetkazib berish narxi**: mahsulot nomidan (`10 L`, `1.5л`, `150gr` kabi birliklardan) taxminiy vazn avtomatik hisoblanadi va har 20 kg uchun yetkazib berish narxi bosqichma-bosqich oshadi.
- **Kэшbek (cashback) tizimi**: mijozga har xaridda bonus hisoblanadi, keyingi buyurtmada ishlatiladi.
- **Mijoz ↔ kuryer real vaqt chati**: faol buyurtma davomida ikki tomon bot orqali xabar almashadi, admin nazorat qiladi.
- **Mahsulot nomi bo'yicha aqlli qidiruv**: sinonimlar lug'ati orqali (masalan, turli yozilishdagi nomlar) mos mahsulot topiladi.
- **Mahsulot rasmlari bilan ishlash**: ko'p rasmni bir vaqtda yuklash va avtomatik izoh (caption) biriktirish.
- **Ko'p tillilik**: interfeys bir nechta tilda ishlaydi.
- **Webhook asosida ishlash**: barcha botlar Telegram webhook orqali ulangan (polling emas), bu serverni tezroq va barqaror qiladi.

## Texnologiyalar

| Qatlam | Texnologiya |
|---|---|
| Backend | Node.js, Express |
| Telegram botlar | Telegraf |
| Baza | PostgreSQL |
| Frontend (Mini App) | HTML, CSS, JavaScript (Telegram WebApp SDK) |
| Avtorizatsiya | HMAC-SHA256 (Telegram initData tekshiruvi) |
| Joylashtirish | Ubuntu VPS, Nginx (reverse proxy + SSL), PM2 (process manager) |

## Tuzilma

```
├── mijoz-bot.js        # Mijoz boti — buyurtma berish, tilni tanlash
├── admin-bot.js         # Admin boti — buyurtmalarni ko'rish/boshqarish
├── kuryer-bot.js        # Kuryer boti — yetkazib berish holati
├── server.js            # Mini App backend (Express) — savat, buyurtma, auth
├── webapp/              # Mini App frontend (HTML/JS)
├── chat-relay.js        # Mijoz-kuryer chatini botlar orasida uzatish
├── weight.js            # Mahsulot vazniga qarab yetkazib berish narxini hisoblash
├── cashback.js          # Bonus/keshbek logikasi
├── tgauth.js            # Telegram WebApp initData'ni tekshirish (HMAC)
├── db.js                # PostgreSQL ulanishi
└── synonyms.js          # Mahsulot qidiruvi uchun sinonimlar
```

## Muallif

Bobur Yandashev — Full-stack / Backend dasturchi
GitHub: [@boburyandashev](https://github.com/boburyandashev)

---
*Eslatma: `.env` fayli (bot tokenlari, baza paroli) maxfiy saqlanadi va repo'ga qo'shilmagan (`.gitignore`). Namuna uchun `.env.example` ko'rsatilgan.*
