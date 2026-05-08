// =============================================================
// Зачёт по уставам — учебное приложение
// Vanilla JS SPA. Один файл, чтобы быстро разобраться и менять.
// =============================================================

const QUESTIONS = window.QUESTIONS_DATA || [];
const STORAGE_KEY = "mil-study-state-v1";
const EXAM_DATE_DEFAULT = "2026-05-13";
const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;
const MASTER_THRESHOLD_DAYS = 21;

const todayISO = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10);
};

// ---------- state ----------

function migrateProfilesIfAny() {
  // Если в прошлом запуске была включена многопрофильная схема — переносим
  // прогресс активного профиля в обычный ключ, остальные удаляем.
  const PROFILES_KEY = "mil-study-profiles-v1";
  const PROFILE_PREFIX = "mil-study-state-v1::";
  const raw = localStorage.getItem(PROFILES_KEY);
  if (!raw) return;
  try {
    const ps = JSON.parse(raw);
    if (ps && ps.activeId) {
      const activeRaw = localStorage.getItem(PROFILE_PREFIX + ps.activeId);
      if (activeRaw && !localStorage.getItem(STORAGE_KEY)) {
        localStorage.setItem(STORAGE_KEY, activeRaw);
      }
      for (const p of ps.profiles || []) {
        localStorage.removeItem(PROFILE_PREFIX + p.id);
      }
    }
  } catch {}
  localStorage.removeItem(PROFILES_KEY);
}

migrateProfilesIfAny();

function newCardState(id) {
  return {
    id,
    ease: 2.5,
    ivl: 0, // days
    due: Date.now(), // timestamp
    reps: 0,
    lapses: 0,
    status: "new", // new | learning | review | mastered
    lastSeen: 0,
    history: [], // [{t, grade}]
  };
}

function loadState() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
  } catch {
    raw = null;
  }
  const state = raw || {
    examDate: EXAM_DATE_DEFAULT,
    newPerDay: 12,
    cards: {},
    settings: { shuffleStudy: true },
  };
  // одноразовая миграция: подтянуть дату зачёта 13 мая 2026 у тех, кто уже стартовал на дефолте
  if (!state._examDateLocked) {
    state.examDate = EXAM_DATE_DEFAULT;
    state._examDateLocked = true;
  }
  // карточки на каждый вопрос
  for (const q of QUESTIONS) {
    if (!state.cards[q.id]) state.cards[q.id] = newCardState(q.id);
  }
  return state;
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

let state = loadState();
saveState();

// ---------- SRS (упрощённый SM-2) ----------

function gradeIntervals(card) {
  // Возвращает превью «сколько до следующего повтора» в мс
  if (card.status === "new" || card.status === "learning") {
    return {
      again: 1 * MIN,
      hard: 10 * MIN,
      good: 1 * DAY,
      easy: 4 * DAY,
    };
  }
  // review/mastered
  const ease = card.ease;
  const ivl = Math.max(1, card.ivl);
  return {
    again: 10 * MIN,
    hard: Math.round(ivl * 1.2) * DAY,
    good: Math.round(ivl * ease) * DAY,
    easy: Math.round(ivl * ease * 1.3) * DAY,
  };
}

function applyGrade(card, grade) {
  card.history.push({ t: Date.now(), grade });
  card.reps++;
  card.lastSeen = Date.now();

  const wasLearningish = card.status === "new" || card.status === "learning";

  if (grade === "again") {
    card.lapses += wasLearningish ? 0 : 1;
    card.ivl = 0;
    card.ease = Math.max(1.3, card.ease - 0.2);
    card.status = "learning";
    card.due = Date.now() + 1 * MIN;
    return;
  }
  if (grade === "hard") {
    if (wasLearningish) {
      card.ivl = 0;
      card.status = "learning";
      card.due = Date.now() + 10 * MIN;
    } else {
      card.ease = Math.max(1.3, card.ease - 0.15);
      card.ivl = Math.max(1, Math.round(card.ivl * 1.2));
      card.due = Date.now() + card.ivl * DAY;
      card.status = card.ivl >= MASTER_THRESHOLD_DAYS ? "mastered" : "review";
    }
    return;
  }
  if (grade === "good") {
    if (wasLearningish) {
      card.ivl = 1;
      card.status = "review";
      card.due = Date.now() + 1 * DAY;
    } else {
      card.ivl = Math.max(1, Math.round(card.ivl * card.ease));
      card.due = Date.now() + card.ivl * DAY;
      card.status = card.ivl >= MASTER_THRESHOLD_DAYS ? "mastered" : "review";
    }
    return;
  }
  if (grade === "easy") {
    if (wasLearningish) {
      card.ivl = 4;
      card.status = "review";
      card.due = Date.now() + 4 * DAY;
    } else {
      card.ease = card.ease + 0.15;
      card.ivl = Math.max(1, Math.round(card.ivl * card.ease * 1.3));
      card.due = Date.now() + card.ivl * DAY;
      card.status = card.ivl >= MASTER_THRESHOLD_DAYS ? "mastered" : "review";
    }
    return;
  }
}

