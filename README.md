# Stomatologiya navbati: Telegram bot + mini app

Stomatologiya (tish davolash) klinikasi uchun navbat tizimi. Bemor zalda kutmaydi: botdan raqam oladi,
oldida necha kishi borligini ko'radi, navbati yaqinlashganda bot xabar beradi.

Bosh sahifada bo'limlarning katta rangli tugmalari turadi. Tugma bosilsa, ichida yo'nalishlar chiqadi.
Hammasi bazaga o'zi yoziladi (`src/db/schema.ts` → `DEFAULT_DEPARTMENTS`, `section` ustuni):

| Bo'lim (tugma) | Yo'nalish | Bemorga izoh |
|---|---|---|
| **Stomatologiya** (ko'k) | Terapevt | Tish davolash, plomba |
| | Jarroh | Tish olish |
| | Ortoped | Protez, koronka |
| | Ortodont | Breket, tishni tekislash |
| | Bolalar stomatologi | Bolalar tishi |
| | Gigiyenist | Tish tozalash |
| **Pediatriya** (yashil) | Pediatr | Bolani ko'rik, isitma, yo'tal |
| | Neonatolog | Chaqaloqlar (1 oygacha) |
| **Oftalmologiya** (sariq) | Oftalmolog | Ko'z tekshiruvi, ko'zoynak |
| | Bolalar oftalmologi | Bolalar ko'zi |

Yangi bo'lim qo'shish: `DEFAULT_DEPARTMENTS` ga qator yozing, rangi va ikonkasini
`public/app.js` dagi `SECTION_LOOK` ga yozing.

Bemor qidiruvga "tish olish" deb yozsa ham kerakli shifokor chiqadi (izoh bo'yicha qidiradi).

Bot: **@bemorlar_navbati_bot**

## Kim nima qiladi

| Rol | Imkoniyati |
|---|---|
| **Bemor** | bo'lim va shifokor tanlaydi, raqam oladi, oldida necha kishi borligini ko'radi, bekor qiladi |
| **Shifokor** | o'zi ro'yxatdan o'tadi (bo'lim + xona), o'z navbatini ko'radi: «Keyingisi», «Kelmadi», «Tanaffus» |
| **Registratura** | telefoni yo'q odamga navbat yozadi, hamma navbatlarni ko'radi, bekor qiladi, «kelmadi»ni qaytaradi |
| **Admin** | shifokor arizasini tasdiqlaydi, shifokor qo'shadi, rol beradi |

Bot xabarlari: oldida **3 kishi** qolganda, **1 kishi** qolganda va **navbati kelganda**.
Faqat ism va telefon saqlanadi, kasallik yoki tashxis saqlanmaydi.

## Shifokor qanday qo'shiladi

1. Shifokor botga kiradi → **«Men shifokorman»** tugmasi (yoki `/shifokor`).
2. Ism, **bo'lim (yo'nalish)** va **xona raqamini** yozadi → «Arizani yuborish».
3. Adminga chatda xabar keladi: **✅ Tasdiqlash / ❌ Rad etish**.
4. Tasdiqlansa, shifokorga xabar boradi va ilovada uning navbat ekrani ochiladi.

Rolni faqat admin beradi: shifokor o'zi ariza bera oladi, lekin admin tasdiqlamaguncha uning tugmalari ishlamaydi.

## Birinchi sozlash (admin bo'lish)

1. Botga `/start` yozing: bot sizning Telegram ID raqamingizni aytadi.
2. `.env` faylini oching va `ADMIN_ID=` qatoriga shu raqamni yozing.
3. Botni qayta ishga tushiring (pastda yozilgan). Endi ilovani ochsangiz, admin ekrani chiqadi.

## Kompyuterda ishga tushirish

