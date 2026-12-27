// Stomatologiya navbati: mini app (Telegram Web App).
// Oddiy JavaScript, kutubxonasiz. Tuzilishi:
//   1. Yordamchilar (DOM, ikonkalar, API, xabar)
//   2. Kun/tun rejimi
//   3. Ekranlar orasida yurish (navigatsiya)
//   4. Ekranlar: bemor, shifokor, registratura, admin
//
// Muhim: sahifa faqat ko'rsatadi. Kim nima qila olishini server tekshiradi.
"use strict";

const tg = window.Telegram && window.Telegram.WebApp;
const $ = (id) => document.getElementById(id);

// =====================================================================
// 1. YORDAMCHILAR
// =====================================================================

/** Element yasash: h("div", { class: "card", onclick: fn }, "matn", boshqaElement) */
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") el.className = value;
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "value") el.value = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    // Matn har doim textContent sifatida qo'shiladi: bemor ismidagi belgi kod bo'lib ishlamaydi
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

const ICON = {
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  home: '<path d="M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>',
  moon: '<path d="M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>',
  ticket: '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4z"/><path d="M14 6v2M14 11v2M14 16v2"/>',
  doctors: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3a6.5 6.5 0 0 1 3.5 5.7"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  steto: '<path d="M5 3v6a5 5 0 0 0 10 0V3"/><path d="M10 14v2a5 5 0 0 0 10 0v-3"/><circle cx="20" cy="11" r="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  // yo'nalishlar (bazadagi departments.icon shu nomlardan biri)
  koz: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  chaqaloq: '<circle cx="12" cy="9" r="5"/><path d="M10 9v.01M14 9v.01M5 21c1-4 4-6 7-6s6 2 7 6M12 4c0-1 1-2 2-2"/>',
  tish: '<path d="M12 6c-2-2-7-2-7 3 0 3 1.5 4 2 8 .3 2.5.8 4 2 4 1.8 0 1-6 3-6s1.2 6 3 6c1.2 0 1.7-1.5 2-4 .5-4 2-5 2-8 0-5-5-5-7-3z"/>',
  jarroh: '<path d="M18 2l4 4M17 7l3-3M19 9L9 19l-4 1 1-4L16 6zM14 8l2 2M11 11l2 2"/>',
  toj: '<path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/>',
  breket: '<rect x="3" y="7" width="18" height="10" rx="3"/><path d="M3 12h18M8 10v4M12 10v4M16 10v4"/>',
  bola: '<circle cx="12" cy="12" r="9"/><path d="M9 10v.01M15 10v.01M8 14c2 3 6 3 8 0"/>',
  tozalash: '<path d="M11 3l1.8 4.2L17 9l-4.2 1.8L11 15l-1.8-4.2L5 9l4.2-1.8z"/><path d="M18 14l.8 1.7 1.7.8-1.7.8L18 19l-.8-1.7-1.7-.8 1.7-.8z"/>',
};

/** SVG ikonka (faqat o'zimizning ICON ro'yxatidan, shuning uchun innerHTML xavfsiz). */
function icon(name, size = 24, color = "currentColor") {
  const span = document.createElement("span");
  span.style.display = "inline-flex";
  span.innerHTML =
    `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" ` +
    `stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[name] || ICON.tish}</svg>`;
  return span;
}

/** "+998905550123" -> "+998 90 555 01 23" */
function formatPhone(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (d.length !== 12) return phone || "";
  return `+${d.slice(0, 3)} ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
}

let toastTimer = null;
function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

function haptic(type) {
  try {
    if (type === "light") tg.HapticFeedback.impactOccurred("light");
    else tg.HapticFeedback.notificationOccurred(type); // success | warning | error
  } catch (e) { /* eski Telegram'da yo'q */ }
}

/** "Ha / Yo'q" so'rash */
function ask(text) {
  return new Promise((resolve) => {
    if (tg && tg.isVersionAtLeast && tg.isVersionAtLeast("6.2")) tg.showConfirm(text, resolve);
    else resolve(window.confirm(text));
  });
}

/** Serverga so'rov. Telegram imzosi (initData) har so'rovga qo'shiladi. */
async function api(path, body) {
  let res;
  try {
    res = await fetch("/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", "X-Init-Data": tg ? tg.initData : "" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    throw new Error("Internet bilan aloqa yo‘q. Qayta urinib ko‘ring.");
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* bo'sh javob */ }
  if (!res.ok) throw new Error((data && data.message) || "Xatolik yuz berdi.");
  return data;
}
const get = (path, params) => api(path + (params ? "?" + new URLSearchParams(params) : ""));

/**
 * Tugma bosilganda: ikki marta bosilmasin, xato bo'lsa ko'rsatilsin.
 * "busy" butun sahifa uchun bitta: amal tugamaguncha boshqa tugma ham, ekranni
 * yangilash ham ishlamaydi. Aks holda yangilangan (yangi) "Keyingisi" tugmasini
 * ikkinchi marta bosib, bitta bemorni o'tkazib yuborish mumkin bo'lardi.
 */
let busy = false;
function act(fn) {
  return async (event) => {
    if (busy) return;
    busy = true;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await fn();
    } catch (err) {
      haptic("error");
      toast(err.message);
    } finally {
      busy = false;
      button.disabled = false;
    }
  };
}

/** Shifokor rasmi (yumaloq). Rasm bo'lmasa: ism bosh harflari rangli doirada. */
function avatar(d, size = 56) {
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.36)}px`;
  if (d.photoUrl) return h("img", { class: "avatar", src: d.photoUrl, alt: "", loading: "lazy", style });
  const letters = String(d.fullName || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const hues = [217, 152, 265, 24, 190, 330];
  const hue = hues[(d.id || 0) % hues.length];
  return h("span", { class: "avatar", style: `${style};background:linear-gradient(135deg,hsl(${hue} 70% 52%),hsl(${hue + 25} 75% 38%))` }, letters);
}

/** Yulduz (bo'yalgan yoki bo'sh). */
function starIcon(on, size = 18) {
  const span = icon("star", size, on ? "#f5a800" : "var(--bd)");
  if (on) span.querySelector("svg").setAttribute("fill", "#f5a800");
  return span;
}

/** "★ 4.8 (23)" yoki "Yangi shifokor" */
function ratingLine(d) {
  if (!d.rating) return h("span", { class: "rating new" }, "Yangi shifokor");
  return h("span", { class: "rating" }, starIcon(true, 16), h("b", {}, d.rating.toFixed(1)), ` (${d.ratingCount})`);
}

/** Telefondagi rasmni kvadrat qilib kesadi va kichraytiradi (512x512 JPEG, ~60 KB). */
async function photoFromFile(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error("Rasm faylini tanlang.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(new Error("Rasm ochilmadi. Boshqa rasm tanlang."));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const size = Math.min(512, side);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    canvas.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    let quality = 0.86;
    let data = canvas.toDataURL("image/jpeg", quality);
    while (data.length > 380000 && quality > 0.4) { quality -= 0.15; data = canvas.toDataURL("image/jpeg", quality); }
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Galereya yoki kamerani ochadi. Rasm tanlansa, tayyor (kichraytirilgan) rasmni qaytaradi,
 * tanlamay yopsa null. Shuning uchun uni act() ichida emas, alohida chaqiramiz.
 */
function pickPhoto() {
  return new Promise((resolve, reject) => {
    const input = h("input", { type: "file", accept: "image/*", style: "display:none" });
    input.addEventListener("change", () => {
      const file = input.files && input.files[0];
      input.remove();
      if (file) photoFromFile(file).then(resolve, reject);
      else resolve(null);
    });
    input.addEventListener("cancel", () => { input.remove(); resolve(null); });
    document.body.append(input);
    input.click();
  });
}

/** Rasm tanlatib, serverga yuboradi ("/doctor/photo" yoki admin uchun "/admin/doctors/5/photo"). */
async function choosePhotoAndSend(path) {
  let photo;
  try {
    photo = await pickPhoto();
  } catch (err) {
    toast(err.message);
    return false;
  }
  if (!photo || busy) return false;
  busy = true;
  try {
    await api(path, { photo });
    haptic("success");
    toast("Rasm saqlandi.");
    return true;
  } catch (err) {
    haptic("error");
    toast(err.message);
    return false;
  } finally {
    busy = false;
  }
}

const btn = (cls, text, onclick) => h("button", { type: "button", class: "btn " + cls, onclick }, text);
const title = (text, lead) => h("div", {}, h("h1", {}, text), lead ? h("p", { class: "lead" }, lead) : null);
const spacer = () => h("div", { class: "spacer" });
const loading = () => h("div", { class: "loading" }, h("span", { class: "spinner" }), "Yuklanmoqda…");

// =====================================================================
// 2. KUN / TUN REJIMI
// Birinchi ochilganda Telegram mavzusiga mos, keyin tanlov eslab qolinadi.
// =====================================================================

const THEME_KEY = "navbat-tun";

function isNight() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "1") return true;
    if (saved === "0") return false;
  } catch (e) { /* localStorage yopiq bo'lishi mumkin */ }
  return Boolean(tg && tg.colorScheme === "dark");
}

function paintTheme() {
  const night = isNight();
  document.documentElement.classList.toggle("night", night);
  document.documentElement.classList.toggle("day", !night);
  const button = $("theme");
  button.replaceChildren(icon(night ? "moon" : "sun", 22), night ? "Tun" : "Kun");
  button.setAttribute("aria-label", night ? "Kunduzgi rejimga o‘tish" : "Tungi rejimga o‘tish");
  paintTelegramColors();
}

/** Telegram'ning o'z yuqori paneli va fonini sahifa rangiga moslash. */
function paintTelegramColors() {
  if (!tg) return;
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const tones = { blue: css("--bl"), yellow: "#ffc814", green: "#0f733a", red: "#c0271d" };
  const tone = (document.body.className.match(/tone-(\w+)/) || [])[1];
  try { tg.setHeaderColor(css("--card")); } catch (e) {}
  try { tg.setBackgroundColor(tones[tone] || css("--bg")); } catch (e) {}
  try { tg.setBottomBarColor(tones[tone] || css("--bg")); } catch (e) {}
}

/**
 * Kun/tun sekin almashadi: yangi rang tugmadan doira bo'lib butun ekranga yoyiladi.
 * Brauzer View Transitions'ni bilmasa, ranglar shunchaki sekin o'zgaradi.
 */
function switchTheme(event) {
  try { localStorage.setItem(THEME_KEY, isNight() ? "0" : "1"); } catch (e) {}
  haptic("light");

  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (calm) { paintTheme(); return; }

  if (!document.startViewTransition) {
    const root = document.documentElement;
    root.classList.add("theme-fade");
    paintTheme();
    setTimeout(() => root.classList.remove("theme-fade"), 700);
    return;
  }

  // Doira markazi — bosilgan tugma, radiusi — eng uzoq burchakkacha
  const box = event.currentTarget.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

  document.startViewTransition(paintTheme).ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
      { duration: 900, easing: "cubic-bezier(.45, 0, .25, 1)", pseudoElement: "::view-transition-new(root)" },
    );
  }).catch(() => {});
}

