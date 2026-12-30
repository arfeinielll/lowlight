"use strict";

const $ = (id) => document.getElementById(id);

const GENRES = {
  Action: "Боевик", Adventure: "Приключения", Biography: "Биография", Comedy: "Комедия", Crime: "Криминал",
  Documentary: "Документальный", Drama: "Драма", Family: "Семейный", Fantasy: "Фэнтези", "Film-Noir": "Нуар",
  "Game-Show": "Телеигра", History: "История", Horror: "Ужасы", Music: "Музыка", Musical: "Мюзикл",
  Mystery: "Детектив", News: "Новости", "Reality-TV": "Реалити-шоу", Romance: "Мелодрама", "Sci-Fi": "Фантастика", Short: "Короткометражка",
  Sport: "Спорт", "Talk-Show": "Ток-шоу", Thriller: "Триллер", War: "Военный", Western: "Вестерн",
};
const VOTES = [1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, Infinity];
const FIRST = 12, PAGE = 30; // cards drawn at once after a filter change and while scrolling
const AHEAD = 800;           // px below the screen where the next cards are drawn
const IMAGES = "https://image.tmdb.org/t/p/";

// By the number of films made in the country over the whole history (Wikidata). The rest follow by the size of the base.
const COUNTRY_ORDER = [
  "США", "Индия", "Франция", "Германия", "Италия", "Великобритания", "Япония", "Дания", "Южная Корея", "Канада",
  "СССР", "Испания", "Чехия", "Мексика", "Швеция", "Австралия", "Иран", "Аргентина", "Индонезия", "Польша", "Турция",
  "Россия", "Бразилия", "Египет", "Китай", "Гонконг", "Нидерланды", "Финляндия", "Бельгия", "Филиппины", "Австрия",
  "Израиль", "Швейцария", "Румыния", "Нигерия", "Венгрия", "Норвегия", "Украина", "Перу", "Чехословакия", "ГДР",
  "Греция", "Тайвань", "Югославия", "Малайзия", "Португалия", "Таиланд", "Бангладеш", "ЮАР", "Пакистан", "Болгария",
  "Колумбия", "Ирландия", "Чили", "Албания", "Шри-Ланка", "Латвия",
];

/* ---------- state ---------- */

const DEFAULTS = {
  type: "all", hideSeen: false, onlySeen: false, onlyWant: false,
  gIn: [], gEx: [], gMode: "any", cIn: [], cEx: [],
  y1: null, y2: null, // first and last year, both set or both empty
  v1: 3, v2: VOTES.length - 1, r1: 1, r2: 10,
  sort: "votes",
};

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: keep working without saving */ }
}

let S = { ...structuredClone(DEFAULTS), ...read("filters.v2", {}) };
const marks = {}; // imdb id -> "seen" | "want", kept only in this browser
function readMarks() {
  for (const id of Object.keys(marks)) delete marks[id];
  Object.assign(marks, read("marks", {}));
  // For a few hours on 29.12.2026 the marks were kept in another form, [value, time], and "" meant a removed one.
  for (const [id, [value]] of Object.entries(read("marks.v2", {}))) if (value) marks[id] = value; else delete marks[id];
}
readMarks();
let FILMS = []; // the most voted first
let byRating = null, byYear = null; // the same films in the other orders, made when they are first needed
let films = new Map(); // imdb id -> film
let shown = [];
let rendered = 0;
let openId = null;

/* ---------- formatting ---------- */

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n) => n.toLocaleString("ru-RU");
const rate = (r) => r.toFixed(1).replace(".", ",");
const plural = (n, one, few, many) => {
  const a = n % 100, b = n % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
};
function duration(min) {
  if (!min) return "";
  const h = Math.floor(min / 60), m = min % 60;
  return [h && `${h}\u00a0ч`, m && `${m}\u00a0мин`].filter(Boolean).join("\u00a0");
}
function years(f) {
  if (f.type !== "series" || f.end === f.year) return String(f.year);
  return f.end ? `${f.year}–${f.end}` : `с ${f.year}`;
}
const kpLink = (f) => f.kp
  ? `https://www.kinopoisk.ru/film/${encodeURIComponent(f.kp)}/`
  : `https://www.kinopoisk.ru/index.php?kp_query=${encodeURIComponent(`${f.ru} ${f.year}`)}`;

/* ---------- filtering and sorting ---------- */

// A title with few votes is pulled towards the average of the whole base.
const PULL = 25000;
let average = 0;
const weighted = (f) => (f.votes * f.rating + PULL * average) / (f.votes + PULL);
const ordered = () => S.sort === "votes" ? FILMS
  : S.sort === "new" ? byYear ??= FILMS.toSorted((a, b) => b.year - a.year) // within a year the most voted stay first
  : byRating ??= FILMS.map((f) => [weighted(f), f]).sort((a, b) => b[0] - a[0]).map(([, f]) => f);

// Each order is made once: sorting 60 thousand titles on every click is slow on a phone.
function useBase({ fields, rows, mean, built }) {
  FILMS = rows.map((row) => {
    const f = {};
    for (let i = 0; i < fields.length; i++) f[fields[i]] = row[i];
    return f;
  }).sort((a, b) => b.votes - a.votes);
  byRating = byYear = null;
  average = mean;
  films = new Map(FILMS.map((f) => [f.id, f]));
  $("built").textContent = `База от ${new Date(built).toLocaleDateString("ru-RU")}. `;
}