Kerak: **Node.js 20.12 yoki yangisi** (https://nodejs.org).

```powershell
npm install
```
So'ng **`start-bot.bat`** ni ikki marta bosing. Oyna ochiq tursin: u yopilsa, bot ham to'xtaydi.

`start-bot.bat` quyidagilarni qiladi (`deploy/windows/run.ps1`):
- botni yoqadi, to'xtab qolsa 5 soniyada qayta yoqadi;
- **Cloudflare tunnel** orqali mini app'ni internetga ochadi (Telegram faqat `https` manzilni qabul qiladi);
- ishlab turganda kompyuter uxlab qolmaydi.

> Tunnel har safar **yangi manzil** beradi. Bot uni o'zi topib, chatdagi «Navbat» tugmasini yangilaydi.
> Lekin eski xabarlardagi tugmalar eski manzilga olib boradi: `/start` ni qayta bosish kifoya.
> Haqiqiy ishga tushirishda doimiy manzil kerak (pastda «Serverga qo'yish»).

Log (nima bo'layotgani): `data/bot.log`. Tunnel manzili: `data/webapp-url.txt`.

## Testlar

```powershell
npm test
```
50 ta tekshiruv: raqam berish, bir vaqtda 50 kishi bosishi, «Kelmadi» va qaytarish, tanaffus,
rollar (bemor shifokor tugmasini bosa olmasligi), Telegram imzosi soxtalashtirilmasligi,
100 shifokor va 3000 navbat bilan yuklama, eski bazadan stomatologiya bo'limlariga o'tish. Testlar haqiqiy bazaga tegmaydi (xotirada ishlaydi).

## Kod tuzilishi (ustoz uchun)

```
src/
  main.ts            kirish nuqtasi: baza + server + bot bitta jarayonda
  config.ts          .env dan sozlamalar
  core/
    queue.ts         NAVBAT MANTIQI: hamma qoidalar shu yerda (eng muhim fayl)
    types.ts         turlar: User, Doctor, Ticket, Notice...
    messages.ts      chatga boradigan xabar matnlari
    util.ts          Toshkent kuni, telefon va ismni tozalash
    errors.ts        foydalanuvchiga ko'rsatiladigan xatolar
  db/
    schema.ts        jadvallar (users, departments, doctors, daily_counters, tickets)
    pglite.ts        kompyuterda: data/pgdata papkasidagi Postgres (server kerak emas)
    postgres.ts      serverda: haqiqiy PostgreSQL
  server/
    api.ts           mini app uchun API (/api/...)
    initData.ts      Telegram imzosini tekshirish
  bot/
    bot.ts           /start, /shifokor, admin tasdiqlash tugmalari
    notifier.ts      xabar yuborish
public/              mini app: index.html, style.css, app.js (kutubxonasiz JavaScript)
test/                avtomatik testlar (vitest)
deploy/windows/      kompyuterda doimiy ishlatish skriptlari
```

### Muhim qarorlar

- **Raqam ikki kishiga tushmaydi.** Har shifokor uchun kunlik hisoblagich (`daily_counters`) bitta SQL buyruq bilan
  oshiriladi, ustiga `UNIQUE (doctor_id, day, number)` cheklovi bor. Bir shifokorning navbatiga tegadigan
  hamma amal avval shifokor qatorini qulflaydi (`SELECT ... FOR UPDATE`), shuning uchun bir vaqtda bosilsa ham tartib buzilmaydi.
- **Raqam har kuni 1 dan boshlanadi**, kun Toshkent vaqti bilan hisoblanadi (`util.ts → tashkentDay`).
- **Bemor bitta shifokorga bitta navbat oladi**: qisman unique indeks `tickets_one_active_per_patient`.
- **Kim so'rayotganini server o'zi aniqlaydi.** Mini app har so'rovda Telegram `initData`ni yuboradi,
  server imzoni bot tokeni bilan tekshiradi (`initData.ts`). Rol har amalda `queue.ts` ichida tekshiriladi:
  sahifada tugmani yashirish yetarli emas.
- **«Oldingizda N kishi»** = kutayotganlardan raqami kichiklar (xonadagi odam hisobga kirmaydi, dizayndagidek).
- **«Kelmadi»** bosilsa bemor o'tkazib yuboriladi, keyingisi chaqiriladi. Qaytarilsa, raqami kichik bo'lgani uchun
  keyingi bo'lib chaqiriladi.
- **Tanaffus**: kutayotganlarga xabar boradi, yangi navbat vaqtincha yopiladi.

## Serverga qo'yish (keyinroq)

1. O'zbekistondagi server oling (qonun bo'yicha fuqarolarning shaxsiy ma'lumoti O'zbekistonda saqlanishi kerak,
   haqiqiy bemorlardan oldin tekshiring). Ubuntu, Node.js 20+.
2. Loyihani serverga ko'chiring, `.env` ni to'ldiring:
   - `WEBAPP_URL=https://navbat.sizningdomen.uz` (doimiy manzil, https bilan; masalan Caddy orqali);
   - xohlasangiz `DATABASE_URL=postgres://...` (bo'sh qolsa, `data/pgdata` ishlatiladi).
3. `npm install`, keyin `npm start` ni doimiy ishlatish (systemd yoki pm2).
4. Caddy/nginx `https://navbat...` → `http://127.0.0.1:8790` ga yo'naltiradi.

## Zaxira nusxa

Baza `data/pgdata` papkasida. Nusxa olish uchun: botni to'xtating (oynani yoping), `data/pgdata` papkasini
boshqa joyga nusxalang, botni qayta yoqing. Haftasiga kamida bir marta qiling.

## Maxfiylik

- `.env` (bot tokeni) va `data/` (bemorlar ismi va telefoni) **gitga tushmaydi** (`.gitignore`).
- Tokenni hech kimga yubormang. Tarqalib ketsa: BotFather → `/revoke` → yangi tokenni `.env` ga yozing.

## Hali qilinmagan (birinchi versiyaga kirmaydi)

- Oldindan sanaga yozilish, zaldagi katta ekran, statistika.
- 3D xarita ("12-xona qayerda?") **taxminiy**: xonalar o'ylab topilgan, haqiqiy reja kelmaguncha bemorlarga
  ko'rsatilmaydi. U faqat kompyuterdagi `3d-xarita/` papkasida, ochiq repoga chiqarilmagan.