$("theme").addEventListener("click", switchTheme);

// =====================================================================
// 3. NAVIGATSIYA
// Ekranlar to'plami (stack): go() yangi ekran ochadi, back() orqaga qaytadi.
// Har ekran funksiyasi birinchi argument sifatida "s" oladi: s.alive = ekran hali ochiqmi.
// =====================================================================

const nav = { stack: [], current: null };
const app = { me: null, departments: null, startRole: new URLSearchParams(location.search).get("r") };

// Ekran almashganda yengil harakat: oldinga - o'ngdan, orqaga - chapdan, bo'limlar - sekin paydo bo'ladi
function go(screen, ...args) { nav.stack.push([screen, args]); render("fwd"); }
function replace(screen, ...args) { nav.stack[nav.stack.length - 1] = [screen, args]; render("fade"); }
function reset(screen, ...args) { nav.stack = [[screen, args]]; render("fade"); }
function back() {
  if (nav.stack.length > 1) { haptic("light"); nav.stack.pop(); render("back"); }
  else if (tg) tg.close();
}
/** Bosh sahifaga: to'plamning birinchi ekraniga qaytadi. */
function home() {
  if (nav.stack.length > 1) { haptic("light"); nav.stack = [nav.stack[0]]; render("back"); }
}

async function render(motion = "fade") {
  if (nav.current) {
    nav.current.alive = false;
    clearInterval(nav.current.timer);
  }
  const s = { alive: true, timer: null, motion };
  nav.current = s;
  const [screen, args] = nav.stack[nav.stack.length - 1];
  paintNav();
  paintTabbar(screen);
  window.scrollTo(0, 0);
  try {
    await screen(s, ...args);
  } catch (err) {
    view(s, {
      body: [spacer(), title("Ochilmadi", err.message), spacer()],
      foot: [btn("primary", "Qayta urinish", () => render())],
    });
  }
}

/** Har N millisekundda yangilab turish (ekran yopilganda o'zi to'xtaydi). */
function every(s, ms, fn) {
  clearInterval(s.timer);
  s.timer = setInterval(() => { if (s.alive && !busy && !document.hidden) fn().catch(() => {}); }, ms);
}

/** Ekranni chizish. */
function view(s, { sub = "mini ilova", tone = "", body = [], foot = [] }) {
  if (!s.alive) return;
  $("sub").textContent = sub;
  document.body.className = tone ? "tone-" + tone : "";
  const main = $("main");
  main.replaceChildren(...body.flat().filter(Boolean));
  $("foot").replaceChildren(...foot.flat().filter(Boolean));
  // Harakat faqat ekran birinchi chizilganda (har 5 soniyalik yangilanishda emas)
  if (s.motion) {
    main.classList.remove("enter-fwd", "enter-back", "enter-fade");
    void main.offsetWidth; // animatsiyani qaytadan boshlash uchun
    main.classList.add("enter-" + s.motion);
    s.motion = null;
  }
  paintTelegramColors();
}

/**
 * Pastdagi menyu (haqiqiy ilovalardagidek). Faqat asosiy ekranlarda ko'rinadi,
 * ichkariga kirilganda o'rnini "‹ Orqaga" egallaydi.
 */
function tabsForRole() {
  const me = app.me;
  if (!me || !me.user) return [];
  const role = me.user.role;
  if (role === "admin") {
    return [
      [screenPatient, "Bosh sahifa", "home"],
      [screenAdmin, "Shifokorlar", "doctors"],
      [screenReg, "Navbatlar", "list"],
      me.doctor && [screenDoctor, "Qabulim", "steto"],
    ].filter(Boolean);
  }
  if (role === "shifokor" && me.doctor) return [[screenDoctor, "Qabulim", "steto"], [screenMyProfile, "Profilim", "person"]];
  if (role === "registratura") return [];
  return [[screenPatient, "Bosh sahifa", "home"], [screenMyTickets, "Navbatim", "ticket"], [screenAllDoctors, "Shifokorlar", "doctors"]];
}

function paintTabbar(current) {
  const bar = $("tabbar");
  const tabs = nav.stack.length === 1 ? tabsForRole() : [];
  if (!tabs.some(([screen]) => screen === current)) {
    bar.hidden = true;
    return;
  }
  const hasTicket = app.me && app.me.tickets && app.me.tickets.some((t) => t.status === "waiting" || t.status === "called");
  bar.hidden = false;
  bar.replaceChildren(...tabs.map(([screen, label, ic]) => {
    const on = screen === current;
    return h("button", {
      type: "button", class: on ? "on" : "", "aria-current": on ? "page" : null,
      onclick: () => { if (!on) { try { tg.HapticFeedback.selectionChanged(); } catch (e) {} reset(screen); } },
    }, h("span", { class: "tab-ic" }, icon(ic, 24), screen === screenMyTickets && hasTicket && h("i", { class: "dot" })), label);
  }));
}

/**
 * Tepadagi tugmalar: ichkarida bo'lsa "‹ Orqaga" (yozuvi bilan, ko'rinib tursin),
 * 2 qadamdan chuqur bo'lsa yana "Bosh sahifa" (uycha). Telegram'ning o'z orqaga tugmasi ham ishlaydi.
 */
function paintNav() {
  const canBack = nav.stack.length > 1;
  $("logo").hidden = canBack;
  const button = $("nav");
  if (canBack) button.replaceChildren(icon("back", 24), "Orqaga");
  else button.replaceChildren(icon("close", 24));
  button.hidden = !canBack && Boolean(tg && tg.initData); // Telegram ichida yopish tugmasi uning o'zida bor
  button.classList.toggle("with-text", canBack);
  button.setAttribute("aria-label", canBack ? "Orqaga" : "Yopish");
  $("home").hidden = nav.stack.length <= 2;
  if (tg && tg.BackButton) canBack ? tg.BackButton.show() : tg.BackButton.hide();
}
$("nav").addEventListener("click", back);
$("home").replaceChildren(icon("home", 24));
$("logo").replaceChildren(icon("tish", 22, "#fff"));
$("home").addEventListener("click", home);
if (tg && tg.BackButton) tg.BackButton.onClick(back);

// Kompyuterda Esc tugmasi ham orqaga qaytaradi (yozuv maydonida emas bo'lsa)
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && nav.stack.length > 1 && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) back();
});

// Telefonda ekranning chap chetidan o'ngga surilsa, orqaga qaytadi (iPhone'dagidek)
let swipe = null;
document.addEventListener("touchstart", (e) => {
  const t = e.touches[0];
  swipe = e.touches.length === 1 && t.clientX < 28 && nav.stack.length > 1 ? { x: t.clientX, y: t.clientY } : null;
}, { passive: true });
document.addEventListener("touchend", (e) => {
  if (!swipe) return;
  const t = e.changedTouches[0];
  if (t.clientX - swipe.x > 80 && Math.abs(t.clientY - swipe.y) < 60) back();
  swipe = null;
}, { passive: true });

async function loadMe() {
  app.me = await get("/me");
  return app.me;
}
async function departments() {
  if (!app.departments) app.departments = await get("/departments");
  return app.departments;
}
const roleSub = () => {
  const role = app.me && app.me.user && app.me.user.role;
  return role === "admin" ? "admin" : role === "registratura" ? "registratura" : "mini ilova";
};

// =====================================================================
// 4. EKRANLAR
// =====================================================================

/** Kirish: kim ekaniga qarab kerakli ekranni ochadi. */
async function screenHome(s) {
  view(s, { body: [loading()] });
  const me = await loadMe();
  if (!me.user) return replace(screenRegister);

  const role = me.user.role;
  const wantsDoctor = app.startRole === "shifokor";
  app.startRole = null; // faqat bir marta
  if (wantsDoctor && !me.doctor && (role === "bemor" || role === "admin")) {
    return replace(me.request ? screenPending : screenDoctorSignup);
  }
  if (role === "shifokor") return replace(me.doctor ? screenDoctor : screenNoProfile);
  if (role === "registratura") return replace(screenReg);
  // Admin ham avval bosh sahifani ko'radi; admin bo'limlari pastki menyuda
  if (role === "admin") return replace(screenPatient);
  if (me.request) return replace(screenPending);

  const active = me.tickets.filter((t) => t.status === "waiting" || t.status === "called");
  if (active.length === 1) {
    nav.stack = [[screenPatient, []], [screenTicket, [active[0].id]]];
    return render();
  }
  replace(screenPatient);
}

function screenNoTelegram(s) {
  view(s, {
    body: [spacer(), title("Botdan oching", "Bu sahifa Telegram ichida, stomatologiya navbat boti orqali ochiladi."), spacer()],
  });
}

/** "Tanishib olaylik": ism va telefon (bir marta). */
function screenRegister(s) {
  const tu = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user) || {};
  const name = h("input", {
    class: "field", autocomplete: "name", "aria-label": "Ism va familiya",
    value: [tu.first_name, tu.last_name].filter(Boolean).join(" "),
  });
  const phone = h("input", {
    class: "field", type: "tel", inputmode: "tel", autocomplete: "tel",
    placeholder: "+998 90 123 45 67", "aria-label": "Telefon raqami",
  });
  const canAskContact = tg && tg.isVersionAtLeast && tg.isVersionAtLeast("6.9");

  view(s, {
    body: [
      title("Tanishib olaylik", "Buni faqat bir marta to‘ldirasiz."),
      h("div", { class: "label" }, "Ism va familiya"), name,
      h("div", { class: "label" }, "Telefon raqami"), phone,
      canAskContact &&
        btn("", "Raqamni Telegramdan olish", () =>
          tg.requestContact((ok, result) => {
            const contact = result && result.responseUnsafe && result.responseUnsafe.contact;
            if (ok && contact && contact.phone_number) phone.value = formatPhone(contact.phone_number);
            else toast("Raqamni o‘zingiz yozing.");
          })),
      spacer(),
      h("div", { class: "note" }, "Faqat ism va telefon saqlanadi. Kasallik haqida so‘ramaymiz."),
    ],
    foot: [
      btn("primary", "Davom etish", act(async () => {
        await api("/register", { fullName: name.value, phone: phone.value });
        haptic("success");
        reset(screenHome);
      })),
    ],
  });
}

// ---------------------------------------------------------------- BEMOR

/** Bosh sahifadagi katta tugmalarning ikonkasi va rangi. Yangi bo'lim qo'shilsa, shu yerga yoziladi. */
const SECTION_LOOK = {
  Stomatologiya: { icon: "tish", tone: "blue" },
  Pediatriya: { icon: "bola", tone: "green" },
  Oftalmologiya: { icon: "koz", tone: "yellow" },
};