function common(a, b) {
  for (const v of a) if (b.includes(v)) return true;
  return false;
}

const onlyMark = () => S.onlySeen ? "seen" : S.onlyWant ? "want" : null; // the list shows only films with this mark

function select() {
  const min = VOTES[S.v1], max = VOTES[S.v2], only = onlyMark();
  return ordered().filter((f) => {
    if (S.type !== "all" && f.type !== S.type) return false;
    if (S.hideSeen && marks[f.id] === "seen") return false;
    if (only && marks[f.id] !== only) return false;
    if (f.votes < min || f.votes > max || f.rating < S.r1 || f.rating > S.r2) return false;
    if (S.y1 && (f.year < S.y1 || f.year > S.y2)) return false;
    if (common(S.gEx, f.genres) || common(S.cEx, f.countries)) return false;
    if (S.gIn.length && !(S.gMode === "all" ? S.gIn.every((g) => f.genres.includes(g)) : common(S.gIn, f.genres))) return false;
    if (S.cIn.length && !common(S.cIn, f.countries)) return false;
    return true;
  });
}

/* ---------- list ---------- */

const posterUrl = (f) => esc(`${IMAGES}w342${f.poster}`);
const posterHtml = (f) => f.poster
  ? `<div class="poster"><img src="${posterUrl(f)}" alt="" loading="lazy" decoding="async"></div>`
  : `<div class="poster none"><span>Постера нет</span></div>`;

// A picture that did not load must not leave a broken icon. Errors of pictures do not bubble, so they are caught on the way down.
document.addEventListener("error", (e) => {
  if (e.target.tagName !== "IMG") return;
  const poster = e.target.closest(".poster"), back = e.target.closest(".panel-bg");
  if (poster) { poster.classList.add("none"); poster.innerHTML = "<span>Постер не загрузился</span>"; }
  if (back) back.remove();
}, true);

// The copy button is glued to the last word, so it never wraps onto a line of its own.
function copyable(f, key) {
  const words = f[key].split(" "), last = words.pop();
  const label = key === "ru" ? "Скопировать название" : "Скопировать английское название";
  return `${esc(words.map((w) => `${w} `).join(""))}<span class="nowrap">${esc(last)}<button class="copy" data-copy="${key}" title="${label}" aria-label="${label}: ${esc(f[key])}"><svg viewBox="0 0 16 16" aria-hidden="true"><path class="i-copy" d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3"/><path class="i-ok" d="M3 8.5l3.5 3.5L13 4.5"/></svg></button></span>`;
}

// A long word makes the name smaller instead of breaking in the middle. CSS needs the width of the longest part that
// cannot be split, in font sizes. The widths belong to the font of names: with another font measure them anew.
const LETTERS = new Map([[".,:;!-'ijlftIJ", .36], ["абеёотуьягзсэГСcrzsaegovyS0123456789?«»", .51], ["мфыИНПФЦАКОЧHNADGKOQUw", .72], ["жшщюЖМШЩЮmMW", .88]]
  .flatMap(([letters, w]) => [...letters].map((c) => [c, w])));
function fit(name) {
  const words = name.split(" "), last = words.pop(); // the last word is glued to the copy button, even at a hyphen
  const parts = [...words.flatMap((w) => w.split(/(?<=[-–—])/)), last];
  const em = Math.max(...parts.map((w) => [...w].reduce((sum, c) => sum + (LETTERS.get(c) ?? .59), 0)));
  return em > 5 ? ` style="--em:${em.toFixed(2)}"` : "";
}

const textHtml = (f) => `
  <h2 class="title"><span class="fit"${fit(f.ru)}>${copyable(f, "ru")}</span></h2>
  <button class="card-open" data-open aria-expanded="false" aria-label="Описание: ${esc(f.ru)}"></button>
  ${bodyHtml(f)}`;

const DOT = "\u00A0· "; // a line may end with the dot, but never start with it

// English title with a copy button, then the original one when it adds something new.
function secondTitle(f) {
  const parts = [f.en !== f.ru && copyable(f, "en"), !f.en.startsWith(f.orig) && f.orig !== f.ru && esc(f.orig)].filter(Boolean);
  return parts.length ? `<p class="orig">${parts.join(DOT)}</p>` : "";
}

const bodyHtml = (f) => `
  ${secondTitle(f)}${factsHtml(f)}`;

const factsHtml = (f) => `
  <p class="facts">${[years(f), f.countries.join(", "), duration(f.min)].filter(Boolean).map(esc).join(DOT)}</p>
  <p class="genres">${f.genres.map((g) => esc(GENRES[g] ?? g)).join(", ")}</p>`;

const actionsHtml = (f) => `
  <div class="actions">
    <button class="mark" data-mark="seen" aria-pressed="${marks[f.id] === "seen"}">Смотрел</button>
    <button class="mark" data-mark="want" aria-pressed="${marks[f.id] === "want"}">Хочу посмотреть</button>
    <a class="ext" href="https://www.imdb.com/title/${esc(f.id)}/" target="_blank" rel="noopener">IMDb</a>
    <a class="ext" href="${esc(kpLink(f))}" target="_blank" rel="noopener">Кинопоиск</a>
  </div>`;

const scoreHtml = (f) => `
  <div class="score"><b>${rate(f.rating)}</b><span>${num(f.votes)} ${plural(f.votes, "оценка", "оценки", "оценок")}</span></div>`;

