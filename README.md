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
| **Bemor** | bo'limni tanlaydi (Stomatologiya, Pediatriya...), ichida shifokorlarni rasmi, yulduzi va bugungi navbati bilan ko'radi, raqam oladi, qabuldan keyin baho beradi |
| **Shifokor** | o'zi ro'yxatdan o'tadi (rasm + bo'lim + xona), o'z navbatini ko'radi: «Keyingisi», «Kelmadi», «Tanaffus»; «Profilim»da bemorlar ko'radigan sahifasi va rasmni almashtirish |
| **Registratura** | telefoni yo'q odamga navbat yozadi, hamma navbatlarni ko'radi, bekor qiladi, «kelmadi»ni qaytaradi |
| **Admin** | shifokor arizasini tasdiqlaydi, shifokor qo'shadi, rol beradi |

Bot xabarlari: oldida **3 kishi** qolganda, **1 kishi** qolganda, **navbati kelganda** va qabul tugagach
**«Shifokorni baholang»** (1–5 yulduz tugmalari).
Faqat ism va telefon saqlanadi, kasallik yoki tashxis saqlanmaydi.

### Yulduzlar (baho) qanday ishlaydi

- Baho faqat **haqiqiy qabuldan keyin**: shifokor «Keyingisi»ni bosib, bemorning qabuli tugagach beriladi.
  Navbat olmagan yoki hali kutayotgan odam baho bera olmaydi (server tekshiradi).
- **Bitta bemor bitta shifokorga bitta baho**. Qayta kelib baholasa, eski bahosi almashadi, qo'shilmaydi.
- Shifokor o'ziga baho bera olmaydi; qabuldan 7 kun o'tgach baho berib bo'lmaydi.
- Shifokor sahifasida: o'rtacha reyting, nechta bemor qabul qilgani va nechta kishi baholagani.

### Shifokor rasmi

Telefon rasmni o'zi 512×512 ga kichraytirib yuboradi (~60 KB). Server faqat JPEG ni qabul qiladi va
rasm ichidagi qo'shimcha ma'lumotlarni (EXIF: GPS joylashuv, telefon modeli) olib tashlaydi.
Rasm bazada saqlanadi (`doctors.photo`), shuning uchun zaxira nusxaga ham kiradi.

### Vaqtga yozilish (zalda kutmaslik uchun)

Maqsad: zalda 10–15 kishi o'tirmasin. Bemor jonli navbat olmaydi, **aniq vaqtga yoziladi**.

- **Xizmat → kun → vaqt.** Bemor avval nima qilishini tanlaydi (Ko'rik 20 daq, Plomba 40 daq, Tish olish
  30 daq...), keyin 7 kun ichidan kunni, keyin bo'sh vaqtni. Ilova faqat shu ish sig'adigan vaqtlarni
  ko'rsatadi: obedni kesib o'tmaydi, ish tugashidan oshmaydi, boshqa bemorga to'qnashmaydi. Bilmasa,
  «Ko'rik» ni tanlaydi.
- **30 daqiqa oldin keladi.** "Soat 10:40 ga yozildingiz, klinikaga 10:10 gacha keling."
- **Xizmatlar va vaqtlarni admin kiritadi** («Shifokorlar → Xizmatlar va vaqtlar»). Hozirgi vaqtlar
  taxminiy: shifokorlardan so'rab to'g'rilash kerak.
- **Shifokor vaqtni o'zgartira oladi.** Bemor ichkarida cho'zilsa: «+15 daq» / «+30 daq». Navbatdagi
  bemorni bosib, qabul qancha davom etishini oldindan belgilaydi (masalan plomba emas, kanal: 1 soat).
- **Kechiksa:** keyingi bemorning vaqti 25 daqiqadan ko'p surilsa, bot "Qabulingiz biroz surildi, yangi
  vaqt 11:20" deb yozadi.
- **Ertaroq bo'shasa:** oldingi bemorlar tez chiqsa yoki bekor qilsa, keyingisiga "Xushxabar: navbatingiz
  ertaroq keldi!" boradi, lekin **faqat yangi vaqtgacha kamida 1 soat bo'lsa** (yo'lga chiqishga ulgursin).
  Ulgurmasa, "Ulgurmayman, eski vaqtimda kelaman" tugmasini bosadi: eski vaqti unga saqlanib qoladi.
- **Eslatma:** qabuldan 1,5 soat oldin bot eslatadi. Navbat yaqinlashganda "Siz keyingisiz", shifokor
  «Keyingisi» ni bosganda "Navbatingiz keldi, hozir kiring!".
- **Bitta bemor:** bitta shifokorga bitta yozilish, hammasi bo'lib 3 tagacha.
- **Registratura** telefoni yo'q bemorni eng yaqin bo'sh vaqtga yozadi; kun to'lgan bo'lsa ham oxiriga
  qo'sha oladi.
- **Maxfiylik:** bemor qaysi xizmatni tanlagani saqlanmaydi, faqat necha daqiqa davom etishi.

### Ish vaqti