/** Yo'nalishlarni bo'limlarga ajratadi: [{ name: "Stomatologiya", deps: [...] }, ...] (bazadagi tartibda). */
function groupBySection(deps) {
  const groups = [];
  for (const d of deps) {
    let group = groups.find((g) => g.name === d.section);
    if (!group) groups.push((group = { name: d.section, deps: [] }));
    group.deps.push(d);
  }
  return groups;
}

const RATE_SKIP_KEY = "navbat-baho-keyin";
function skippedRatings() {
  try { return JSON.parse(localStorage.getItem(RATE_SKIP_KEY) || "[]"); } catch (e) { return []; }
}

/**
 * "Qabul qanday o'tdi?" kartasi: 5 ta yulduz. Faqat haqiqatan qabulda bo'lgan bemorga chiqadi
 * (server tekshiradi), bitta bemor bitta shifokorga bitta baho beradi.
 */
function rateCard(r, onDone) {
  const card = h("div", { class: "rate-card" });
  const send = (stars) => act(async () => {
    await api(`/tickets/${r.ticketId}/rate`, { stars });
    haptic("success");
    card.replaceChildren(h("div", { class: "rate-thanks" }, starIcon(true, 28), h("b", {}, "Rahmat!"),
      h("span", {}, `Bahoingiz ${r.doctorName}ga yetkazildi.`)));
    if (onDone) setTimeout(onDone, 1800);
  });
  card.append(
    h("div", { class: "rate-head" }, avatar({ id: r.doctorId, fullName: r.doctorName, photoUrl: r.photoUrl }, 48),
      h("div", { class: "grow" }, h("b", {}, "Qabul qanday o‘tdi?"), h("span", {}, `${r.doctorName}, ${r.departmentName}`))),
    h("div", { class: "stars-input", role: "group", "aria-label": "Baho" },
      [1, 2, 3, 4, 5].map((n) => h("button", {
        type: "button", class: "star-btn", "aria-label": `${n} yulduz`, onclick: send(n),
        // Barmoq ustiga kelganda yulduzlar bo'yaladi. Faqat class almashadi: tugma ichini qayta
        // chizsak, bosish (click) yo'qolib qoladi.
        onpointerenter: (e) => [...e.currentTarget.parentNode.children].forEach((b, i) => b.classList.toggle("on", i < n)),
      }, starIcon(false, 38)))),
    h("button", {
      type: "button", class: "link-btn small-link",
      onclick: () => {
        try { localStorage.setItem(RATE_SKIP_KEY, JSON.stringify([...skippedRatings(), r.ticketId].slice(-20))); } catch (e) {}
        card.remove();
      },
    }, "Keyinroq"));
  return card;
}

/**
 * Bosh sahifa: salom, faol navbat, baho so'rovi va bo'limlar (Stomatologiya, Pediatriya, Oftalmologiya).
 * Bo'limni bossa, ichida shifokorlar chiqadi: screenSection.
 */
async function screenPatient(s) {
  const [deps, doctors, me] = await Promise.all([departments(), get("/doctors"), loadMe()]);
  const active = me.tickets.filter((t) => t.status === "waiting" || t.status === "called");
  const toRate = (me.rate || []).filter((r) => !skippedRatings().includes(r.ticketId));
  paintTabbar(screenPatient); // navbat nuqtasi yangilansin

  const sectionTiles = groupBySection(deps).map((group) => {
    const look = SECTION_LOOK[group.name] || { icon: "tish", tone: "blue" };
    const ids = group.deps.map((d) => d.id);
    const inSection = doctors.filter((d) => ids.includes(d.departmentId));
    const working = inSection.filter((d) => canTake(d)).length;
    return h("button", { type: "button", class: `main-tile ${look.tone}`, onclick: () => go(screenSection, group.name) },
      h("span", { class: "main-tile-icon" }, icon(look.icon, 40)),
      h("span", { class: "grow" },
        h("b", {}, group.name),
        h("small", {}, inSection.length ? `${inSection.length} ta shifokor` + (working ? ` · ${working} tasiga navbat bor` : "") : "Tez orada")),
      icon("chevron", 26));
  });

  const results = h("div", { class: "list" });
  const search = h("input", { placeholder: "Shifokor yoki yo‘nalish", "aria-label": "Shifokor yoki yo‘nalish", type: "search" });
  const showResults = () => {
    const text = search.value.trim().toLowerCase();
    if (!text) {
      results.replaceChildren(h("div", { class: "section" }, "Bo‘limni tanlang"), ...sectionTiles);
      return;
    }
    // "tish olish" yozsa ham topilsin: yo'nalish izohi bo'yicha ham qidiramiz
    const hintOf = (doctor) => (deps.find((x) => x.id === doctor.departmentId) || {}).hint || "";
    const found = doctors.filter((d) =>
      [d.fullName, d.departmentName, hintOf(d)].some((x) => x.toLowerCase().includes(text)));
    results.replaceChildren(...(found.length
      ? found.map((d) => doctorCard(d, () => go(screenDoctorInfo, d.id), true))
      : [h("div", { class: "note" }, "Hech narsa topilmadi.")]));
  };
  search.addEventListener("input", showResults);
  showResults();

  const firstName = String(me.user.fullName).split(/\s+/)[0];
  view(s, {
    body: [
      h("div", { class: "hello" },
        h("div", { class: "grow" },
          h("div", { class: "hello-hi" }, `Assalomu alaykum, ${firstName}!`),
          h("div", { class: "hello-text" }, "Shifokorga vaqtga yoziling: zalda kutmaysiz.")),
        h("span", { class: "hello-ic" }, icon("tish", 34, "#fff"))),
      active.map((t) =>
        h("button", { type: "button", class: "card ticket-banner", onclick: () => go(screenTicket, t.id) },
          h("div", { class: "num time" }, t.startAt),
          h("div", { class: "grow" },
            h("div", { class: "name" }, t.status === "called" ? "Hozir kiring!" : `${t.dayLabel}, soat ${t.startAt}`),
            h("div", { class: "meta" }, `${t.doctorName}, ${t.room}-xona` + (t.status === "waiting" ? ` · ${t.arriveBy} gacha keling` : ""))),
          icon("chevron", 24, "var(--mu)"))),
      toRate.slice(0, 1).map((r) => rateCard(r)),
      h("div", { class: "search" }, icon("search", 26, "var(--mu)"), search),
      results,
      spacer(),
      h("button", { type: "button", class: "link-btn", onclick: () => go(screenDoctorSignup) }, "Men shifokorman"),
    ],
  });
}

/** Bo'lim ichi (masalan "Stomatologiya"): shu bo'limning shifokorlari, tepada yo'nalish bo'yicha saralash. */
async function screenSection(s, sectionName) {
  const deps = (await departments()).filter((d) => d.section === sectionName);
  const ids = deps.map((d) => d.id);
  let filter = null; // tanlangan yo'nalish (null = hammasi)
  let doctors = [];

  const chips = h("div", { class: "chips scroll" });
  const list = h("div", { class: "list" });
  const paint = () => {
    chips.replaceChildren(
      h("button", { type: "button", class: "chip" + (filter === null ? " on" : ""), onclick: () => { filter = null; paint(); } }, "Hammasi"),
      ...deps.map((d) => h("button", {
        type: "button", class: "chip" + (filter === d.id ? " on" : ""), onclick: () => { filter = d.id; paint(); },
      }, icon(d.icon, 18), d.name)));
    const shown = doctors.filter((d) => ids.includes(d.departmentId) && (filter === null || d.departmentId === filter));
    const chosen = deps.find((d) => d.id === filter);
    list.replaceChildren(...[
      chosen && chosen.hint ? h("div", { class: "note" }, chosen.hint) : null,
      ...(shown.length
        ? shown.map((d) => doctorCard(d, () => go(screenDoctorInfo, d.id), filter === null))
        : [h("div", { class: "empty" }, icon("doctors", 44, "var(--bd)"), "Bu yo‘nalishda hozircha shifokor yo‘q.")]),
    ].filter(Boolean));
  };
  const load = async () => { doctors = await get("/doctors"); paint(); };
  await load();

  view(s, {
    body: [title(sectionName, "Shifokorni tanlang: reytingi va bugungi navbatini ko‘rasiz."), chips, list],
  });
  every(s, 15000, load);
}

/** Bemor shu shifokorga yozila oladimi (7 kun ichida bo'sh vaqt bor)? Server baribir o'zi tekshiradi. */
const canTake = (d) => Boolean(d.userId && d.nextFree);

/** Toshkentda hozir: kun ("2026-12-24") va kun boshidan daqiqa. Toshkent doim UTC+5. */
function tashkentNow() {
  const t = new Date(Date.now() + 5 * 3600e3);
  return { day: t.toISOString().slice(0, 10), min: t.getUTCHours() * 60 + t.getUTCMinutes() };
}
const toMin = (hm) => { const [h, m] = String(hm).split(":").map(Number); return h * 60 + m; };

/** Shifokorning bugungi holati: [rang, matn] */
function doctorStatus(d) {
  const s = d.schedule;
  if (!d.userId) return ["grey", "Tez orada"];
  if (d.dayState === "dayoff") return ["grey", "Bugun dam olish kuni"];
  if (d.dayState === "after") return ["grey", "Bugungi qabul tugadi"];
  if (!d.accepting) return ["grey", "Bugun qabul yo‘q"];
  if (d.onBreak) return ["yellow", "Tanaffusda"];
  if (d.dayState === "lunch") return ["yellow", `Obed, ${s.lunchEnd} gacha`];
  if (d.full) return ["grey", "Bugun joy qolmadi"];
  if (d.dayState === "before") return ["blue", `Qabul ${s.workStart} da boshlanadi`];
  return ["green", "Qabulda"];
}

/** "Bo‘sh vaqt: bugun 15:30" */
function nextText(d) {
  if (!d.nextFree) return null;
  const label = d.nextFree.label === "Bugun" || d.nextFree.label === "Ertaga" ? d.nextFree.label.toLowerCase() : d.nextFree.label;
  return `Bo‘sh vaqt: ${label}, ${d.nextFree.time}`;
}

/** "09:00–17:00, obed 12:30–13:30" */
function hoursText(s) {
  const lunch = s.lunchStart === s.lunchEnd ? "obedsiz" : `obed ${s.lunchStart}–${s.lunchEnd}`;
  return `${s.workStart}–${s.workEnd}, ${lunch}`;
}