const cardHtml = (f) => `
  <article class="card${marks[f.id] === "seen" ? " seen" : ""}" data-id="${esc(f.id)}"${f.poster ? ` style="--poster:url('${posterUrl(f)}')"` : ""}>
    ${posterHtml(f)}
    <div class="info"><div class="info-text">${textHtml(f)}</div>${actionsHtml(f)}</div>
    ${scoreHtml(f)}
    <div class="more"><div><p class="desc"></p></div></div>
  </article>`;

function renderMore(count = PAGE) {
  if (rendered >= shown.length) return;
  const next = shown.slice(rendered, rendered + count);
  $("list").insertAdjacentHTML("beforeend", next.map(cardHtml).join(""));
  rendered += next.length;
  if (openId) markOpen();
  if (phone.matches && next.some((f) => f.id === openId)) showText(openId); // the open card was drawn anew, without its text
}
const fill = () => {
  while (rendered < shown.length && $("sentinel").getBoundingClientRect().top < innerHeight + AHEAD) renderMore();
};

function drawCount() {
  const n = shown.length;
  const word = S.type === "film" ? plural(n, "фильм", "фильма", "фильмов")
    : S.type === "series" ? plural(n, "сериал", "сериала", "сериалов")
    : ""; // no word fits films and series together, so the number stands alone
  $("count").textContent = word ? `${num(n)} ${word}` : `Найдено: ${num(n)}`;
  $("applyFilters").textContent = `Показать ${num(n)} ${word}`.trim();
  return drawRest();
}

// Marked films can be hidden by the other filters, first of all by the number of votes. Without a word about it they would seem lost.
function drawRest() {
  const only = onlyMark();
  const all = only ? Object.keys(marks).filter((id) => marks[id] === only && films.has(id)).length : 0;
  const n = all - shown.length;
  $("rest").hidden = !only || !n;
  $("rest").firstElementChild.textContent = `Другие фильтры скрывают ${shown.length ? "ещё " : ""}${num(n)} ${plural(n, "отметку", "отметки", "отметок")}.`;
  return all;
}

function render() {
  shown = select();
  rendered = 0;
  const marked = drawCount();
  $("list").innerHTML = "";
  if (shown.length) { renderMore(FIRST); fill(); }
  else if (onlyMark() && !marked) $("list").innerHTML = `
    <div class="empty"><h2>Здесь пока пусто</h2>
    <p>Отмечай фильмы кнопкой «${S.onlySeen ? "Смотрел" : "Хочу посмотреть"}», и они появятся в этом списке.</p></div>`;
  else $("list").innerHTML = `
    <div class="empty"><h2>Ничего не нашлось</h2>
    <p>Под такие условия не подходит ни один фильм. Убери часть фильтров сверху или начни заново.</p>
    <button class="primary" data-reset>Сбросить фильтры</button></div>`;
}

// After a mark only the cards that came or went are touched: a long list takes too long to draw again.
function update(ids) {
  const had = shown.length;
  shown = select();
  if (!had || !shown.length || ids.length > 20) { // many at once come from a file
    const y = scrollY, count = rendered;
    render();
    while (rendered < count && rendered < shown.length) renderMore();
    return scrollTo(0, y);
  }
  const list = $("list"), place = (id) => shown.findIndex((f) => f.id === id);
  const card = (id) => list.querySelector(`.card[data-id="${id}"]`);
  for (const id of ids) if (place(id) < 0 && card(id)) { card(id).remove(); rendered--; }
  // The cards on the page are always the first ones of the list, so a returned film goes before the card that has its place now.
  for (const i of ids.map(place).filter((i) => i >= 0 && !card(shown[i].id)).sort((a, b) => a - b)) {
    if (i >= rendered) continue; // it will come with the next cards
    list.children[i].insertAdjacentHTML("beforebegin", cardHtml(shown[i]));
    rendered++;
    if (shown[i].id === openId) { markOpen(); if (phone.matches) showText(openId); }
  }
  drawCount();
  fill();
}

/* The place in the list survives a reload, also when a phone has thrown the tab out of memory. It belongs to the tab. */
history.scrollRestoration = "manual"; // the browser would try it while the list is still short
function savePlace() {
  if (leaving || $("layout").hidden) return;
  const card = scrollY > 0 && [...$("list").children].find((c) => c.getBoundingClientRect().bottom > document.querySelector(".bar").offsetHeight);
  try {
    if (card?.dataset.id) sessionStorage.setItem("place", JSON.stringify([card.dataset.id, Math.round(card.getBoundingClientRect().top)]));
    else sessionStorage.removeItem("place");
  } catch { /* storage is closed: the list opens from the start */ }
}
function restorePlace() {
  let place;
  try { place = JSON.parse(sessionStorage.getItem("place")); sessionStorage.removeItem("place"); } catch { /* the same */ }
  const i = place ? shown.findIndex((f) => f.id === place[0]) : -1;
  if (i < 0) return;
  if (rendered <= i) renderMore(i + 1 - rendered);
  const card = $("list").children[i], go = () => scrollTo(0, scrollY + card.getBoundingClientRect().top - place[1]);
  go();
  fill();
  // The letters of the theme may come later and change the height of the cards above. Correct it, unless the person already moves.
  let still = true;
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) addEventListener(type, () => { still = false; }, { once: true, passive: true });
  document.fonts.ready.then(() => requestAnimationFrame(() => { if (still && card.isConnected) go(); }));
}
let leaving = false; // a click on the logo opens the list from the start
addEventListener("pagehide", savePlace);
document.addEventListener("visibilitychange", () => { if (document.hidden) savePlace(); });
document.addEventListener("click", (e) => {
  if (!e.target.closest(".home") || e.ctrlKey || e.metaKey || e.shiftKey) return;
  leaving = true;
  try { sessionStorage.removeItem("place"); } catch { /* nothing was saved */ }
});