Har shifokorning o'z jadvali bor. Boshida hammaga bir xil: **Du–Sh, 09:00–17:00, obed 12:30–13:30**.
Shifokor buni «Profilim → Ish vaqtini o'zgartirish» da, admin esa shifokor sahifasida o'zgartiradi.
Server har daqiqada kunni qayta hisoblab chiqadi va kerakli xabarlarni yuboradi.
- Telegrami hali ulanmagan shifokorga bemorlar navbat ololmaydi (uni «Keyingisi» bilan yurgizadigan odam yo'q).

## Shifokor qanday qo'shiladi

1. Shifokor botga kiradi → **«Men shifokorman»** tugmasi (yoki `/shifokor`).
2. **Rasmini yuklaydi**, ism, **bo'lim (yo'nalish)** va **xona raqamini** yozadi → «Arizani yuborish».
3. Adminga chatda xabar keladi: **✅ Tasdiqlash / ❌ Rad etish**.
4. Tasdiqlansa, shifokorga xabar boradi va ilovada uning navbat ekrani ochiladi.

Rolni faqat admin beradi: shifokor o'zi ariza bera oladi, lekin admin tasdiqlamaguncha uning tugmalari ishlamaydi.

## Birinchi sozlash (admin bo'lish)

1. Botga `/start` yozing: bot sizning Telegram ID raqamingizni aytadi.
2. Serverdagi `/opt/navbat-bot/.env` faylida `ADMIN_ID=` qatoriga shu raqamni yozing.
3. Botni qayta yoqing: `systemctl restart navbat-bot`. Endi ilovani ochsangiz, admin ekrani chiqadi.

## Kompyuterda ishga tushirish (sinash uchun)

Bot hozir serverda ishlaydi (pastda «Server»). Kompyuterda faqat sinash uchun, boshqa test bot tokeni bilan yoqing.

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
    schedule.ts      ish vaqti, bo'sh vaqtlar va kun rejasi (bazasiz, alohida tekshiriladi)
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
deploy/              server: install.sh, update.sh, systemd xizmati, Caddy
deploy/windows/      kompyuterda ishlatish skriptlari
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

## Server (bot hozir shu yerda ishlaydi)

Bot sartaroshxona va quiz botlari turgan Hetzner serverida ishlaydi, kompyuter o'chsa ham to'xtamaydi.

| | |
|---|---|
| Mini app manzili (o'zgarmaydi) | https://navbat.95-217-239-52.sslip.io |
| Papka | `/opt/navbat-bot` (baza: `data/pgdata`, sozlama: `.env`) |
| Xizmat | `navbat-bot` (systemd), https: Caddy (`/etc/caddy/sites/navbat.caddy`) |
| Kirish | `ssh -i ~/.ssh/quizbot_server root@95.217.239.52` |

**BotFather → Main App** manzili: `https://agulomov-11.github.io/navbat-bot/` (GitHub Pages, `docs/index.html`).
Telegram sslip.io manzilini Main App uchun qabul qilmadi, shuning uchun Pages sahifasi bemorni darhol serverdagi
mini app'ga o'tkazadi (Telegram ma'lumotlari manzil bilan birga o'tadi). Bemorlarga link:
https://t.me/bemorlar_navbati_bot?startapp

**Kodni yangilash:** o'zgarishni GitHub'ga (`main`) yuklang, keyin serverda:
```bash
bash /opt/navbat-bot/deploy/update.sh
```

**Log (nima bo'layotgani):** `journalctl -u navbat-bot -f` yoki `/opt/navbat-bot/data/bot.log`.

**Qayta yoqish / to'xtatish:** `systemctl restart navbat-bot` / `systemctl stop navbat-bot`.

**Yangi serverga o'rnatish** (root sifatida): `deploy/install.sh` hammasini qiladi: Node.js, kod, xizmat, https manzil.
```bash
curl -fsSL https://raw.githubusercontent.com/agulomov-11/navbat-bot/main/deploy/install.sh | bash
```
So'ng `.env` ni `/opt/navbat-bot` ga yuklab (`WEBAPP_URL` ga skript aytgan manzilni yozing), skriptni qayta ishga tushiring.

**Kompyuterda yoqilmaydi:** kompyuterdagi `data/serverda.txt` fayli `start-bot.bat` ni to'xtatadi, chunki bitta token
ikki joyda ishlay olmaydi. Kompyuterga qaytarish kerak bo'lsa: serverdagi botni to'xtating, bazani ko'chirib oling,
shu faylni o'chiring.

> Qonun: O'zbekiston fuqarolarining shaxsiy ma'lumoti O'zbekistondagi serverda saqlanishi kerak.
> Hetzner serveri Finlyandiyada. Haqiqiy bemorlardan oldin buni tekshiring.

## Zaxira nusxa

Baza serverda `/opt/navbat-bot/data/pgdata` papkasida. Nusxa olish (o'z kompyuteringizdan):
```bash
ssh -i ~/.ssh/quizbot_server root@95.217.239.52 "systemctl stop navbat-bot && tar czf /root/navbat-baza.tgz -C /opt/navbat-bot/data pgdata && systemctl start navbat-bot"
scp -i ~/.ssh/quizbot_server root@95.217.239.52:/root/navbat-baza.tgz .
```
Haftasiga kamida bir marta qiling.

## Maxfiylik

- `.env` (bot tokeni) va `data/` (bemorlar ismi va telefoni) **gitga tushmaydi** (`.gitignore`).
- Tokenni hech kimga yubormang. Tarqalib ketsa: BotFather → `/revoke` → yangi tokenni `.env` ga yozing.

## Hali qilinmagan (birinchi versiyaga kirmaydi)

- Oldindan sanaga yozilish, zaldagi katta ekran, statistika.
- 3D xarita ("12-xona qayerda?") **taxminiy**: xonalar o'ylab topilgan, haqiqiy reja kelmaguncha bemorlarga
  ko'rsatilmaydi. U faqat kompyuterdagi `3d-xarita/` papkasida, ochiq repoga chiqarilmagan.