// ---------- helpers ----------

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );

function highlight(text, query) {
  if (!query) return esc(text);
  const re = new RegExp(
    "(" + query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")",
    "gi",
  );
  return esc(text).replace(
    re,
    '<mark class="bg-amber-300/30 text-amber-100 rounded-sm px-0.5">$1</mark>',
  );
}

function fmtInterval(ms) {
  if (ms < 60 * MIN) return `${Math.max(1, Math.round(ms / MIN))} мин`;
  if (ms < DAY) return `${Math.round(ms / (60 * MIN))} ч`;
  const d = Math.round(ms / DAY);
  return `${d} ${plural(d, "день", "дня", "дней")}`;
}

function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

function daysUntil(iso) {
  const target = new Date(iso + "T00:00:00");
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((target - now) / DAY));
}

function pillFor(card) {
  if (card.status === "new")
    return `<span class="pill pill-new">новое</span>`;
  if (card.status === "learning")
    return `<span class="pill pill-learn">учится</span>`;
  if (card.status === "review")
    return `<span class="pill pill-review">повтор</span>`;
  if (card.status === "mastered")
    return `<span class="pill pill-mastered">выучено</span>`;
  return "";
}

function sectionPill(section) {
  const label = section === "practical" ? "практика" : "теория";
  return `<span class="pill pill-section">${label}</span>`;
}

function renderBlocks(blocks, query = "") {
  const out = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (b.type === "li") {
      const start = i;
      while (i < blocks.length && blocks[i].type === "li") i++;
      out.push(renderList(blocks.slice(start, i), query));
    } else if (b.type === "h") {
      out.push(`<h4>${highlight(b.text, query)}</h4>`);
      i++;
    } else {
      out.push(`<p>${highlight(b.text, query)}</p>`);
      i++;
    }
  }
  return out.join("");
}

function renderList(items, query = "") {
  let html = "<ul>";
  let level = 0;
  for (const it of items) {
    while (level < (it.level || 0)) {
      html += "<ul>";
      level++;
    }
    while (level > (it.level || 0)) {
      html += "</ul>";
      level--;
    }
    html += `<li>${highlight(it.text, query)}</li>`;
  }
  while (level > 0) {
    html += "</ul>";
    level--;
  }
  html += "</ul>";
  return html;
}

// ---------- queue building ----------

function dueCards(now = Date.now()) {
  return Object.values(state.cards).filter(
    (c) => c.status !== "new" && c.due <= now,
  );
}

function newCardsToday() {
  const today = todayISO();
  const seenToday = Object.values(state.cards).filter(
    (c) => c.status !== "new" && c.history.some((h) => sameDay(h.t, today)),
  ).length;
  const remaining = Math.max(0, state.newPerDay - seenToday);
  const newOnes = Object.values(state.cards)
    .filter((c) => c.status === "new")
    .sort((a, b) => a.id - b.id)
    .slice(0, remaining);
  return newOnes;
}

function sameDay(ts, iso) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10) === iso;
}