/* ---------- film details ---------- */

const phone = matchMedia("(max-width: 820px)");
const floating = matchMedia("(min-width: 821px) and (max-width: 1365px)"); // the panel covers the list
const filmById = (id) => films.get(id);

function markOpen() {
  document.querySelectorAll(".card").forEach((c) => {
    const on = c.dataset.id === openId;
    c.classList.toggle("open", on);
    c.querySelector("[data-open]").setAttribute("aria-expanded", on);
  });
}

const REASONS = {
  key: "GitHub больше не принимает этот ключ. Возможно, он удалён или закончился его срок.",
  repo: "Ключ подошёл, но репозиторий lowlight-db он не открывает. В настройках ключа, в «Repository access», должен быть отмечен lowlight-db.",
  wait: "GitHub временно отказал: слишком много запросов. Попробуй через несколько минут.",
  github: "GitHub ответил ошибкой. Попробуй через несколько минут.",
  offline: "Нет связи с GitHub. Проверь интернет.",
};

// Descriptions are stored apart from the list and arrive after the card is opened.
async function showText(id) {
  const put = (text, lang = "ru") => document.querySelectorAll(`[data-id="${id}"] .desc`).forEach((p) => {
    p.textContent = text;
    p.lang = lang;
  });
  const slow = setTimeout(() => put("Загружаю описание…"), 250);
  try {
    const [lang, text] = await Base.text(id) ?? ["ru", "Описания пока нет."];
    clearTimeout(slow);
    put(text, lang);
  } catch (error) {
    clearTimeout(slow);
    put(`Описание не загрузилось. ${REASONS[error.reason] ?? REASONS.github}`);
  }
}

function open(id) {
  openId = id === openId ? null : id;
  markOpen();
  const panel = $("panel");
  const show = Boolean(openId) && !phone.matches;
  if (show) {
    const f = filmById(openId);
    // The card beside it already tells the rest. In a narrower window the panel covers the card, so there .covered is shown too.
    panel.innerHTML = `
      <button class="icon-btn" data-close aria-label="Закрыть описание">✕</button>
      <div class="panel-view">
      <div class="panel-back">
        ${f.poster ? `<div class="panel-bg"><img src="${posterUrl(f)}" alt=""></div>` : ""}
        ${f.back ? `<div class="panel-bg still"><img src="${esc(`${IMAGES}w780${f.back}`)}" alt=""></div>` : ""}
      </div>
      <div class="panel-scroll">
        <div class="panel-in" data-id="${esc(f.id)}">
          <div class="panel-head"><h2 class="title${f.ru.length > 45 ? " long" : ""}"><span class="fit"${fit(f.ru)}>${esc(f.ru)}</span></h2></div>
          <div class="covered">${factsHtml(f)}${scoreHtml(f)}</div>
          <p class="desc"></p>
          ${actionsHtml(f)}
        </div>
      </div>
      </div>`;
    // Browsers that cannot tie an animation to scrolling move the pictures here.
    if (!CSS.supports("animation-timeline: --panel")) {
      const [back, scroll] = [panel.querySelector(".panel-back"), panel.querySelector(".panel-scroll")];
      scroll.onscroll = () => { back.style.transform = `translateY(${-scroll.scrollTop}px)`; };
    }
  }
  if (openId) showText(openId);
  panel.inert = !show;
  $("layout").classList.toggle("has-panel", show);
}

function close() {
  if (!openId) return;
  const id = openId;
  open(id);
  document.querySelector(`.card[data-id="${id}"] [data-open]`)?.focus({ preventScroll: true });
}

phone.addEventListener("change", () => {
  if ($("filters").classList.contains("show")) showFilters(false); // a turned phone can be wide enough for the other layout
  if (openId) { const id = openId; openId = null; open(id); }
});

/* ---------- marks ---------- */