/** Shifokor kartasi (ro'yxatlarda): rasm, ism, yo'nalish, yulduz, holati, eng yaqin bo'sh vaqt. */
function doctorCard(d, onclick, showDepartment) {
  const open = canTake(d);
  const [tone, text] = doctorStatus(d);
  const where = showDepartment ? `${d.departmentName} · ${d.room}-xona` : `${d.room}-xona`;
  return h("button", { type: "button", class: "card doc-card" + (open ? "" : " off"), onclick },
    avatar(d, 56),
    h("div", { class: "grow" },
      h("div", { class: "name" }, d.fullName),
      h("div", { class: "meta" }, where),
      h("div", { class: "doc-line" }, ratingLine(d), h("span", { class: "pill " + tone }, text)),
      open && h("div", { class: "eta-line" }, icon("clock", 16), nextText(d))),
    icon("chevron", 22, "var(--mu)"));
}

/** Hamma shifokorlar (pastki menyudagi "Shifokorlar"). */
function screenAllDoctors(s) {
  return screenDoctors(s, null);
}

/** Shifokorlar ro'yxati (yo'nalish bo'yicha yoki hammasi). */
async function screenDoctors(s, department) {
  const load = async () => {
    const doctors = await get("/doctors", department ? { departmentId: department.id } : null);
    view(s, {
      body: [
        title(department ? department.name : "Shifokorlar", "Shifokorni bosing: reytingi va navbati chiqadi."),
        h("div", { class: "list" },
          doctors.length
            ? doctors.map((d) => doctorCard(d, () => go(screenDoctorInfo, d.id), !department))
            : h("div", { class: "empty" }, icon("doctors", 44, "var(--bd)"), "Hozircha shifokor yo‘q.")),
      ],
    });
  };
  await load();
  every(s, 15000, load);
}

/** Shifokor sahifasi ichidagi asosiy qism (bemor ham, shifokorning o'zi ham shuni ko'radi). */
function doctorProfile(d) {
  const status = doctorStatus(d);
  const rounded = Math.round(d.rating || 0);
  return [
    h("div", { class: "profile" },
      avatar(d, 120),
      h("h1", {}, d.fullName),
      h("div", { class: "lead" }, `${d.departmentName} · ${d.room}-xona`),
      h("span", { class: "pill " + status[0] }, status[1])),
    h("div", { class: "stats" },
      h("div", { class: "stat" },
        h("b", {}, d.rating ? d.rating.toFixed(1) : "—"),
        h("div", { class: "mini-stars" }, [1, 2, 3, 4, 5].map((n) => starIcon(n <= rounded, 14))),
        h("span", {}, "reyting")),
      h("div", { class: "stat" }, h("b", {}, d.served), h("span", {}, "bemor qabul qilgan")),
      h("div", { class: "stat" }, h("b", {}, d.ratingCount), h("span", {}, "kishi baholagan"))),
    h("div", { class: "card today" },
      icon("list", 26, "var(--ac)"),
      h("div", { class: "grow" },
        h("div", { class: "name" }, `Bugun yozilganlar: ${d.waiting} kishi`),
        h("div", { class: "meta" }, d.current ? `Hozir ichkarida ${d.current}-raqam` : "Hozir xonada hech kim yo‘q"),
        canTake(d) && h("div", { class: "eta-line big" }, icon("clock", 18), nextText(d)))),
    h("div", { class: "card today" },
      icon("clock", 26, "var(--ac)"),
      h("div", { class: "grow" },
        h("div", { class: "name" }, `Ish vaqti: ${d.schedule.daysText}`),
        h("div", { class: "meta" }, hoursText(d.schedule)))),
    h("div", { class: "trust" }, icon("shield", 22, "var(--green)"),
      h("span", {}, "Baholarni faqat shu shifokor qabulida bo‘lgan bemorlar qo‘yadi. Har bir bemor bitta baho beradi.")),
  ];
}

/** Shifokor sahifasi: rasm, reyting, qabul qilganlar soni, "Navbat olish". */
async function screenDoctorInfo(s, doctorId) {
  const load = async () => {
    const [doctors, mine] = await Promise.all([get("/doctors"), get("/tickets")]);
    const d = doctors.find((x) => x.id === doctorId);
    if (!d) {
      return view(s, { body: [spacer(), title("Shifokor topilmadi", "Ro‘yxatdan olib tashlangan bo‘lishi mumkin."), spacer()] });
    }
    // Bu shifokorga allaqachon yozilgan bo'lsa, ikkinchi marta yozdirmaymiz: o'sha yozilishni ko'rsatamiz
    const booked = mine.find((t) => t.doctorId === d.id && (t.status === "waiting" || t.status === "called"));
    const open = canTake(d);
    view(s, {
      body: doctorProfile(d),
      foot: [booked
        ? btn("primary", `Yozilishingiz: ${booked.dayLabel.toLowerCase()}, ${booked.startAt}`, () => go(screenTicket, booked.id))
        : open
          ? btn("primary", "Vaqtga yozilish", () => go(screenBook, d))
          : btn("", d.userId ? "Bo‘sh vaqt yo‘q" : "Tez orada", null)],
    });
    if (!booked && !open) $("foot").querySelector("button").disabled = true;
  };
  await load();
  every(s, 10000, load);
}

/** Pastki menyudagi "Navbatim". */
async function screenMyTickets(s) {
  const me = await loadMe();
  const active = me.tickets.filter((t) => t.status === "waiting" || t.status === "called" || t.status === "no_show");
  if (active.length === 1) return screenTicket(s, active[0].id);
  const toRate = (me.rate || []);
  view(s, {
    body: [
      title("Navbatim"),
      active.length
        ? h("div", { class: "list" }, active.map((t) =>
            h("button", { type: "button", class: "card", onclick: () => go(screenTicket, t.id) },
              h("div", { class: "num time" }, t.startAt),
              h("div", { class: "grow" },
                h("div", { class: "name" }, t.doctorName),
                h("div", { class: "meta" }, `${t.dayLabel} · ${t.room}-xona`)),
              icon("chevron", 24, "var(--mu)"))))
        : h("div", { class: "empty" }, icon("ticket", 52, "var(--bd)"), "Hozir yozilishingiz yo‘q."),
      toRate.map((r) => rateCard(r, () => render())),
      spacer(),
    ],
    foot: active.length ? [] : [btn("primary", "Vaqtga yozilish", () => reset(screenPatient))],
  });
}

/**
 * Vaqtga yozilish: nima qilasiz (xizmat) -> qaysi kun -> qaysi vaqt.
 * Xizmatga qarab qabul qancha davom etishi bilinadi: band vaqtlar ko'rsatilmaydi.
 */
async function screenBook(s, doctor) {
  const pick = { serviceId: null, day: null, time: null };
  let o = null;

  const load = async () => {
    const params = {};
    if (pick.serviceId) params.serviceId = pick.serviceId;
    if (pick.day) params.day = pick.day;
    o = await get(`/doctors/${doctor.id}/booking`, params);
    pick.serviceId = o.serviceId;
    pick.day = o.day;
    if (!o.slots.includes(pick.time)) pick.time = null;
    paint();
  };

  const paint = () => {
    const dayInfo = o.days.find((d) => d.day === pick.day) || o.days[0];
    const service = o.services.find((x) => x.id === pick.serviceId);
    const morning = o.slots.filter((t) => toMin(t) < 12 * 60);
    const afternoon = o.slots.filter((t) => toMin(t) >= 12 * 60);
    const timeChip = (t) => h("button", {
      type: "button", class: "chip time-chip" + (t === pick.time ? " on" : ""), "aria-pressed": String(t === pick.time),
      onclick: () => { pick.time = t; haptic("light"); paint(); },
    }, t);

    view(s, {
      body: [
        h("div", { class: "card book-doc" }, avatar(doctor, 52),
          h("div", { class: "grow" },
            h("div", { class: "name" }, doctor.fullName),
            h("div", { class: "meta" }, `${doctor.departmentName} · ${doctor.room}-xona`))),

        h("div", { class: "section" }, "1. Nima qilasiz?"),
        h("div", { class: "list services" }, o.services.map((x) =>
          h("button", {
            type: "button", class: "card service" + (x.id === pick.serviceId ? " on" : ""), "aria-pressed": String(x.id === pick.serviceId),
            onclick: () => { pick.serviceId = x.id; haptic("light"); load(); },
          },
            h("span", { class: "radio" }),
            h("div", { class: "grow name" }, x.name),
            h("span", { class: "pill grey" }, `~${x.minutes} daq`)))),
        h("div", { class: "note" }, "Bilmasangiz, «Ko‘rik» ni tanlang: shifokor o‘zi aytadi."),

        h("div", { class: "section" }, "2. Qaysi kun?"),
        h("div", { class: "chips scroll days" }, o.days.map((d) =>
          h("button", {
            type: "button", class: "chip day-chip" + (d.day === pick.day ? " on" : "") + (d.open ? "" : " off"),
            disabled: !d.open, "aria-label": d.label,
            onclick: () => { pick.day = d.day; pick.time = null; haptic("light"); load(); },
          }, d.short))),

        h("div", { class: "section" }, `3. Qaysi vaqt? (${dayInfo.label})`),
        o.slots.length === 0
          ? h("div", { class: "note" }, "Bu kunga bo‘sh vaqt qolmadi. Boshqa kunni tanlang.")
          : [
              morning.length > 0 && h("div", { class: "label" }, "Ertalab"),
              morning.length > 0 && h("div", { class: "time-grid" }, morning.map(timeChip)),
              afternoon.length > 0 && h("div", { class: "label" }, "Tushdan keyin"),
              afternoon.length > 0 && h("div", { class: "time-grid" }, afternoon.map(timeChip)),
            ],
        h("div", { class: "trust" }, icon("clock", 22, "var(--ac)"),
          h("span", {}, `Qabul vaqtidan 30 daqiqa oldin keling: zalda uzoq kutmaysiz. ` +
            `Vaqtingiz o‘zgarsa, bot darrov xabar beradi.`)),
      ],
      foot: [pick.time
        ? btn("primary", `${dayInfo.short === "Bugun" || dayInfo.short === "Ertaga" ? dayInfo.short : dayInfo.label}, ${pick.time} ga yozilish`,
            act(() => book(service, dayInfo)))
        : btn("", "Vaqtni tanlang", null)],
    });
    if (!pick.time) $("foot").querySelector("button").disabled = true;
  };

  const book = async (service, dayInfo) => {
    const arrive = minusMinutes(pick.time, 30);
    const ok = await ask(`${doctor.fullName}, ${doctor.room}-xona\n${dayInfo.label}, soat ${pick.time}` +
      (service ? ` (${service.name}, ~${service.minutes} daq)` : "") + `\nKlinikaga ${arrive} gacha keling.\nYozilasizmi?`);
    if (!ok) return;
    try {
      const ticket = await api("/tickets", { doctorId: doctor.id, serviceId: pick.serviceId, day: pick.day, time: pick.time });
      haptic("success");
      nav.stack = [[screenPatient, []], [screenTicket, [ticket.id]]];
      render();
    } catch (err) {
      haptic("error");
      toast(err.message);
      await load(); // vaqt band bo'lib qolgan bo'lsa, ro'yxat yangilansin
    }
  };

  await load();
}