function buildStudyQueue() {
  const due = dueCards();
  const news = newCardsToday();
  const queue = [...due, ...news];
  if (state.settings.shuffleStudy) shuffle(queue);
  return queue;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function questionById(id) {
  return QUESTIONS.find((q) => q.id === id);
}

// ---------- counts/stats ----------

function counts() {
  const all = Object.values(state.cards);
  const c = { new: 0, learning: 0, review: 0, mastered: 0 };
  for (const x of all) c[x.status]++;
  return { ...c, total: all.length };
}

function dailyTarget() {
  const total = QUESTIONS.length;
  const newRemaining = Object.values(state.cards).filter(
    (c) => c.status === "new",
  ).length;
  const days = Math.max(1, daysUntil(state.examDate) - 1);
  return Math.max(1, Math.ceil(newRemaining / days));
}

// ---------- nav / router ----------

const ROUTES = ["home", "study", "browse", "checklist", "settings"];
const NAV_ITEMS = [
  { id: "home", label: "Главная", icon: "🏠" },
  { id: "study", label: "Карточки", icon: "🎯" },
  { id: "checklist", label: "Чек-лист", icon: "📋" },
  { id: "browse", label: "Список", icon: "📖" },
  { id: "settings", label: "Настройки", icon: "⚙︎" },
];

function currentRoute() {
  const h = location.hash.replace(/^#\/?/, "").split("/")[0] || "home";
  return ROUTES.includes(h) ? h : "home";
}

function go(path) {
  if (location.hash.replace(/^#\/?/, "") !== path.replace(/^\//, "")) {
    location.hash = "#/" + path.replace(/^\//, "");
  } else {
    render();
  }
}

function renderNav() {
  const route = currentRoute();
  const d = daysUntil(state.examDate);
  const daysBadge = `
    <span class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
      <span class="sm:hidden">${d} ${plural(d, "д", "д", "д")}.</span>
      <span class="hidden sm:inline">до зачёта: ${d} ${plural(d, "день", "дня", "дней")}</span>
    </span>`;
  $("#nav").innerHTML =
    NAV_ITEMS.map(
      (n) => `
    <button data-go="${n.id}"
      class="tnav-btn hidden sm:inline-flex items-center gap-1.5 rounded-full border border-transparent px-3 py-1.5 text-slate-300 hover:text-white hover:bg-slate-800/60"
      ${route === n.id ? 'aria-current="page"' : ""}>
      <span class="opacity-80">${n.icon}</span>${n.label}
    </button>`,
    ).join("") + daysBadge;
  $("#mobile-nav").innerHTML = NAV_ITEMS.map(
    (n) => `
    <button data-go="${n.id}" class="mnav-btn" ${route === n.id ? 'aria-current="page"' : ""}>
      <span class="ic">${n.icon}</span>${n.label}
    </button>`,
  ).join("");
}

// ---------- views ----------

function render() {
  renderNav();
  const route = currentRoute();
  const v = $("#view");
  if (route === "home") v.innerHTML = viewHome();
  else if (route === "study") v.innerHTML = viewStudy();
  else if (route === "browse") v.innerHTML = viewBrowse();
  else if (route === "checklist") v.innerHTML = viewChecklist();
  else if (route === "settings") v.innerHTML = viewSettings();
  attachInteractions();
}

// --- HOME ---

function viewHome() {
  const c = counts();
  const due = dueCards().length;
  const newToday = newCardsToday().length;
  const totalToday = due + newToday;
  const days = daysUntil(state.examDate);
  const target = dailyTarget();
  const progress = ((c.review + c.mastered) / c.total) * 100;
  const ring = ringSvg(progress);

  const weak = Object.values(state.cards)
    .filter((c) => c.lapses > 0)
    .sort((a, b) => b.lapses - a.lapses)
    .slice(0, 5);

  return `
    <section class="grid gap-4 sm:grid-cols-3">
      <div class="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 sm:col-span-2">
        <div class="flex items-start gap-5">
          ${ring}
          <div class="flex-1">
            <div class="text-xs uppercase tracking-wider text-slate-400">Прогресс</div>
            <div class="mt-1 text-3xl font-semibold tabular-nums">${Math.round(progress)}<span class="text-base text-slate-400">%</span></div>
            <div class="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
              <div><span class="text-slate-400">Новых:</span> <b>${c.new}</b></div>
              <div><span class="text-slate-400">Учится:</span> <b>${c.learning}</b></div>
              <div><span class="text-slate-400">На повторении:</span> <b>${c.review}</b></div>
              <div><span class="text-slate-400">Выучено:</span> <b class="text-emerald-300">${c.mastered}</b></div>
            </div>
          </div>
        </div>
      </div>

      <div class="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5">
        <div class="text-xs uppercase tracking-wider text-emerald-200/80">До зачёта</div>
        <div class="mt-1 text-4xl font-semibold tabular-nums">${days}</div>
        <div class="text-sm text-emerald-100/80">${plural(days, "день", "дня", "дней")} (${state.examDate})</div>
        <button data-go="settings" class="mt-3 text-xs underline text-emerald-200/90 hover:text-emerald-100">изменить дату</button>
      </div>
    </section>

    <section class="mt-5 grid gap-4 sm:grid-cols-2">
      <div class="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
        <div class="flex items-baseline justify-between">
          <h2 class="text-lg font-semibold">Сегодня</h2>
          <span class="text-xs text-slate-400">цель: ${target} ${plural(target, "новый", "новых", "новых")} в день</span>
        </div>
        <div class="mt-3 flex items-baseline gap-4">
          <div>
            <div class="text-3xl font-semibold tabular-nums">${totalToday}</div>
            <div class="text-xs text-slate-400">в очереди</div>
          </div>
          <div class="text-sm text-slate-400">
            <div>повторений: <b class="text-slate-200">${due}</b></div>
            <div>новых: <b class="text-slate-200">${newToday}</b></div>
          </div>
        </div>
        <button data-go="study"
          class="mt-4 w-full rounded-xl bg-emerald-500 px-4 py-4 text-base font-medium text-emerald-950 hover:bg-emerald-400 active:bg-emerald-600 active:scale-[0.99] transition disabled:opacity-50"
          ${totalToday === 0 ? "disabled" : ""}>
          ${totalToday === 0 ? "На сегодня всё 🎉" : "Начать тренировку"}
        </button>
      </div>

      <div class="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
        <h2 class="text-lg font-semibold">Слабые места</h2>
        <p class="mt-1 text-xs text-slate-400">Карточки, в которых были ошибки.</p>
        <ul class="mt-3 space-y-2 text-sm">
          ${
            weak.length === 0
              ? '<li class="text-slate-500 italic">пока нет ошибок — продолжайте</li>'
              : weak
                  .map(
                    (c) => `
            <li class="flex items-center gap-2">
              <span class="pill pill-learn">×${c.lapses}</span>
              <a href="#/browse/${c.id}" class="truncate text-slate-200 hover:text-white">${esc(questionById(c.id)?.question || "?")}</a>
            </li>`,
                  )
                  .join("")
          }
        </ul>
      </div>
    </section>

    <section class="mt-5 rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
      <h2 class="text-lg font-semibold">Как заучить эффективно</h2>
      <ol class="mt-3 list-decimal pl-5 text-sm text-slate-300 space-y-1.5">
        <li><b>Карточки</b> — главный режим. Алгоритм сам решит когда показать снова.</li>
        <li><b>Чек-лист</b> для длинных списков (помещения роты, поощрения, взыскания) — вспомнили вслух, потом раскрыли пункты, отметили честно.</li>
        <li><b>Список</b> — для первого ознакомления. Не пытайтесь сразу запомнить.</li>
        <li>Каждый день делайте всю очередь до конца. 15–25 минут хватает.</li>
        <li>За день до зачёта пройдите всё в режиме «Список», вслух.</li>
      </ol>
    </section>
  `;
}

function ringSvg(pct) {
  const r = 40;
  const c = 2 * Math.PI * r;
  const off = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
  return `
    <svg width="96" height="96" viewBox="0 0 96 96" class="-rotate-90 shrink-0">
      <circle cx="48" cy="48" r="${r}" stroke-width="8" fill="none" class="ring-track" />
      <circle cx="48" cy="48" r="${r}" stroke-width="8" fill="none" class="ring-bar"
        stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}" />
    </svg>`;
}

// --- STUDY ---

let studySession = null; // { queue: [id], idx, revealed, currentCardSnapshot }

function ensureStudySession() {
  if (!studySession || studySession.idx >= studySession.queue.length) {
    const q = buildStudyQueue();
    studySession = { queue: q.map((c) => c.id), idx: 0, revealed: false };
  }
}

function viewStudy() {
  ensureStudySession();
  if (studySession.queue.length === 0) {
    return `
      <div class="mx-auto max-w-xl rounded-2xl border border-slate-800 bg-slate-900/40 p-8 text-center">
        <div class="text-5xl">🎉</div>
        <h2 class="mt-3 text-xl font-semibold">На сегодня всё</h2>
        <p class="mt-2 text-slate-400 text-sm">Возвращайтесь завтра. Можете перечитать материал в режиме «Список».</p>
        <button data-go="browse" class="mt-5 rounded-xl bg-slate-800 px-4 py-2 hover:bg-slate-700">Открыть список</button>
      </div>`;
  }

  const id = studySession.queue[studySession.idx];
  const card = state.cards[id];
  const q = questionById(id);
  const ivls = gradeIntervals(card);
  const total = studySession.queue.length;
  const i = studySession.idx;
  const done = Math.round((i / total) * 100);

  const front = `
    <div class="mb-4 flex items-center justify-between text-xs text-slate-400">
      <div class="flex items-center gap-2">${sectionPill(q.section)} ${pillFor(card)}</div>
      <div>${i + 1} / ${total}</div>
    </div>
    <div class="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
      <div class="h-full bg-emerald-500 transition-all" style="width:${done}%"></div>
    </div>
    <h2 class="mt-6 text-2xl font-semibold leading-tight">${esc(q.question)}</h2>
  `;

  if (!studySession.revealed) {
    return `
      <div class="mx-auto max-w-3xl rounded-2xl border border-slate-800 bg-slate-900/40 p-6 sm:p-8">
        ${front}
        <p class="mt-4 text-sm text-slate-400">Постарайтесь вспомнить ответ вслух или мысленно. Затем раскройте.</p>
        <button id="reveal-btn"
          class="mt-6 w-full rounded-xl bg-emerald-500 px-4 py-4 text-base font-medium text-emerald-950 hover:bg-emerald-400 active:bg-emerald-600 active:scale-[0.99] transition">
          Показать ответ <span class="opacity-70 text-xs hidden sm:inline">(пробел)</span>
        </button>
      </div>
      ${studyHotkeyHint()}
    `;
  }

  return `
    <div class="mx-auto max-w-3xl rounded-2xl border border-slate-800 bg-slate-900/40 p-6 sm:p-8">
      ${front}
      <div class="answer reveal-enter mt-5 text-slate-200">${renderBlocks(q.blocks)}</div>

      <div class="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
        ${gradeBtn("again", "Снова", ivls.again, "1", "bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border-rose-500/40")}
        ${gradeBtn("hard", "Трудно", ivls.hard, "2", "bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border-amber-500/40")}
        ${gradeBtn("good", "Хорошо", ivls.good, "3", "bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border-emerald-500/40")}
        ${gradeBtn("easy", "Легко", ivls.easy, "4", "bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border-sky-500/40")}
      </div>
    </div>
    ${studyHotkeyHint()}
  `;
}

function gradeBtn(grade, label, ms, key, classes) {
  return `
    <button data-grade="${grade}"
      class="rounded-xl border ${classes} px-3 py-3.5 text-left transition active:scale-[0.98]">
      <div class="text-[11px] opacity-70">${key}</div>
      <div class="font-medium text-base">${label}</div>
      <div class="text-xs opacity-80 mt-0.5">${fmtInterval(ms)}</div>
    </button>`;
}

function studyHotkeyHint() {
  return `
    <p class="mt-3 text-center text-xs text-slate-500 hidden sm:block">
      пробел — показать · 1 снова · 2 трудно · 3 хорошо · 4 легко
    </p>`;
}

function studyAdvance(grade) {
  const id = studySession.queue[studySession.idx];
  applyGrade(state.cards[id], grade);
  // если карточка снова стала learning и сразу due — пусть всплывёт ещё в этой сессии
  if (state.cards[id].status === "learning") {
    studySession.queue.push(id);
  }
  studySession.idx++;
  studySession.revealed = false;
  saveState();
  render();
}

// --- BROWSE ---

let browseFocusedId = null;
let browseQuery = "";
let browseSection = "";
let browseStatus = "";

function viewBrowse() {
  const hashRest = location.hash.replace(/^#\/?browse\/?/, "");
  if (hashRest) browseFocusedId = Number(hashRest);

  return `
    <div class="rounded-2xl border border-slate-800 bg-slate-900/40 p-4 sm:p-5">
      <div class="flex flex-wrap items-center gap-2">
        <input id="search-input" type="search" placeholder="Поиск по вопросам и ответам…" value="${esc(browseQuery)}"
          class="flex-1 min-w-[220px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none" />
        <select id="filter-section" class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
          <option value="" ${browseSection === "" ? "selected" : ""}>Все разделы</option>
          <option value="theoretical" ${browseSection === "theoretical" ? "selected" : ""}>Теория</option>
          <option value="practical" ${browseSection === "practical" ? "selected" : ""}>Практика</option>
        </select>
        <select id="filter-status" class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
          <option value="" ${browseStatus === "" ? "selected" : ""}>Любой статус</option>
          <option value="new" ${browseStatus === "new" ? "selected" : ""}>Новые</option>
          <option value="learning" ${browseStatus === "learning" ? "selected" : ""}>Учится</option>
          <option value="review" ${browseStatus === "review" ? "selected" : ""}>Повтор</option>
          <option value="mastered" ${browseStatus === "mastered" ? "selected" : ""}>Выучено</option>
        </select>
      </div>
    </div>
    <ol id="qlist" class="mt-4 space-y-2"></ol>
  `;
}

function refreshBrowseList() {
  browseQuery = ($("#search-input")?.value || "").trim();
  browseSection = $("#filter-section")?.value || "";
  browseStatus = $("#filter-status")?.value || "";
  const query = browseQuery;
  const sec = browseSection;
  const stat = browseStatus;
  const focusedId = browseFocusedId;

  const q = query.toLowerCase();
  const filtered = QUESTIONS.filter((it) => {
    if (sec && it.section !== sec) return false;
    const card = state.cards[it.id];
    if (stat && card.status !== stat) return false;
    if (!q) return true;
    if (it.question.toLowerCase().includes(q)) return true;
    return it.blocks.some((b) => b.text.toLowerCase().includes(q));
  });

  const list = $("#qlist");
  if (!list) return;
  if (filtered.length === 0) {
    list.innerHTML = `<li class="rounded-xl border border-slate-800 bg-slate-900/40 p-5 text-sm text-slate-400">Ничего не найдено.</li>`;
    return;
  }
  list.innerHTML = filtered
    .map((it) => {
      const card = state.cards[it.id];
      const isOpen = focusedId === it.id;
      return `
      <li class="rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden">
        <button data-toggle="${it.id}" class="flex w-full items-start gap-3 p-4 text-left hover:bg-slate-800/40">
          <span class="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-medium text-slate-300">${it.id}</span>
          <span class="flex-1">
            <span class="block text-slate-100">${highlight(it.question, query)}</span>
            <span class="mt-1 flex items-center gap-2">${sectionPill(it.section)} ${pillFor(card)} ${it.isList ? `<span class="pill pill-section">список · ${it.bulletCount}</span>` : ""}</span>
          </span>
          <span class="text-slate-500 transition ${isOpen ? "rotate-180" : ""}" aria-hidden>▾</span>
        </button>
        <div data-body="${it.id}" class="${isOpen ? "" : "hidden"} border-t border-slate-800 bg-slate-950/40 p-5">
          <div class="answer text-slate-200">${renderBlocks(it.blocks, query)}</div>
          <div class="mt-4 flex flex-wrap gap-2 text-xs">
            ${it.isList ? `<a href="#/checklist/${it.id}" class="rounded-md bg-slate-800 px-3 py-1.5 hover:bg-slate-700">Прогнать чек-листом</a>` : ""}
            <button data-reset="${it.id}" class="rounded-md bg-slate-800 px-3 py-1.5 hover:bg-slate-700">Сбросить прогресс карточки</button>
          </div>
        </div>
      </li>`;
    })
    .join("");
}

// --- CHECKLIST ---

let checklistState = null; // { id, revealedSet, answeredSet, recalledSet, allItems }

function viewChecklist() {
  const hashRest = location.hash.replace(/^#\/?checklist\/?/, "");
  const id = hashRest ? Number(hashRest) : null;

  if (!id) {
    const lists = QUESTIONS.filter((q) => q.isList);
    return `
      <div class="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
        <h2 class="text-lg font-semibold">Чек-лист — режим вспоминания списков</h2>
        <p class="mt-1 text-sm text-slate-400">Для длинных списочных ответов. Вы вспоминаете пункты, потом раскрываете их по одному и честно отмечаете «помнил» или «нет». В конце увидите процент.</p>
      </div>
      <ul class="mt-4 grid gap-2 sm:grid-cols-2">
        ${lists
          .map((q) => {
            const card = state.cards[q.id];
            return `
          <li>
            <a href="#/checklist/${q.id}" class="block rounded-xl border border-slate-800 bg-slate-900/40 p-4 hover:bg-slate-800/40">
              <div class="flex items-center justify-between text-xs text-slate-400">
                <div class="flex items-center gap-2">${sectionPill(q.section)} ${pillFor(card)}</div>
                <div>${q.bulletCount} ${plural(q.bulletCount, "пункт", "пункта", "пунктов")}</div>
              </div>
              <div class="mt-2 text-slate-100">${esc(q.question)}</div>
            </a>
          </li>`;
          })
          .join("")}
      </ul>
    `;
  }

  const q = questionById(id);
  if (!q || !q.isList) {
    return `<div class="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">У этого вопроса нет режима чек-листа. <a class="text-emerald-300 underline" href="#/checklist">Назад</a></div>`;
  }
  const items = q.blocks
    .map((b, idx) => ({ ...b, idx }))
    .filter((b) => b.type === "li");
  if (
    !checklistState ||
    checklistState.id !== id ||
    checklistState.total !== items.length
  ) {
    checklistState = {
      id,
      total: items.length,
      revealed: new Set(),
      recalled: new Set(),
    };
  }

  const revealedCount = checklistState.revealed.size;
  const recalledCount = checklistState.recalled.size;
  const finished = revealedCount === items.length;

  return `
    <div class="mx-auto max-w-3xl">
      <a href="#/checklist" class="text-xs text-slate-400 hover:text-slate-200">← к списку чек-листов</a>
      <div class="mt-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
        <div class="flex items-center justify-between text-xs text-slate-400">
          <div class="flex items-center gap-2">${sectionPill(q.section)} <span class="pill pill-section">${items.length} ${plural(items.length, "пункт", "пункта", "пунктов")}</span></div>
          <div>раскрыто ${revealedCount} / ${items.length}</div>
        </div>
        <h2 class="mt-3 text-xl font-semibold leading-snug">${esc(q.question)}</h2>
        <p class="mt-2 text-sm text-slate-400">Вспомните в уме как можно больше пунктов. Затем нажимайте «раскрыть» по одному и честно отмечайте.</p>

        ${
          finished
            ? `<div class="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm">
                Вспомнили <b class="text-emerald-200">${recalledCount}</b> из <b>${items.length}</b> (${Math.round((recalledCount / items.length) * 100)}%).
                <div class="mt-2 flex gap-2">
                  <button data-checklist-reset class="rounded-md bg-slate-800 px-3 py-1.5 hover:bg-slate-700 text-xs">Заново</button>
                  <button data-checklist-grade class="rounded-md bg-emerald-500 px-3 py-1.5 text-emerald-950 hover:bg-emerald-400 text-xs">${recalledCount / items.length >= 0.8 ? "Засчитать как «Хорошо»" : "Засчитать как «Снова»"}</button>
                </div>
              </div>`
            : ""
        }

        <ol class="mt-5 space-y-2">
          ${items
            .map((it, idx) => {
              const isOpen = checklistState.revealed.has(idx);
              const isRecalled = checklistState.recalled.has(idx);
              return `
            <li class="rounded-lg border border-slate-800 bg-slate-950/40 p-3">
              <div class="flex items-start gap-3">
                <span class="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-medium text-slate-300">${idx + 1}</span>
                <div class="flex-1">
                  ${
                    isOpen
                      ? `<div class="text-slate-100">${esc(it.text)}</div>
                         <div class="mt-2 flex gap-2 text-xs">
                           <button data-checklist-mark="${idx}:1" class="rounded-md px-2.5 py-1 ${isRecalled ? "bg-emerald-500/30 text-emerald-100 border border-emerald-500/50" : "bg-slate-800 hover:bg-slate-700"}">помнил</button>
                           <button data-checklist-mark="${idx}:0" class="rounded-md px-2.5 py-1 ${!isRecalled && checklistState.revealed.has(idx) ? "bg-rose-500/25 text-rose-100 border border-rose-500/40" : "bg-slate-800 hover:bg-slate-700"}">не помнил</button>
                         </div>`
                      : `<button data-checklist-reveal="${idx}" class="text-left text-slate-400 italic hover:text-slate-200">пункт скрыт — нажмите чтобы раскрыть</button>`
                  }
                </div>
              </div>
            </li>`;
            })
            .join("")}
        </ol>
      </div>
    </div>
  `;
}

// --- SETTINGS ---

function viewSettings() {
  return `
    <div class="mx-auto max-w-xl space-y-5">
      <div class="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
        <h2 class="text-lg font-semibold">Подготовка</h2>

        <label class="mt-4 block text-sm">
          <span class="text-slate-300">Дата зачёта</span>
          <input id="exam-date" type="date" value="${state.examDate}"
            class="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3 text-base focus:border-emerald-500 focus:outline-none" />
        </label>

        <label class="mt-4 block text-sm">
          <span class="text-slate-300">Новых карточек в день (рекомендую ${dailyTarget()})</span>
          <input id="new-per-day" type="number" min="1" max="50" value="${state.newPerDay}"
            class="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-3 text-base focus:border-emerald-500 focus:outline-none" />
        </label>

        <label class="mt-4 flex items-center gap-2 text-sm">
          <input type="checkbox" id="shuffle" ${state.settings.shuffleStudy ? "checked" : ""} class="h-4 w-4" />
          Перемешивать очередь карточек
        </label>

        <div class="mt-5 flex flex-col sm:flex-row gap-2">
          <button id="save-settings" class="rounded-lg bg-emerald-500 px-4 py-3 text-emerald-950 font-medium hover:bg-emerald-400 active:bg-emerald-600">Сохранить</button>
          <button id="reset-progress" class="rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-200 px-4 py-3 hover:bg-rose-500/30">Сбросить весь прогресс</button>
        </div>
      </div>

      <div class="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
        <h2 class="text-lg font-semibold">Прогресс на других устройствах</h2>
        <p class="mt-1 text-xs text-slate-400">Прогресс хранится локально в этом браузере. Чтобы перенести его на другое устройство — экспорт и импорт.</p>
        <div class="mt-4 flex flex-col sm:flex-row gap-2">
          <button id="export" class="rounded-lg bg-slate-800 px-4 py-3 hover:bg-slate-700">Экспорт прогресса</button>
          <label class="rounded-lg bg-slate-800 px-4 py-3 hover:bg-slate-700 cursor-pointer text-center">
            Импорт
            <input id="import" type="file" accept="application/json" class="hidden" />
          </label>
        </div>
      </div>
    </div>
  `;
}

// ---------- interactions ----------

function attachInteractions() {
  // navigation buttons
  $$("[data-go]").forEach((b) =>
    b.addEventListener("click", () => go(b.dataset.go)),
  );

  // study
  const reveal = $("#reveal-btn");
  if (reveal)
    reveal.addEventListener("click", () => {
      studySession.revealed = true;
      render();
    });
  $$("[data-grade]").forEach((b) =>
    b.addEventListener("click", () => studyAdvance(b.dataset.grade)),
  );

  // browse
  if (currentRoute() === "browse") {
    refreshBrowseList();
    $("#search-input")?.addEventListener("input", refreshBrowseList);
    $("#filter-section")?.addEventListener("change", refreshBrowseList);
    $("#filter-status")?.addEventListener("change", refreshBrowseList);
  }

  // checklist
  $$("[data-checklist-reveal]").forEach((b) =>
    b.addEventListener("click", () => {
      checklistState.revealed.add(Number(b.dataset.checklistReveal));
      render();
    }),
  );
  $$("[data-checklist-mark]").forEach((b) =>
    b.addEventListener("click", () => {
      const [idxStr, val] = b.dataset.checklistMark.split(":");
      const idx = Number(idxStr);
      if (val === "1") checklistState.recalled.add(idx);
      else checklistState.recalled.delete(idx);
      render();
    }),
  );
  $("[data-checklist-reset]")?.addEventListener("click", () => {
    if (!checklistState) return;
    checklistState.revealed.clear();
    checklistState.recalled.clear();
    render();
  });
  $("[data-checklist-grade]")?.addEventListener("click", () => {
    if (!checklistState) return;
    const ratio = checklistState.recalled.size / checklistState.total;
    const grade = ratio >= 0.8 ? "good" : "again";
    applyGrade(state.cards[checklistState.id], grade);
    saveState();
    checklistState = null;
    go("checklist");
  });

  // settings
  $("#save-settings")?.addEventListener("click", () => {
    state.examDate = $("#exam-date").value || state.examDate;
    state.newPerDay = Math.max(1, Number($("#new-per-day").value) || 1);
    state.settings.shuffleStudy = $("#shuffle").checked;
    saveState();
    go("home");
  });
  $("#reset-progress")?.addEventListener("click", () => {
    if (!confirm("Сбросить весь прогресс? Действие нельзя отменить."))
      return;
    state.cards = {};
    for (const q of QUESTIONS) state.cards[q.id] = newCardState(q.id);
    saveState();
    go("home");
  });
  $("#export")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mil-study-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
  $("#import")?.addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      const obj = JSON.parse(txt);
      if (obj && typeof obj === "object" && obj.cards) {
        state = obj;
        // ensure all questions have cards
        for (const q of QUESTIONS)
          if (!state.cards[q.id]) state.cards[q.id] = newCardState(q.id);
        saveState();
        go("home");
      } else alert("Неверный формат");
    } catch {
      alert("Не удалось прочитать файл");
    }
  });
}

// глобальный делегат для browse, ставится один раз при init
function browseDelegate(e) {
  if (currentRoute() !== "browse") return;
  const t = e.target.closest("[data-toggle]");
  if (t) {
    const id = Number(t.dataset.toggle);
    browseFocusedId = browseFocusedId === id ? null : id;
    refreshBrowseList();
    return;
  }
  const r = e.target.closest("[data-reset]");
  if (r) {
    const id = Number(r.dataset.reset);
    if (confirm("Сбросить эту карточку?")) {
      state.cards[id] = newCardState(id);
      saveState();
      refreshBrowseList();
    }
  }
}

// ---------- keyboard ----------

document.addEventListener("keydown", (e) => {
  if (currentRoute() !== "study") return;
  if (
    document.activeElement &&
    ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)
  )
    return;
  if (!studySession) return;
  if (!studySession.revealed) {
    if (e.code === "Space" || e.code === "Enter") {
      e.preventDefault();
      studySession.revealed = true;
      render();
    }
    return;
  }
  const map = { Digit1: "again", Digit2: "hard", Digit3: "good", Digit4: "easy" };
  const grade = map[e.code];
  if (grade) {
    e.preventDefault();
    studyAdvance(grade);
  }
});

// ---------- init ----------

window.addEventListener("hashchange", () => {
  // отдельные сессии режимов сбрасываем при переходе
  if (currentRoute() !== "study") studySession = null;
  if (currentRoute() !== "checklist") checklistState = null;
  if (currentRoute() !== "browse") browseFocusedId = null;
  render();
});

document.addEventListener("click", browseDelegate);

render();