function drawMarks(ids) {
  for (const id of ids) document.querySelectorAll(`[data-id="${id}"]`).forEach((el) => {
    el.classList.toggle("seen", marks[id] === "seen" && el.classList.contains("card"));
    el.querySelectorAll("[data-mark]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mark === marks[id]));
  });
  if (S.hideSeen || onlyMark()) update([...ids]);
}

function setMarks(changes) {
  readMarks(); // another tab may have changed them
  for (const [id, value] of Object.entries(changes)) if (value) marks[id] = value; else delete marks[id];
  write("marks", marks);
  try { if (localStorage.getItem("marks")) localStorage.removeItem("marks.v2"); } catch { /* private mode */ }
  drawMarks(Object.keys(changes));
  drawMarksCount();
}

const markWord = (n) => `${num(n)} ${plural(n, "отметка", "отметки", "отметок")}`;
function drawMarksCount() {
  const n = Object.keys(marks).length;
  $("marksCount").textContent = n ? `Отмечено: ${num(n)}, на этом устройстве` : "";
  $("saveMarks").disabled = !n;
}
addEventListener("storage", (e) => {
  if (e.key !== "marks") return;
  const before = Object.keys(marks);
  readMarks();
  drawMarks(new Set([...before, ...Object.keys(marks)]));
  drawMarksCount();
});

function saveMarksFile() {
  const file = new Blob([JSON.stringify({ site: "LOWLIGHT", saved: new Date().toISOString(), marks }, null, 1)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `lowlight-${new Date().toLocaleDateString("sv")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// Marks from the file are added to the present ones. Where both exist, the file wins: it is opened to bring something back.
async function loadMarksFile(file) {
  let found;
  try { found = JSON.parse(await file.text()).marks; } catch { /* not our file */ }
  const all = Object.entries(found ?? {}).filter(([id, value]) => /^tt\d+$/.test(id) && (value === "seen" || value === "want"));
  if (!all.length) return toast("В этом файле нет отметок");
  const fresh = all.filter(([id, value]) => marks[id] !== value);
  if (!fresh.length) return toast("Все отметки из файла уже на месте");
  const before = Object.fromEntries(fresh.map(([id]) => [id, marks[id]]));
  setMarks(Object.fromEntries(fresh));
  toast(`Из файла добавлено: ${markWord(fresh.length)}`, () => setMarks(before));
}

let toastTimer;
function toast(text, action, { label = "Отменить", time = 5000 } = {}) {
  $("toast").innerHTML = `<span>${esc(text)}</span>${action ? `<button>${label}</button>` : ""}`;
  if (action) $("toast").querySelector("button").onclick = () => { action(); $("toast").classList.remove("show"); };
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), time);
}

async function copyTitle(btn) {
  const text = filmById(btn.closest("[data-id]").dataset.id)[btn.dataset.copy];
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    return toast("Не получилось скопировать: браузер не разрешил");
  }
  toast(`Скопировано: ${text}`);
  btn.classList.add("copied");
  setTimeout(() => btn.classList.remove("copied"), 1500);
}

/* ---------- filter controls ---------- */

const count = (key) => {
  const m = new Map();
  for (const f of FILMS) for (const v of f[key]) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).map(([v]) => v);
};
const rank = (c) => { const i = COUNTRY_ORDER.indexOf(c); return i < 0 ? COUNTRY_ORDER.length : i; };
const nameOf = (kind, v) => (kind === "g" ? GENRES[v] ?? v : v);

const optHtml = (kind) => (v) => `
  <div class="opt" data-kind="${kind}" data-value="${esc(v)}"><button class="opt-in" aria-pressed="false">${esc(nameOf(kind, v))}</button><button class="opt-ex" aria-pressed="false" aria-label="Исключить: ${esc(nameOf(kind, v))}" title="Исключить"></button></div>`;

function buildFilters() {
  const allGenres = count("genres").sort((a, b) => (GENRES[a] ?? a).localeCompare(GENRES[b] ?? b, "ru"));
  const allCountries = count("countries").sort((a, b) => rank(a) - rank(b));
  firstYear = Math.floor(FILMS.reduce((min, f) => Math.min(min, f.year), lastYear) / 10) * 10;
  $("genreList").innerHTML = allGenres.map(optHtml("g")).join("");
  $("countryList").innerHTML = allCountries.map(optHtml("c")).join("") + `<p class="menu-none" hidden>Такой страны в списке нет</p>`;
}

function searchCountries() {
  const text = $("countrySearch").value.trim().toLowerCase();
  let any = false;
  document.querySelectorAll("#countryList .opt").forEach((o) => {
    o.hidden = !o.dataset.value.toLowerCase().includes(text);
    any ||= !o.hidden;
  });
  document.querySelector("#countryList .menu-none").hidden = any;
}

/* The year menu: one year, a period picked with two clicks, or a decade. */
const lastYear = new Date().getFullYear();
let firstYear = lastYear;
let yearMode = !S.y1 || S.y1 === S.y2 ? "one" : S.y1 % 10 === 0 && S.y2 === S.y1 + 9 ? "decade" : "range";
let periodStart = null;

function renderYears() {
  document.querySelectorAll("[data-year-mode] button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === yearMode));
  $("yearHint").hidden = yearMode !== "range";
  $("yearHint").textContent = periodStart ? `С ${periodStart} по … Теперь выбери второй год` : "Выбери первый и последний год";
  const decade = yearMode === "decade";
  const from = periodStart ?? S.y1, to = periodStart ?? S.y2;
  const all = [];
  for (let y = decade ? Math.floor(lastYear / 10) * 10 : lastYear; y >= firstYear; y -= decade ? 10 : 1) all.push(y);
  const list = $("yearList");
  // The menu stays open after a choice, so the buttons are kept: new ones would lose the focus and blink under the mouse.
  if (list.children.length !== all.length) list.innerHTML = all.map((y) => `<button data-year="${y}">${y}${decade ? "-е" : ""}</button>`).join("");
  all.forEach((y, i) => {
    const b = list.children[i];
    b.setAttribute("aria-pressed", decade ? S.y1 === y && S.y2 === y + 9 : y === from || y === to);
    b.classList.toggle("mid", Boolean(!decade && from && y > from && y < to));
  });
}

// A second click on what is chosen takes it back: the year, the decade, either end of a period, or the first year of an unfinished period.
function pickYear(y) {
  const last = yearMode === "decade" ? y + 9 : y;
  if (periodStart === y) { periodStart = null; return renderYears(); }
  if (yearMode === "range" && !periodStart && y !== S.y1 && y !== S.y2) { periodStart = y; return renderYears(); }
  if (periodStart) [S.y1, S.y2] = [Math.min(periodStart, y), Math.max(periodStart, y)];
  else if (yearMode === "range" || (S.y1 === y && S.y2 === last)) S.y1 = S.y2 = null;
  else [S.y1, S.y2] = [y, last];
  periodStart = null;
  renderYears();
  changed();
}

/* Menus sit in the top layer, so they are placed by hand next to their button. */
const MENUS = [["gMenu", "gBtn"], ["cMenu", "cBtn"], ["yMenu", "yBtn"]];
function place(menu, btn) {
  const r = btn.getBoundingClientRect(), gap = 6, edge = 12;
  const below = innerHeight - r.bottom - gap - edge, above = r.top - gap - edge;
  const up = below < 360 && above > below;
  const width = Math.min(Math.max(r.width, 300), innerWidth - edge * 2);
  Object.assign(menu.style, {
    width: `${width}px`, left: `${Math.min(r.left, innerWidth - width - edge)}px`,
    top: up ? "auto" : `${r.bottom + gap}px`, bottom: up ? `${innerHeight - r.top + gap}px` : "auto",
    maxHeight: `${Math.min(up ? above : below, 560)}px`,
  });
}
for (const [m, b] of MENUS) {
  $(m).addEventListener("beforetoggle", (e) => {
    const on = e.newState === "open";
    $(b).classList.toggle("open", on);
    if (!on) return;
    if (m === "yMenu") { periodStart = null; renderYears(); }
    if (m === "cMenu") { $("countrySearch").value = ""; searchCountries(); }
    place($(m), $(b));
  });
  $(m).addEventListener("toggle", (e) => {
    if (m === "yMenu" && e.newState === "open") $("yearList").querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "center" });
  });
}
addEventListener("resize", () => MENUS.forEach(([m, b]) => { if ($(m).matches(":popover-open")) place($(m), $(b)); }));
document.querySelector(".filters-body").addEventListener("scroll", () => MENUS.forEach(([m]) => $(m).hidePopover()));

const votesEnds = () => [`от ${num(VOTES[S.v1])}`, `до ${VOTES[S.v2] === Infinity ? "∞" : num(VOTES[S.v2])}`];
const ratingEnds = () => [`от ${rate(S.r1)}`, `до ${rate(S.r2)}`];
const endsHtml = (ends) => ends.map((t) => `<span>${t}</span>`).join("");
const yearLabel = () => S.y1 === S.y2 ? String(S.y1)
  : S.y1 % 10 === 0 && S.y2 === S.y1 + 9 ? `${S.y1}-е` : `${S.y1}–${S.y2}`;

function sync() {
  document.querySelectorAll("[data-seg]").forEach((seg) =>
    seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", S[seg.dataset.seg] === b.dataset.v)));
  $("hideSeen").checked = S.hideSeen;
  $("onlySeen").checked = S.onlySeen;
  $("onlyWant").checked = S.onlyWant;
  $("gModeRow").hidden = S.gIn.length < 2;

  document.querySelectorAll(".opt").forEach((opt) => {
    const k = opt.dataset.kind, v = opt.dataset.value;
    const on = S[`${k}In`].includes(v), off = S[`${k}Ex`].includes(v);
    opt.classList.toggle("in", on);
    opt.classList.toggle("out", off);
    opt.children[0].setAttribute("aria-pressed", on);
    opt.children[1].setAttribute("aria-pressed", off);
  });
  for (const [k, none] of [["g", "Любые"], ["c", "Любые"]]) {
    const yes = S[`${k}In`].map((v) => nameOf(k, v)), no = S[`${k}Ex`].map((v) => nameOf(k, v));
    const parts = [yes.length && esc(yes.join(", ")), no.length && `<span class="no">без: ${esc(no.join(", "))}</span>`].filter(Boolean);
    $(`${k}Btn`).innerHTML = parts.join(", ") || none;
    $(`${k}Btn`).classList.toggle("filled", parts.length > 0);
    document.querySelector(`[data-clear="${k}"]`).disabled = !parts.length;
  }
  $("yBtn").textContent = S.y1 ? yearLabel() : "Любой";
  $("yBtn").classList.toggle("filled", Boolean(S.y1));
  document.querySelector('[data-clear="y"]').disabled = !S.y1;

  for (const k of ["v1", "v2", "r1", "r2"]) $(k).value = S[k];
  // When both thumbs meet at the right edge, the lower one must stay reachable.
  $("v1").style.zIndex = S.v1 > 5 ? 2 : 1;
  $("r1").style.zIndex = S.r1 > 5.5 ? 2 : 1;
  const place = (id, a, b) => {
    // The thumb is 18px wide, so its centre travels from 9px to 100% - 9px.
    const pos = (t) => `calc(${t * 100}% + ${9 - 18 * t}px)`;
    $(id).style.setProperty("--a", pos(a));
    $(id).style.setProperty("--b", pos(b));
  };
  place("votesDual", S.v1 / 10, S.v2 / 10);
  place("ratingDual", (S.r1 - 1) / 9, (S.r2 - 1) / 9);
  $("votesOut").innerHTML = endsHtml(votesEnds());
  $("ratingOut").innerHTML = endsHtml(ratingEnds());

  // Tokens above the list: everything that currently narrows it.
  const tokens = [];
  const add = (cls, label, undo) => tokens.push({ cls, label, undo });
  for (const g of S.gIn) add("in", GENRES[g] ?? g, () => drop("gIn", g));
  for (const c of S.cIn) add("in", c, () => drop("cIn", c));
  for (const g of S.gEx) add("out", `Без: ${GENRES[g] ?? g}`, () => drop("gEx", g));
  for (const c of S.cEx) add("out", `Без: ${c}`, () => drop("cEx", c));
  if (S.y1) add("", yearLabel(), () => { S.y1 = S.y2 = null; });
  if (S.v1 !== 0 || S.v2 !== VOTES.length - 1) add("", `Оценок ${votesEnds().join(" ")}`, () => { S.v1 = 0; S.v2 = VOTES.length - 1; });
  if (S.r1 !== 1 || S.r2 !== 10) add("", `Рейтинг ${ratingEnds().join(" ")}`, () => { S.r1 = 1; S.r2 = 10; });
  if (S.hideSeen) add("", "Без просмотренного", () => { S.hideSeen = false; });
  if (S.onlySeen) add("", "Только просмотренное", () => { S.onlySeen = false; });
  if (S.onlyWant) add("", "Хочу посмотреть", () => { S.onlyWant = false; });
  $("active").innerHTML = tokens.map((t, i) =>
    `<button class="token ${t.cls}" data-token="${i}" title="Убрать">${esc(t.label)}</button>`).join("")
    + (tokens.length > 1 ? `<button class="reset" data-reset>Сбросить всё</button>` : "");
  $("active").hidden = !tokens.length;
  sync.tokens = tokens;
  $("filterCount").textContent = tokens.length || "";
}

function drop(key, value) { S[key] = S[key].filter((v) => v !== value); }

function changed({ toTop = true } = {}) {
  write("filters.v2", S);
  sync();
  render();
  if (openId && (floating.matches || !shown.some((f) => f.id === openId))) open(openId);
  if (toTop && scrollY > 0) scrollTo(0, 0);
}

function reset() {
  S = { ...structuredClone(DEFAULTS), sort: S.sort, type: S.type };
  changed();
}

// Every film with the chosen mark: the other filters are taken off, the kind of marks and the order stay.
function showAllMarked() {
  S = { ...structuredClone(DEFAULTS), v1: 0, sort: S.sort, onlySeen: S.onlySeen, onlyWant: S.onlyWant };
  changed();
}

/* ---------- events ---------- */

document.addEventListener("click", (e) => {
  const t = e.target.closest("button");
  if (!t) return;

  const seg = t.closest("[data-seg]");
  if (seg) { S[seg.dataset.seg] = t.dataset.v; return changed(); }

  const opt = t.closest(".opt");
  if (opt) {
    const k = opt.dataset.kind, v = opt.dataset.value;
    const key = k + (t.classList.contains("opt-ex") ? "Ex" : "In");
    const had = S[key].includes(v);
    drop(`${k}In`, v);
    drop(`${k}Ex`, v);
    if (!had) S[key].push(v);
    return changed();
  }

  if (t.closest("[data-year-mode]")) { yearMode = t.dataset.v; periodStart = null; $("yearList").scrollTop = 0; return renderYears(); }
  if (t.dataset.year) return pickYear(Number(t.dataset.year));
  if (t.dataset.clear) {
    const k = t.dataset.clear;
    if (k === "y") { S.y1 = S.y2 = periodStart = null; renderYears(); } else { S[`${k}In`] = []; S[`${k}Ex`] = []; }
    return changed();
  }
  if (t.dataset.token) { sync.tokens[t.dataset.token].undo(); return changed(); }
  if ("reset" in t.dataset) return reset();
  if ("allMarked" in t.dataset) return showAllMarked();
  if ("close" in t.dataset) return close();
  if ("retry" in t.dataset) return start();
  if ("newKey" in t.dataset) return gate("Form");
  if ("forget" in t.dataset) return forgetKey();
  if (t.id === "saveMarks") return saveMarksFile();
  if (t.id === "loadMarks") return $("marksFile").click();

  if (t.dataset.mark) {
    const id = t.closest("[data-id]").dataset.id, before = marks[id];
    const value = before === t.dataset.mark ? null : t.dataset.mark;
    setMarks({ [id]: value });
    const name = `«${filmById(id).ru}»`;
    toast(value === "seen" ? `${name}: просмотрено` : value ? `${name}: в списке «Хочу посмотреть»` : `${name}: отметка снята`,
      () => setMarks({ [id]: before }));
    return;
  }
  if (t.dataset.copy) return copyTitle(t);
  if ("open" in t.dataset) return open(t.closest(".card").dataset.id);
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || document.querySelector(":popover-open")) return; // Escape closes an open menu first
  if ($("filters").classList.contains("show")) showFilters(false); else close();
});

// "Only watched" contradicts the other two, so turning one on turns the opposite off.
for (const id of ["hideSeen", "onlySeen", "onlyWant"]) $(id).onchange = (e) => {
  S[id] = e.target.checked;
  if (S[id]) for (const other of id === "onlySeen" ? ["hideSeen", "onlyWant"] : ["onlySeen"]) S[other] = false;
  changed();
};
let frame;
for (const id of ["v1", "v2", "r1", "r2"]) $(id).oninput = (e) => {
  // The two thumbs never cross.
  const v = Number(e.target.value), gap = id[0] === "v" ? 1 : 0;
  S[id] = id.endsWith("1") ? Math.min(v, S[id[0] + 2] - gap) : Math.max(v, S[id[0] + 1] + gap);
  // A drag sends more events than the screen can show: redraw once per frame.
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => changed());
};
$("countrySearch").oninput = searchCountries;
$("marksFile").onchange = (e) => {
  const [file] = e.target.files;
  if (file) loadMarksFile(file);
  e.target.value = ""; // the same file can be chosen again
};

// The filters of a phone are a step in the history of the tab, so the Back button closes them and does not leave the site.
function showFilters(on) {
  if (on) history.pushState({ filters: true }, "");
  else if (history.state?.filters) history.back();
  drawFilters(on);
}
addEventListener("popstate", () => { if ($("filters").classList.contains("show")) drawFilters(false); });
if (history.state?.filters) history.replaceState(null, ""); // reloaded with the filters open

function drawFilters(on) {
  if (!on) MENUS.forEach(([m]) => $(m).hidePopover());
  $("filters").classList.toggle("show", on);
  document.documentElement.style.overflow = on ? "hidden" : "";
  (on ? $("closeFilters") : $("openFilters")).focus({ preventScroll: true });
}
$("openFilters").onclick = () => showFilters(true);
$("closeFilters").onclick = $("applyFilters").onclick = () => showFilters(false);

new IntersectionObserver((entries) => { if (entries[0].isIntersecting) fill(); }, { rootMargin: `${AHEAD}px` })
  .observe($("sentinel"));
// The observer speaks only when the end of the list comes near, not while it stays near. A fast drag to the very bottom
// keeps it near all the time, and the list stopped growing. So every scroll checks it too.
addEventListener("scroll", () => { if (!$("layout").hidden) fill(); }, { passive: true });

// "Наверх" appears after a screen and a half. On a phone it would lie over the buttons of the cards, so there only while scrolling back.
let lastY = 0;
addEventListener("scroll", () => {
  const up = scrollY < lastY, far = scrollY > innerHeight * 1.5;
  if (!phone.matches || !far || Math.abs(scrollY - lastY) > 4) $("toTop").classList.toggle("show", far && (up || !phone.matches));
  lastY = scrollY;
}, { passive: true });
$("toTop").onclick = () => {
  if (scrollY > innerHeight * 2) scrollTo(0, innerHeight * 2); // the long way at once, only the end of it is smooth
  scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
};

/* ---------- start ---------- */

// One of the three screens shown instead of the site: Load, Form or Fail. Without a name the site itself is shown.
function gate(name) {
  $("gate").hidden = !name;
  $("layout").hidden = Boolean(name);
  for (const part of ["Load", "Form", "Fail"]) $(`gate${part}`).hidden = part !== name;
  if (name === "Form") { $("gateError").hidden = true; $("gateKey").value = ""; }
}

function show(data) {
  useBase(data);
  buildFilters();
  gate(null);
  sync();
  render();
  restorePlace();
  drawMarksCount();
}

function progress(size, total) {
  const mb = (n) => (n / 1e6).toFixed(1).replace(".", ",");
  $("gateStatus").textContent = `Загружаю базу: ${mb(size)} из ${mb(total)} МБ`;
  $("gateLine").style.transform = `scaleX(${size / total})`;
}

async function start() {
  if (!Base.access) return gate("Form");
  $("gateStatus").textContent = "Открываю базу";
  $("gateLine").style.transform = "scaleX(0)";
  gate("Load");
  let saved = await Base.saved();
  // A damaged copy must not stop the site: a new one is downloaded instead.
  try { if (saved) show(saved); } catch (error) { console.error(error); saved = null; Base.dropCopy(); gate("Load"); }
  try {
    // A newer base replaces the saved one only while nothing is being read or chosen.
    const idle = () => !saved || (!openId && scrollY === 0 && !document.querySelector(":popover-open, .filters.show"));
    const data = await Base.fresh(saved ? null : progress, idle);
    if (data && Base.access) show(data);
  } catch (error) {
    if (!error.reason) console.error(error);
    const reason = REASONS[error.reason] ?? REASONS.github;
    if (!saved) {
      $("gateReason").textContent = reason;
      gate("Fail");
    } else if (error.reason === "key" || error.reason === "repo") {
      toast(`${reason} Показываю базу, сохранённую раньше.`, () => { close(); gate("Form"); scrollTo(0, 0); }, { label: "Ввести новый ключ", time: 20000 });
    }
  }
}

$("gateForm").onsubmit = async (e) => {
  e.preventDefault();
  const token = $("gateKey").value.trim(), button = $("gateForm").querySelector("button");
  const fail = (text) => { $("gateError").textContent = text; $("gateError").hidden = false; };
  if (!/^\w{20,}$/.test(token)) return fail("Это не похоже на ключ. Он начинается с github_pat_ и состоит из латинских букв и цифр.");
  button.disabled = true;
  try {
    await Base.signIn(token);
    start();
  } catch (error) {
    fail(error.reason === "key" ? "GitHub не принял ключ. Скопируй его ещё раз целиком." : REASONS[error.reason] ?? REASONS.github);
  }
  button.disabled = false;
};

async function forgetKey() {
  const access = Base.access;
  close();
  if ($("filters").classList.contains("show")) showFilters(false); // gives the page its scrolling back
  await Base.forget();
  gate("Form");
  toast("Ключ и база удалены с этого устройства", () => { Base.restore(access); start(); });
}

start();

/* The description font is not on the page until a film is opened. Load it beforehand, or the first text blinks. */
addEventListener("load", () => document.fonts.load('19px "Source Serif 4"', "Аa").catch(() => {}));