/** "10:40" dan 30 daqiqa oldin -> "10:10" */
function minusMinutes(hm, minutes) {
  const total = Math.max(0, toMin(hm) - minutes);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Navbat raqami ekrani: ko'k (kutmoqda), sariq (tayyor turing), yashil (hozir kiring), qizil (kelmadi). */
async function screenTicket(s, ticketId) {
  const cancelButton = (t) => btn("", "Yozilishni bekor qilish", act(async () => {
    if (!(await ask(`${t.dayLabel}, soat ${t.startAt} dagi yozilishni bekor qilasizmi?`))) return;
    await api(`/tickets/${t.id}/cancel`, {});
    toast("Yozilish bekor qilindi.");
    reset(screenHome);
  }));

  const load = async () => {
    const tickets = await get("/tickets");
    const t = tickets.find((x) => x.id === ticketId);
    if (!t) {
      clearInterval(s.timer); // navbat yopildi: endi yangilash shart emas
      const me = await loadMe();
      const r = (me.rate || []).find((x) => x.ticketId === ticketId);
      return view(s, {
        body: r
          ? [h("div", { class: "hero done-hero" }, icon("shield", 64, "var(--green)"), h("h2", {}, "Qabul tugadi"),
              h("div", { class: "msg" }, "Sog‘ bo‘ling!")), rateCard(r)]
          : [spacer(), title("Navbat yopilgan", "Qabul tugagan yoki navbat bekor qilingan."), spacer()],
        foot: [btn(r ? "" : "primary", "Bosh sahifa", () => reset(screenPatient))],
      });
    }

    const now = tashkentNow();
    const today = t.day === now.day;
    const eta = toMin(t.etaAt || t.startAt);
    const state = t.status === "called" ? "green" : t.status === "no_show" ? "red"
      : today && t.ahead === 0 && eta - now.min <= 15 ? "yellow" : "blue";
    if (s.state && s.state !== state) haptic(state === "red" ? "error" : "success");
    s.state = state;
    const number = h("div", { class: "big" }, t.number);
    const room = h("div", { class: "room" }, `${t.room}-xona`);

    if (state === "green") {
      return view(s, {
        tone: "green",
        body: [
          h("div", { class: "hero" }, h("h2", {}, "Hozir kiring!"), number, room,
            h("div", { class: "who" }, `${t.doctorName} sizni kutmoqda.`)),
          spacer(),
          h("div", { class: "bottom-msg" }, "Kechiksangiz, registraturaga ayting. Navbatga qaytarib qo‘yishadi."),
        ],
      });
    }
    if (state === "red") {
      return view(s, {
        tone: "red",
        body: [
          h("div", { class: "hero" }, h("h2", {}, "Navbatingiz o‘tib ketdi"), number, room,
            h("div", { class: "msg" }, "Sizni chaqirishganda kelmadingiz.")),
          spacer(),
          h("div", { class: "bottom-msg" }, "Registraturaga ayting, navbatga qaytarib qo‘yishadi."),
        ],
        foot: [btn("", "Yangi navbat olish", () => reset(screenPatient))],
      });
    }
    if (state === "yellow") {
      return view(s, {
        tone: "yellow",
        body: [
          h("div", { class: "hero" }, h("h2", {}, "Tayyor turing!"), number, room,
            h("div", { class: "msg" }, "Siz keyingisiz.", h("br"), "Eshik oldida kuting.")),
          t.doctorOnBreak && h("div", { class: "bottom-msg" }, "Shifokor hozir tanaffusda. Navbatingiz saqlanadi."),
          spacer(),
        ],
        foot: [cancelButton(t)],
      });
    }

    // ko'k: yozilgan, vaqti kelmagan
    const late = today && eta - toMin(t.startAt) >= 5;
    const arrived = today && now.min >= toMin(t.arriveBy);
    const keepOld = t.oldStartAt && h("div", { class: "box moved" },
      h("div", { class: "title" }, "Navbatingiz ertaroq keldi!"),
      h("div", {}, `Avval ${t.oldStartAt} edi. Ulgurmasangiz, eski vaqtingiz qoladi:`),
      h("button", {
        type: "button", class: "btn small",
        onclick: act(async () => {
          await api(`/tickets/${t.id}/keep`, {});
          toast(`Eski vaqtingiz qoldi: ${t.oldStartAt}.`);
          await load();
        }),
      }, `Ulgurmayman, ${t.oldStartAt} da kelaman`));
    const shown = Math.min(t.ahead, 7);
    const people = today && t.ahead > 0 && h("div", { class: "people" },
      Array.from({ length: shown }, () => icon("person", 30, "#fff")),
      t.ahead > shown && h("b", {}, `+${t.ahead - shown}`),
      h("span", { class: "siz" }, "Siz"));

    view(s, {
      tone: "blue",
      body: [
        h("div", { class: "hero" },
          h("h2", {}, today ? "Qabulingiz" : "Siz yozildingiz"),
          h("div", { class: "big time" }, t.startAt),
          h("div", { class: "room" }, today ? `${t.room}-xona` : t.dayLabel),
          h("div", { class: "who" }, `${t.departmentName}, ${t.doctorName}` + (today ? "" : `, ${t.room}-xona`)),
          today && h("div", { class: "eta-hero" }, icon("clock", 22, "#fff"),
            late ? ["Shifokor biroz kechikmoqda: taxminan ", h("b", {}, t.etaAt), " da"] : "Shifokor o‘z vaqtida")),
        spacer(),
        keepOld,
        h("div", { class: "box" },
          h("div", { class: "title" }, arrived ? "Klinikada bo‘ling: vaqtingiz yaqin" : `Klinikaga ${t.arriveBy} gacha keling`),
          people,
          today && t.ahead > 0 && h("div", {}, `Oldingizda ${t.ahead} kishi yozilgan.`),
          h("div", {}, t.doctorOnBreak && today
            ? "Shifokor hozir tanaffusda. Vaqtingiz saqlanadi."
            : "Zalda uzoq kutmaysiz. Vaqtingiz o‘zgarsa (ertaroq yoki kechroq), bot darrov xabar beradi. " +
              "Qabuldan 1,5 soat oldin eslatamiz."),
          h("div", { class: "small-print" }, `Raqamingiz ${t.number} · qabul ~${t.minutes} daqiqa`)),
      ],
      foot: [cancelButton(t)],
    });
  };
  await load();
  every(s, 5000, load);
}

// ---------------------------------------------------------------- SHIFOKOR ARIZASI

/** Shifokor o'zi ro'yxatdan o'tadi: ism, bo'lim, xona. */
async function screenDoctorSignup(s, previous) {
  const [me, deps] = await Promise.all([loadMe(), departments()]);
  if (!me.user) return replace(screenRegister);
  if (me.doctor) return reset(screenDoctor);
  if (me.user.role === "shifokor" || me.user.role === "registratura") {
    return view(s, {
      body: [spacer(), title("Siz allaqachon xodimsiz", "Rolni o‘zgartirish uchun adminga ayting."), spacer()],
    });
  }

  let departmentId = previous ? previous.departmentId : null;
  let photo = null; // yangi tanlangan rasm (data:image/jpeg...)
  const oldPhoto = previous && previous.photoUrl;
  const photoBox = h("button", { type: "button", class: "photo-pick", "aria-label": "Rasm yuklash" });
  const paintPhoto = () => {
    const src = photo || oldPhoto;
    photoBox.replaceChildren(
      src ? h("img", { src, alt: "" }) : h("span", { class: "photo-empty" }, icon("camera", 40, "var(--ac)"), "Rasm yuklang"),
      h("span", { class: "photo-edit" }, icon("camera", 18, "#fff")));
  };
  photoBox.addEventListener("click", async () => {
    try {
      const picked = await pickPhoto();
      if (!picked) return;
      photo = picked;
      haptic("success");
      paintPhoto();
    } catch (err) {
      toast(err.message);
    }
  });
  paintPhoto();
  const name = h("input", { class: "field", value: me.user.fullName, "aria-label": "Ism va familiya" });
  const room = h("input", {
    class: "field", inputmode: "numeric", placeholder: "Masalan: 12", "aria-label": "Xona raqami",
    value: previous ? previous.room : "",
  });
  // Yo'nalishlar bo'lim nomi ostida guruhlab ko'rsatiladi: Stomatologiya, Pediatriya...
  const chips = h("div", { class: "list" });
  const paintChips = () => chips.replaceChildren(...groupBySection(deps).map((group) =>
    h("div", {},
      h("div", { class: "note" }, group.name),
      h("div", { class: "chips" }, group.deps.map((d) =>
        h("button", {
          type: "button", class: "chip" + (d.id === departmentId ? " on" : ""), "aria-pressed": String(d.id === departmentId),
          onclick: () => { departmentId = d.id; paintChips(); },
        }, d.name))))));
  paintChips();

  view(s, {
    body: [
      title("Shifokorlar uchun", "Rasm, bo‘lim va xonangiz. Admin tasdiqlagach, navbatingizni shu yerda boshqarasiz."),
      h("div", { class: "photo-wrap" }, photoBox,
        h("div", { class: "note center" }, "Bemorlar sizni shu rasm bilan ko‘radi. Yuzingiz aniq ko‘rinsin.")),
      h("div", { class: "label" }, "Ism va familiya"), name,
      h("div", { class: "label" }, "Bo‘lim (yo‘nalish)"), chips,
      h("div", { class: "label" }, "Xona raqami"), room,
    ],
    foot: [
      btn("primary", "Arizani yuborish", act(async () => {
        if (!photo && !oldPhoto) throw new Error("Rasmingizni yuklang.");
        if (!departmentId) throw new Error("Bo‘limni tanlang.");
        if (name.value.trim() !== me.user.fullName) {
          await api("/register", { fullName: name.value, phone: me.user.phone });
        }
        const r = await api("/doctor/request", { departmentId, room: room.value, photo: photo || undefined });
        haptic("success");
        if (r.approved) {
          toast("Tayyor! Endi navbatingizni boshqarasiz.");
          reset(screenDoctor);
        } else {
          reset(screenPending);
        }
      })),
    ],
  });
}

/** Ariza adminda: tasdiqlanishini kutish. */
async function screenPending(s) {
  const me = await loadMe();
  if (me.doctor || !me.request) return reset(screenHome);
  const r = me.request;
  view(s, {
    body: [
      title("Arizangiz yuborildi", "Admin tasdiqlagach, shu yerda navbatingiz ochiladi. Bot ham xabar beradi."),
      h("div", { class: "card" }, avatar(r, 56),
        h("div", { class: "grow" },
          h("div", { class: "name" }, r.fullName),
          h("div", { class: "meta" }, `${r.departmentName}, ${r.room}-xona`))),
      spacer(),
    ],
    foot: [
      btn("", "Arizani o‘zgartirish", () => go(screenDoctorSignup, r)),
      btn("", "Bemor sifatida navbat olish", () => go(screenPatient)),
    ],
  });
  every(s, 10000, async () => {
    const fresh = await loadMe();
    if (fresh.doctor || !fresh.request) reset(screenHome);
  });
}

function screenNoProfile(s) {
  view(s, {
    sub: "shifokor",
    body: [spacer(), title("Profil biriktirilmagan", "Sizga shifokor profili ulanmagan. Adminga murojaat qiling."), spacer()],
  });
}

// ---------------------------------------------------------------- SHIFOKOR

/** Shifokor: o'z navbati, "Keyingisi", "Kelmadi", "Tanaffus". */
async function screenDoctor(s) {
  const load = async () => {
    const q = await get("/queue");
    const d = q.doctor;
    const sub = `shifokor, ${d.room}-xona`;

    if (d.onBreak) {
      return view(s, {
        sub,
        body: [
          spacer(),
          title("Qabul to‘xtatildi",
            `Kutayotgan ${q.waiting.length} kishiga xabar yuborildi: “Shifokor tanaffusda, navbatingiz saqlanadi”. ` +
            "Yangi navbat olish vaqtincha yopiq."),
          spacer(),
        ],
        foot: [btn("green big", "Qabulni davom ettirish", act(async () => {
          await api("/doctor/break", { onBreak: false });
          haptic("success");
          await load();
        }))],
      });
    }

    const c = q.current;
    const extend = (more) => h("button", {
      type: "button", class: "btn small",
      onclick: act(async () => {
        await api(`/tickets/${c.id}/minutes`, { minutes: c.minutes + more });
        toast(`Qabul ~${c.minutes + more} daqiqa. Keyingilarga kerak bo‘lsa xabar boradi.`);
        await load();
      }),
    }, `+${more} daq`);
    const next = q.waiting[0];
    const nowCard = h("div", { class: "now" },
      c
        ? [h("div", { class: "k" }, "Hozir ichkarida"), h("div", { class: "n" }, c.number),
           h("div", { class: "p" }, c.patientName), h("div", { class: "ph" }, c.patientPhone ? formatPhone(c.patientPhone) : "telefoni yo‘q"),
           h("div", { class: "now-plan" }, `Rejada ~${c.minutes} daqiqa. Cho‘zilsa:`, h("div", { class: "btn-row" }, extend(15), extend(30)))]
        : [h("div", { class: "k" }, "Hozir xonada hech kim yo‘q"),
           h("div", { class: "p", style: "margin-top:8px" },
             next ? `Keyingisi: ${next.startAt} da, ${next.patientName}` : "Bugun boshqa yozilgan yo‘q")]);

    const returnButton = (t, cls) => h("button", {
      type: "button", class: "btn small " + cls,
      onclick: act(async () => {
        await api(`/tickets/${t.id}/return`, {});
        if (s.skipped && s.skipped.id === t.id) s.skipped = null;
        toast(`${t.number} navbatga qaytarildi.`);
        await load();
      }),
    }, "Qaytarish");

    const lastSkipped = s.skipped && q.noShow.find((t) => t.id === s.skipped.id);
    const otherNoShow = q.noShow.filter((t) => !lastSkipped || t.id !== lastSkipped.id);

    view(s, {
      sub,
      body: [
        nowCard,
        lastSkipped && h("div", { class: "skipbar" },
          h("div", { class: "grow" }, h("b", {}, lastSkipped.number), " kelmadi deb belgilandi"),
          returnButton(lastSkipped, "yellow")),
        !d.accepting && h("div", { class: "note error" }, "«Bugun qabul yo‘q» yoqilgan: bemorlar yangi navbat ololmaydi."),
        d.accepting && d.dayState !== "open" && h("div", { class: "day-note" }, icon("clock", 20), doctorStatus(d)[1]),
        d.accepting && d.full && d.dayState === "open" &&
          h("div", { class: "day-note" }, icon("clock", 20), "Bugungi ish vaqtiga navbat to‘ldi: bemorlar yangi navbat ololmaydi (registratura yoza oladi)."),
        h("div", { class: "doc-line" }, ratingLine(d), h("span", { class: "note" }, `· ${d.served} bemor qabul qilgan`)),
        h("div", { class: "section" }, `Bugun yozilganlar: ${q.waiting.length} kishi`),
        q.waiting.length > 0 && h("div", { class: "note" }, "Bemorni bosing: qabul qancha davom etishini o‘zgartirasiz."),
        h("div", { class: "list" }, q.waiting.map((t) => patientRow(t, null, () => go(screenTicketMinutes, t)))),
        q.upcoming.length > 0 && h("div", { class: "section" }, "Keyingi kunlar"),
        q.upcoming.length > 0 && h("div", { class: "card upcoming" },
          q.upcoming.map((u) => h("div", { class: "up-row" }, h("span", {}, u.label), h("b", {}, `${u.count} kishi`)))),
        otherNoShow.length > 0 && h("div", { class: "section" }, "Kelmadi"),
        otherNoShow.length > 0 && h("div", { class: "list" }, otherNoShow.map((t) => patientRow(t, returnButton(t, "primary")))),
        h("button", {
          type: "button", class: "link-btn",
          onclick: act(async () => {
            await api("/doctor/accepting", { doctorId: d.id, accepting: !d.accepting });
            await load();
          }),
        }, d.accepting ? "Bugun qabul yo‘q deb belgilash" : "Qabulni ochish"),
      ],
      foot: [
        btn("green big", "Keyingisi", act(async () => {
          const r = await api("/doctor/next", {});
          haptic(r.current ? "success" : "warning");
          if (!r.current) toast("Navbat bo‘sh.");
          s.skipped = null;
          await load();
        })),
        h("div", { class: "btn-row" },
          btn("red", "Kelmadi", act(async () => {
            const r = await api("/doctor/noshow", {});
            s.skipped = r.skipped;
            haptic("warning");
            await load();
          })),
          btn("", "Tanaffus", act(async () => {
            if (!(await ask("Tanaffusga chiqasizmi? Kutayotganlarga xabar boradi."))) return;
            await api("/doctor/break", { onBreak: true });
            await load();
          }))),
      ],
    });
  };
  await load();
  every(s, 4000, load);
}

/** Shifokor: bemorlar ko'radigan o'z sahifasi va rasmni almashtirish. */
async function screenMyProfile(s) {
  const load = async () => {
    const me = await loadMe();
    if (!me.doctor) return reset(screenHome);
    view(s, {
      sub: "shifokor",
      body: [h("div", { class: "note center" }, "Bemorlar sahifangizni shunday ko‘radi"), ...doctorProfile(me.doctor)],
      foot: [
        btn("primary", me.doctor.photoUrl ? "Rasmni almashtirish" : "Rasm yuklash", async () => {
          if (await choosePhotoAndSend("/doctor/photo")) await load();
        }),
        btn("", "Ish vaqtini o‘zgartirish", () => go(screenSchedule, me.doctor, "/doctor/schedule")),
      ],
    });
  };
  await load();
}

const WEEK = [["1", "Du"], ["2", "Se"], ["3", "Ch"], ["4", "Pa"], ["5", "Ju"], ["6", "Sh"], ["7", "Ya"]];

/** Ish vaqti, obed, ish kunlari va bitta bemorga vaqt. Shifokor o'zi yoki admin. */
function screenSchedule(s, doctor, path) {
  const sc = doctor.schedule;
  const hasLunch = sc.lunchStart !== sc.lunchEnd;
  const time = (value, label) => h("input", { class: "field", type: "time", value, "aria-label": label });
  const workStart = time(sc.workStart, "Ish boshlanishi");
  const workEnd = time(sc.workEnd, "Ish tugashi");
  const lunchStart = time(hasLunch ? sc.lunchStart : "12:30", "Obed boshlanishi");
  const lunchEnd = time(hasLunch ? sc.lunchEnd : "13:30", "Obed tugashi");
  let lunch = hasLunch;
  let days = new Set(sc.workDays);

  const pair = (a, b) => h("div", { class: "time-pair" }, a, h("span", {}, "—"), b);
  const lunchBox = h("div", {});
  const dayChips = h("div", { class: "chips week" });
  const paint = () => {
    lunchBox.replaceChildren(...(lunch ? [pair(lunchStart, lunchEnd)] : []),
      h("button", { type: "button", class: "link-btn", onclick: () => { lunch = !lunch; paint(); } },
        lunch ? "Obed yo‘q" : "Obed qo‘shish"));
    dayChips.replaceChildren(...WEEK.map(([n, name]) => h("button", {
      type: "button", class: "chip" + (days.has(n) ? " on" : ""), "aria-pressed": String(days.has(n)),
      onclick: () => { days.has(n) ? days.delete(n) : days.add(n); paint(); },
    }, name)));
  };
  paint();

  view(s, {
    sub: path.startsWith("/admin") ? "admin" : "shifokor",
    body: [
      title("Ish vaqti", doctor.fullName),
      h("div", { class: "label" }, "Ish vaqti"), pair(workStart, workEnd),
      h("div", { class: "label" }, "Obed"), lunchBox,
      h("div", { class: "label" }, "Ish kunlari"), dayChips,
      h("div", { class: "note" },
        "Bemorlar faqat shu vaqt ichidagi bo‘sh vaqtlarga yoziladi. " +
        "Har bir ish (plomba, tish olish...) qancha davom etishini admin «Xizmatlar va vaqtlar» bo‘limida belgilaydi."),
    ],
    foot: [btn("green", "Saqlash", act(async () => {
      await api(path, {
        workStart: workStart.value, workEnd: workEnd.value,
        lunchStart: lunch ? lunchStart.value : "", lunchEnd: lunch ? lunchEnd.value : "",
        workDays: [...days].join(""),
      });
      haptic("success");
      toast("Ish vaqti saqlandi.");
      back();
    }))],
  });
}

/** Yozilgan bemor qatori: vaqt + ism + qancha davom etishi (+ tugma). onclick bo'lsa, qator bosiladi. */
function patientRow(t, button, onclick) {
  const late = t.etaAt && toMin(t.etaAt) - toMin(t.startAt) >= 5;
  const meta = [`~${t.minutes} daq`, `${t.number}-raqam`];
  if (late) meta.push(`taxminan ${t.etaAt} da`);
  if (!t.userId) meta.push(t.patientPhone ? "registraturadan" : "telefoni yo‘q, ismi bilan chaqiring");
  return h(onclick ? "button" : "div", { type: onclick ? "button" : undefined, class: "card", onclick },
    h("div", { class: "num time" }, t.startAt),
    h("div", { class: "grow" },
      h("div", { class: "name" }, t.patientName),
      h("div", { class: "meta" }, meta.join(" · "))),
    button,
    onclick && icon("chevron", 22, "var(--mu)"));
}

/** Shifokor: bu bemorning qabuli qancha davom etadi? Keyingilarning vaqti shunga qarab suriladi. */
function screenTicketMinutes(s, t) {
  let minutes = t.minutes;
  const chips = h("div", { class: "chips" });
  const paint = () => chips.replaceChildren(...[...new Set([15, 20, 30, 40, 45, 60, 90, 120, 180, t.minutes])].sort((a, b) => a - b)
    .map((m) => h("button", {
      type: "button", class: "chip" + (m === minutes ? " on" : ""), "aria-pressed": String(m === minutes),
      onclick: () => { minutes = m; paint(); },
    }, m < 60 || m % 60 ? `${m} daq` : `${m / 60} soat`)));
  paint();
  view(s, {
    sub: "shifokor",
    body: [
      title("Qabul qancha davom etadi?", `${t.startAt} · ${t.patientName}`),
      chips,
      h("div", { class: "note" },
        "Masalan, bemor «plomba» deb yozilgan, lekin kanal davolash kerak bo‘lsa: 1 soat tanlang. " +
        "Keyingi bemorlarning vaqti shunga qarab suriladi va ularga bot xabar beradi."),
    ],
    foot: [btn("green", "Saqlash", act(async () => {
      await api(`/tickets/${t.id}/minutes`, { minutes });
      haptic("success");
      toast("Saqlandi.");
      back();
    }))],
  });
}

// ---------------------------------------------------------------- REGISTRATURA

/** Registratura: bugungi hamma navbatlar. */
async function screenReg(s) {
  if (!app.me) await loadMe();
  const list = h("div", { class: "list" });
  const search = h("input", { type: "search", placeholder: "Shifokor yoki bo‘lim", "aria-label": "Shifokor yoki bo‘lim" });
  let doctors = [];
  const paint = () => {
    const text = search.value.trim().toLowerCase();
    const shown = doctors.filter((d) => !text || d.fullName.toLowerCase().includes(text) || d.departmentName.toLowerCase().includes(text));
    list.replaceChildren(...(shown.length ? shown.map((d) =>
      h("button", { type: "button", class: "card", onclick: () => go(screenRegDoctor, d.id) },
        h("div", { class: "grow" },
          h("div", { class: "name" }, d.fullName),
          h("div", { class: "meta" },
            `${d.departmentName}, ` + (d.current ? `ichkarida ${d.current}` : `${d.room}-xona`) +
            (d.onBreak ? " · tanaffus" : "") + (!d.accepting ? " · qabul yo‘q" : ""))),
        h("div", { class: "count" }, h("b", {}, d.waiting), h("span", {}, "kutmoqda"))))
      : [h("div", { class: "note" }, doctors.length ? "Hech narsa topilmadi." : "Hali shifokor qo‘shilmagan.")]));
  };
  const load = async () => { doctors = await get("/doctors"); paint(); };
  search.addEventListener("input", paint);
  await load();

  view(s, {
    sub: roleSub(),
    body: [title("Bugungi navbatlar"), h("div", { class: "search" }, icon("search", 26, "var(--mu)"), search), list],
    foot: [btn("primary", "Navbat yozish", () => go(screenWrite))],
  });
  every(s, 8000, load);
}

/** Registratura: bitta shifokor navbati (bekor qilish, qaytarish). */
async function screenRegDoctor(s, doctorId) {
  const load = async () => {
    const q = await get("/queue", { doctorId });
    const d = q.doctor;
    const small = (cls, text, fn) => h("button", { type: "button", class: "btn small " + cls, onclick: act(fn) }, text);
    const cancel = (t) => small("", "Bekor", async () => {
      if (!(await ask(`${t.number} — ${t.patientName}. Navbatni bekor qilasizmi?`))) return;
      await api(`/tickets/${t.id}/cancel`, {});
      await load();
    });
    const giveBack = (t) => small("primary", "Qaytarish", async () => {
      await api(`/tickets/${t.id}/return`, {});
      toast(`${t.number} navbatga qaytarildi.`);
      await load();
    });

    view(s, {
      sub: roleSub(),
      body: [
        title(d.fullName,
          `${d.departmentName}, ${d.room}-xona. ` + (q.current ? `Hozir ichkarida ${q.current.number}.` : "Hozir xonada hech kim yo‘q.") +
          (d.onBreak ? " Tanaffusda." : "")),
        q.current && patientRow(q.current, h("span", { class: "meta" }, "ichkarida")),
        h("div", { class: "section" }, `Kutmoqda: ${q.waiting.length}`),
        h("div", { class: "list" },
          q.waiting.length ? q.waiting.map((t) => patientRow(t, cancel(t))) : h("div", { class: "note" }, "Hech kim kutmayapti.")),
        q.noShow.length > 0 && h("div", { class: "section" }, "Kelmadi"),
        q.noShow.length > 0 && h("div", { class: "list" }, q.noShow.map((t) => patientRow(t, giveBack(t)))),
      ],
      foot: [btn("primary", "Navbat yozish", () => { draft.doctor = d; go(screenWrite); })],
    });
  };
  await load();
  every(s, 6000, load);
}

/** Navbat yozish formasi (ekranlar orasida saqlanadi). */
const draft = { doctor: null, name: "", phone: "", serviceId: null };

async function screenWrite(s) {
  const d = draft.doctor;
  const options = d ? await get(`/doctors/${d.id}/booking`, draft.serviceId ? { serviceId: draft.serviceId } : {}) : null;
  if (options) draft.serviceId = options.serviceId;
  const todaySlots = options && options.day === options.days[0].day ? options.slots : [];
  const name = h("input", { class: "field", value: draft.name, "aria-label": "Ism va familiya", oninput: (e) => { draft.name = e.target.value; } });
  const phone = h("input", {
    class: "field", type: "tel", inputmode: "tel", value: draft.phone, "aria-label": "Telefon",
    oninput: (e) => { draft.phone = e.target.value; },
  });
  view(s, {
    sub: roleSub(),
    body: [
      title("Navbat yozish", "Telefoni yo‘q bemorlar uchun"),
      h("button", { type: "button", class: "card", onclick: () => go(screenPickDoctor) },
        h("div", { class: "grow" },
          h("div", { class: "name" }, d ? `${d.departmentName}, ${d.fullName}` : "Shifokorni tanlang"),
          d && h("div", { class: "meta" }, `${d.room}-xona, bugun ${d.waiting} kishi yozilgan`)),
        icon("chevron", 24, "var(--mu)")),
      options && h("div", { class: "label" }, "Nima qilinadi?"),
      options && h("div", { class: "chips" }, options.services.map((x) => h("button", {
        type: "button", class: "chip" + (x.id === draft.serviceId ? " on" : ""),
        onclick: () => { draft.serviceId = x.id; render(); },
      }, `${x.name} · ${x.minutes} daq`))),
      options && h("div", { class: "note" }, todaySlots.length
        ? `Bugungi eng yaqin bo‘sh vaqt: ${todaySlots[0]}.`
        : "Bugun bo‘sh vaqt qolmagan: bemor oxiriga yoziladi."),
      h("div", { class: "label" }, "Ism va familiya"), name,
      h("div", { class: "label" }, "Telefon (bo‘lmasa, bo‘sh qoldiring)"), phone,
    ],
    foot: [
      btn("primary", "Raqam berish", act(async () => {
        if (!draft.doctor) throw new Error("Shifokorni tanlang.");
        const t = await api("/walkin", { doctorId: draft.doctor.id, fullName: draft.name, phone: draft.phone, serviceId: draft.serviceId });
        draft.name = "";
        draft.phone = "";
        haptic("success");
        replace(screenWritten, t);
      })),
      btn("", "Hamma navbatlar", () => reset(screenReg)),
    ],
  });
}

async function screenPickDoctor(s) {
  const doctors = await get("/doctors");
  view(s, {
    sub: roleSub(),
    body: [
      title("Shifokorni tanlang"),
      h("div", { class: "list" }, doctors.map((d) => doctorCard(d, () => { draft.doctor = d; draft.serviceId = null; back(); }, true))),
    ],
  });
}

/** Raqam berildi: qog'ozga yozib berish uchun katta ko'rinishda. */
function screenWritten(s, t) {
  view(s, {
    sub: roleSub(),
    tone: "blue",
    body: [
      h("div", { class: "hero" },
        h("h2", { style: "font-family:var(--font);font-size:32px" }, t.patientName),
        h("div", { class: "big time" }, t.startAt),
        h("div", { class: "room" }, `${t.room}-xona · ${t.number}-raqam`),
        h("div", { class: "who" }, `${t.departmentName}, ${t.doctorName}`, h("br"), `Oldida ${t.ahead} kishi yozilgan`)),
      spacer(),
      h("div", { class: "bottom-msg" }, h("b", {}, "Vaqt, xona va raqamni qog‘ozga yozib bering.")),
    ],
    foot: [btn("", "Yana navbat yozish", () => replace(screenWrite))],
  });
}

// ---------------------------------------------------------------- ADMIN

const ROLE_INFO = {
  shifokor: ["Shifokor", "o‘z navbatini boshqaradi"],
  registratura: ["Registratura", "navbat yozadi, hammasini ko‘radi"],
  admin: ["Admin", "shifokor va rollarni boshqaradi"],
  bemor: ["Bemor", "xodim huquqi yo‘q"],
};

/** Admin: arizalar va shifokorlar. */
async function screenAdmin(s) {
  const load = async () => {
    const [me, requests, doctors] = await Promise.all([loadMe(), get("/admin/requests"), get("/doctors")]);
    const decide = (r, action) => act(async () => {
      if (action === "reject" && !(await ask(`${r.fullName} arizasini rad etasizmi?`))) return;
      await api(`/admin/requests/${r.id}/${action}`, {});
      haptic("success");
      toast(action === "approve" ? "Tasdiqlandi." : "Rad etildi.");
      await load();
    });

    view(s, {
      sub: "admin",
      body: [
        title("Shifokorlar", `${doctors.length} ta`),
        requests.length > 0 && h("div", { class: "section" }, `Yangi arizalar: ${requests.length}`),
        requests.map((r) =>
          h("div", { class: "card", style: "flex-direction:column;align-items:stretch" },
            h("div", { class: "doc-head" }, avatar(r, 56), h("div", { class: "grow" }, h("div", { class: "name" }, r.fullName),
              h("div", { class: "meta" }, `${r.departmentName}, ${r.room}-xona · ${formatPhone(r.phone) || "telefon yo‘q"}`),
              !r.photoUrl && h("div", { class: "meta" }, "rasm yuklanmagan"))),
            h("div", { class: "btn-row" },
              h("button", { type: "button", class: "btn small green", onclick: decide(r, "approve") }, "Tasdiqlash"),
              h("button", { type: "button", class: "btn small red", onclick: decide(r, "reject") }, "Rad etish")))),
        btn("primary", "Shifokor qo‘shish", () => go(screenAddDoctor)),
        btn("", "Xizmatlar va vaqtlar", () => go(screenServices)),
        !me.doctor && h("button", { type: "button", class: "link-btn", onclick: () => go(screenDoctorSignup) },
          "Men ham qabul qilaman"),
        h("div", { class: "list" }, doctors.map((d) =>
          h("button", { type: "button", class: "card", onclick: () => go(screenAdminDoctor, d.id) },
            avatar(d, 48),
            h("div", { class: "grow" },
              h("div", { class: "name" }, d.fullName),
              h("div", { class: "meta" }, `${d.departmentName}, ${d.room}-xona` + (d.userId ? "" : " · xodim ulanmagan")),
              h("div", { class: "doc-line" }, ratingLine(d))),
            icon("chevron", 24, "var(--mu)")))),
      ],
      foot: [btn("", "Xodimlar va rollar", () => go(screenStaff))],
    });
  };
  await load();
  every(s, 15000, load);
}

/** Admin: har yo'nalishda nima qilinadi va taxminan qancha vaqt oladi. */
async function screenServices(s) {
  const [deps, services] = await Promise.all([departments(), get("/services")]);
  view(s, {
    sub: "admin",
    body: [
      title("Xizmatlar va vaqtlar",
        "Bemor yozilayotganda ishni tanlaydi: shunga qarab qabul qancha davom etishi va keyingi bemor qachon yozilishi bilinadi."),
      ...groupBySection(deps).flatMap((group) => [
        h("div", { class: "section" }, group.name),
        ...group.deps.map((dep) => h("div", { class: "card svc-group" },
          h("div", { class: "name" }, dep.name),
          services.filter((x) => x.departmentId === dep.id).map((x) =>
            h("button", { type: "button", class: "svc-row", onclick: () => go(screenServiceEdit, dep, x) },
              h("span", { class: "grow" }, x.name), h("b", {}, `${x.minutes} daq`), icon("chevron", 18, "var(--mu)"))),
          h("button", { type: "button", class: "link-btn left", onclick: () => go(screenServiceEdit, dep, null) }, "+ Xizmat qo‘shish"))),
      ]),
    ],
  });
}

function screenServiceEdit(s, dep, svc) {
  let minutes = svc ? svc.minutes : 30;
  const name = h("input", { class: "field", value: svc ? svc.name : "", placeholder: "Masalan: Plomba qo‘yish", "aria-label": "Xizmat nomi" });
  const chips = h("div", { class: "chips" });
  const paint = () => chips.replaceChildren(...[...new Set([10, 15, 20, 30, 40, 45, 60, 90, 120, 180, minutes])].sort((a, b) => a - b)
    .map((m) => h("button", {
      type: "button", class: "chip" + (m === minutes ? " on" : ""), "aria-pressed": String(m === minutes),
      onclick: () => { minutes = m; paint(); },
    }, m < 60 || m % 60 ? `${m} daq` : `${m / 60} soat`)));
  paint();
  view(s, {
    sub: "admin",
    body: [
      title(svc ? "Xizmatni o‘zgartirish" : "Yangi xizmat", dep.name),
      h("div", { class: "label" }, "Nomi"), name,
      h("div", { class: "label" }, "Taxminan qancha vaqt oladi?"), chips,
      h("div", { class: "note" }, "Shifokordan so‘rab yozing. Aniq bo‘lmasa, biroz ko‘proq qo‘ying: bemor kutgandan ko‘ra shifokor 5 daqiqa dam olgani yaxshi."),
      svc && h("button", {
        type: "button", class: "link-btn danger",
        onclick: act(async () => {
          if (!(await ask(`«${svc.name}» ro‘yxatdan olib tashlansinmi?`))) return;
          await api(`/admin/services/${svc.id}/remove`, {});
          toast("Olib tashlandi.");
          back();
        }),
      }, "Ro‘yxatdan olib tashlash"),
    ],
    foot: [btn("green", "Saqlash", act(async () => {
      await api("/admin/services", { id: svc ? svc.id : undefined, departmentId: dep.id, name: name.value, minutes });
      haptic("success");
      toast("Saqlandi.");
      back();
    }))],
  });
}

async function screenAdminDoctor(s, doctorId) {
  const load = async () => {
    const d = (await get("/doctors")).find((x) => x.id === doctorId);
    if (!d) return back();
    view(s, {
      sub: "admin",
      body: [
        ...doctorProfile(d).slice(0, 3),
        btn("", d.photoUrl ? "Rasmni almashtirish" : "Rasm yuklash", async () => {
          if (await choosePhotoAndSend(`/admin/doctors/${d.id}/photo`)) await load();
        }),
        !d.userId && h("div", { class: "note" }, "Bu profilga xodim ulanmagan: bemorlar unga hozircha navbat ololmaydi. «Xodimlar va rollar» bo‘limida unga shifokor rolini bering."),
        btn("", "Navbatini ko‘rish", () => go(screenRegDoctor, d.id)),
        btn("", `Ish vaqti: ${d.schedule.daysText}, ${hoursText(d.schedule)}`, () => go(screenSchedule, d, `/admin/doctors/${d.id}/schedule`)),
        btn("", d.accepting ? "Bugun qabul yo‘q deb belgilash" : "Qabulni ochish", act(async () => {
          await api("/doctor/accepting", { doctorId: d.id, accepting: !d.accepting });
          await load();
        })),
        spacer(),
      ],
      foot: [btn("red", "Ro‘yxatdan olib tashlash", act(async () => {
        if (!(await ask(`${d.fullName} ro‘yxatdan olib tashlansinmi?`))) return;
        await api(`/admin/doctors/${d.id}/remove`, {});
        toast("Olib tashlandi.");
        back();
      }))],
    });
  };
  await load();
}

async function screenAddDoctor(s) {
  const deps = await departments();
  let departmentId = null;
  const name = h("input", { class: "field", "aria-label": "Ism va familiya" });
  const room = h("input", { class: "field", inputmode: "numeric", placeholder: "Masalan: 8", "aria-label": "Xona" });
  const chips = h("div", { class: "chips" });
  const paintChips = () => chips.replaceChildren(...deps.map((d) =>
    h("button", {
      type: "button", class: "chip" + (d.id === departmentId ? " on" : ""),
      onclick: () => { departmentId = d.id; paintChips(); },
    }, d.name)));
  paintChips();

  view(s, {
    sub: "admin",
    body: [
      title("Yangi shifokor"),
      h("div", { class: "label" }, "Ism va familiya"), name,
      h("div", { class: "label" }, "Bo‘lim"), chips,
      h("div", { class: "label" }, "Xona"), room,
      h("div", { class: "note" }, "Shifokor o‘zi ham botda «Men shifokorman» orqali ariza bera oladi."),
    ],
    foot: [btn("green", "Saqlash", act(async () => {
      if (!departmentId) throw new Error("Bo‘limni tanlang.");
      await api("/admin/doctors", { fullName: name.value, departmentId, room: room.value });
      haptic("success");
      toast("Shifokor qo‘shildi.");
      back();
    }))],
  });
}

async function screenStaff(s) {
  const staff = await get("/admin/staff");
  view(s, {
    sub: "admin",
    body: [
      title("Xodimlar", `${staff.length} kishi`),
      h("div", { class: "list" }, staff.map((u) =>
        h("div", { class: "card" }, icon("person", 30, "var(--ac)"),
          h("div", { class: "grow" },
            h("div", { class: "name" }, u.fullName),
            h("div", { class: "meta" }, `${ROLE_INFO[u.role][0]} · ${formatPhone(u.phone)}`))))),
    ],
    foot: [btn("primary", "Rol berish", () => go(screenRole))],
  });
}

/** Rol berish: telefon bo'yicha topish, rol tanlash. */
async function screenRole(s) {
  const doctors = await get("/doctors");
  const phone = h("input", { class: "field", type: "tel", inputmode: "tel", placeholder: "+998 90 123 45 67", "aria-label": "Xodimning telefoni" });
  const result = h("div", { style: "display:flex;flex-direction:column;gap:10px" });
  const state = { user: null, role: null, doctorId: null };

  const paint = () => {
    if (!state.user) return result.replaceChildren();
    const u = state.user;
    const choices = doctors.filter((d) => !d.userId || d.userId === u.id);
    result.replaceChildren(...[
      h("div", { class: "card" }, icon("person", 30, "var(--ac)"),
        h("div", { class: "grow" }, h("div", { class: "name" }, u.fullName),
          h("div", { class: "meta" }, `Hozirgi roli: ${u.role}`))),
      ...Object.entries(ROLE_INFO).map(([key, [label, hint]]) =>
        h("button", {
          type: "button", class: "card radio" + (state.role === key ? " on" : ""), role: "radio",
          "aria-checked": String(state.role === key), onclick: () => { state.role = key; paint(); },
        }, h("span", { class: "dot" }), h("div", { class: "grow" }, h("div", { class: "name" }, label), h("div", { class: "meta" }, hint)))),
      state.role === "shifokor" && h("div", { class: "label" }, "Qaysi shifokor profili?"),
      state.role === "shifokor" && h("div", { class: "chips" }, choices.length
        ? choices.map((d) => h("button", {
            type: "button", class: "chip" + (state.doctorId === d.id ? " on" : ""),
            onclick: () => { state.doctorId = d.id; paint(); },
          }, `${d.fullName}, ${d.room}-xona`))
        : h("div", { class: "note" }, "Bo‘sh profil yo‘q. Avval «Shifokor qo‘shish» orqali qo‘shing.")),
    ].filter(Boolean));
  };

  view(s, {
    sub: "admin",
    body: [
      title("Rol berish", "Xodim avval botda ro‘yxatdan o‘tgan bo‘lishi kerak."),
      h("div", { class: "label" }, "Xodimning telefoni"), phone,
      btn("", "Topish", act(async () => {
        state.user = await api("/admin/find-user", { phone: phone.value });
        state.role = state.user.role;
        state.doctorId = null;
        paint();
      })),
      result,
    ],
    foot: [btn("green", "Rolni saqlash", act(async () => {
      if (!state.user) throw new Error("Avval xodimni toping.");
      await api("/admin/role", { userId: state.user.id, role: state.role, doctorId: state.doctorId });
      haptic("success");
      toast("Rol saqlandi.");
      back();
    }))],
  });
}

// =====================================================================
// ISHGA TUSHIRISH
// =====================================================================

paintTheme();
if (tg) {
  tg.ready();
  tg.expand();
  // Ro'yxatni pastga surganda mini app tasodifan yopilib ketmasin (Telegram 7.7+)
  if (tg.isVersionAtLeast && tg.isVersionAtLeast("7.7") && tg.disableVerticalSwipes) tg.disableVerticalSwipes();
  tg.onEvent("themeChanged", paintTheme);
}
if (tg && tg.initData) reset(screenHome);
else reset(screenNoTelegram);
