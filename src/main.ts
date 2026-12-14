import { EXPECTED_AWAY, EXPECTED_AWAY_GOALS_TOTAL, EXPECTED_EARLY_AWAY_GOALS, FIRST_HALF_LAST_MINUTE, GOAL_EVENTS, GOAL_EVENT_COLUMNS, halfForMinute, MATCH_COLUMNS, MATCHES, PLAYED_ROUNDS, SEASON_TOTAL_ROUNDS, TEAMS, type LessonId } from "./lesson";

const EXAMPLE_SQL = "SELECT away_team, home_goals\nFROM matches\nWHERE home_team = 'ЦСКА';";
const MINUTES_EXAMPLE_SQL = "SELECT COUNT(*) AS goal_count\nFROM goal_events\nWHERE scoring_team = 'ЦСКА'\n  AND venue = 'home'\n  AND minute BETWEEN 1 AND 15;";
const SUM_EXAMPLE_TEAM = "ЦСКА";
const SUM_EXAMPLE_FIRST_ROUND = 9;
const SUM_EXAMPLE_LAST_ROUND = 13;
const SUM_EXAMPLE_ROUNDS = `${SUM_EXAMPLE_FIRST_ROUND} AND ${SUM_EXAMPLE_LAST_ROUND}`;
const SUM_EXAMPLE_SQL = `SELECT SUM(home_goals) AS total\nFROM matches\nWHERE home_team = '${SUM_EXAMPLE_TEAM}'\n  AND round_no BETWEEN ${SUM_EXAMPLE_ROUNDS};`;
const HALVES_TITLE = "Когда ЦСКА забивает чаще?";
const HALVES_EXAMPLE_TEAM = "Спартак";
const HALVES_EXAMPLE_FIRST_ROUND = 1;
const HALVES_EXAMPLE_LAST_ROUND = 3;
const HALVES_EXAMPLE_RANGE = `${HALVES_EXAMPLE_FIRST_ROUND} AND ${HALVES_EXAMPLE_LAST_ROUND}`;
const HALVES_EXAMPLE_SQL = `SELECT half, COUNT(*) AS goal_count\nFROM goal_halves\nWHERE scoring_team = '${HALVES_EXAMPLE_TEAM}'\n  AND round_no BETWEEN ${HALVES_EXAMPLE_RANGE}\nGROUP BY half;`;
const HALVES_EXAMPLE_ROWS = GOAL_EVENTS.filter(([, , round, team]) =>
 team === HALVES_EXAMPLE_TEAM && round >= HALVES_EXAMPLE_FIRST_ROUND && round <= HALVES_EXAMPLE_LAST_ROUND,
).map(([, , round, team, , , minute]) => [round, team, minute, halfForMinute(minute)]);
const LESSON_ORDER = ["away", "minutes", "sum", "halves"] as const;
const STORAGE_KEY = "rpl-analyst-first-away-v1";
const QUERY_TIMEOUT_MS = 2_000;

type Step = "home" | "coach" | "example" | "task" | "note" | "saved";
type Cell = string | number | null;
type QueryResult = { ok: boolean; kind: string; message: string; columns?: string[]; rows?: Cell[][]; truncated?: boolean; correct?: boolean };
type ExecutedQuery = { source: "example" | "task"; sql: string; result: QueryResult; stale: boolean };
type NoteOption = { id: string; text: string; correct: boolean };
type SavedReview = { sql: string; note: string; result: QueryResult; verified?: boolean };
type LessonState = { step: Step; draft: string; exampleDraft: string | null; editVersion: number; hints: number; sqlResult: ExecutedQuery | null; noteTried: string | null; saved: SavedReview | null; completedOnce: boolean };
type State = { page: "home" | "lesson"; activeLesson: LessonId } & Record<LessonId, LessonState>;
const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T | null => root.querySelector<T>(selector);
const app = $("#app")!;

const newLessonState = (): LessonState => ({ step: "home", draft: "", exampleDraft: null, editVersion: 0, hints: 0, sqlResult: null, noteTried: null, saved: null, completedOnce: false });
const defaults: State = { page: "home", activeLesson: "away", away: newLessonState(), minutes: newLessonState(), sum: newLessonState(), halves: newLessonState() };
let game: State = readState();
let state: LessonState = game[game.activeLesson];
const pendingLessons = new Set<LessonId>();

function readState(): State {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return defaults;
    const parsed = JSON.parse(stored);
    const normalizeLesson = (raw: Partial<LessonState> | null | undefined): LessonState => {
      const lesson = { ...newLessonState(), ...(raw ?? {}) } as LessonState;
      if (typeof lesson.noteTried !== "string") lesson.noteTried = null;
      const rawRun=lesson.sqlResult as unknown as Record<string,unknown> | null;
      if (rawRun && typeof rawRun.sql !== "string") {
        // Старые версии не сохраняли текст, который запускался. Оставляем результат, но требуем повторный запуск.
        lesson.sqlResult = { source:rawRun.source==="example"?"example":"task", sql:"", result:rawRun.result as QueryResult, stale:true };
      } else if (lesson.sqlResult && typeof lesson.sqlResult.stale !== "boolean") {
        lesson.sqlResult.stale = true;
      }
      if (typeof lesson.exampleDraft !== "string") lesson.exampleDraft = null;
      if (typeof lesson.editVersion !== "number") lesson.editVersion = 0;
      if (lesson.saved && (!lesson.saved.sql || !lesson.saved.result)) lesson.saved = null;
      lesson.completedOnce = lesson.completedOnce === true || Boolean(lesson.saved);
      if (lesson.step === "note" && !currentTaskRun(lesson)) lesson.step = "task";
      return lesson;
    };
    if (parsed.away && parsed.minutes && parsed.activeLesson) {
      return {
        ...defaults,
        ...parsed,
        away: normalizeLesson(parsed.away),
        minutes: normalizeLesson(parsed.minutes),
        sum: normalizeLesson(parsed.sum),
        halves: normalizeLesson(parsed.halves),
      };
    }
    // Сохраняем прогресс первой миссии игроков, которые открывали прежнюю версию пилота.
    const legacy = normalizeLesson(parsed);
    return { ...defaults, page: legacy.step === "home" ? "home" : "lesson", away: legacy, activeLesson: "away" };
  } catch { return defaults; }
}
function persist(lessonId = game.activeLesson, lessonState = state) { game[lessonId] = lessonState; localStorage.setItem(STORAGE_KEY, JSON.stringify(game)); }
function esc(value: unknown): string { return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" } as Record<string, string>)[c]); }
function go(step: Step) { state.step = step; game.page = "lesson"; persist(); render(); window.scrollTo({ top: 0, behavior: "smooth" }); }
function showHome() { game.page = "home"; persist(); render(); window.scrollTo({ top: 0, behavior: "smooth" }); }
function startLesson(lesson: LessonId) {
  game.activeLesson = lesson;
  state = game[lesson];
  if (state.step === "home") state.step = state.saved ? "saved" : "coach";
  game.page = "lesson";
  persist();
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function restartLesson() {
  const lesson = game.activeLesson;
  game[lesson] = { ...newLessonState(), completedOnce: state.completedOnce };
  state = game[lesson];
  state.step = "coach";
  game.page = "lesson";
  persist();
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

const stepLabels = [["coach","Запрос"],["example","Разбор"],["task","Практика"],["note","Записка"]] as const;
function stepbar(current: Step) {
  const progress = ({ home: 0, coach: 0, example: 1, task: 2, note: 3, saved: 4 } satisfies Record<Step, number>)[current];
  return `<nav class="stepbar" aria-label="Этапы миссии">${stepLabels.map(([id,label],i)=>`<div class="step ${i<progress?'past':''} ${i===progress?'active':''}"><span class="step-num">${i<progress?'✓':i+1}</span>${label}</div>`).join("")}</nav>`;
}
function cardHeader(title: string, sub: string) { return `<div class="section-heading"><div><h2>${title}</h2><p>${sub}</p></div></div>`; }
function exampleSqlFor(lesson: LessonId) {
 return { away: EXAMPLE_SQL, minutes: MINUTES_EXAMPLE_SQL, sum: SUM_EXAMPLE_SQL, halves: HALVES_EXAMPLE_SQL }[lesson];
}
function visibleExampleSql() { return state.exampleDraft ?? exampleSqlFor(game.activeLesson); }
function isOriginalExample() { return visibleExampleSql() === exampleSqlFor(game.activeLesson); }
function currentTaskRun(lesson: LessonState): ExecutedQuery | null {
 const run = lesson.sqlResult;
 return run?.source === "task" && !run.stale && run.sql === lesson.draft && run.result.ok && run.result.correct ? run : null;
}
function taskRunIsCurrent() {
 return !pendingLessons.has(game.activeLesson) && Boolean(currentTaskRun(state));
}
function exampleRunIsCurrent() {
 const run=state.sqlResult;
 return !pendingLessons.has(game.activeLesson) && Boolean(run && run.source==="example" && !run.stale && run.sql===visibleExampleSql() && run.result.ok);
}
function matchTable(): string {
  return `<div class="table-wrap match-table-scroll"><table class="data-table"><thead><tr>${MATCH_COLUMNS.map(column => `<th>${column}</th>`).join("")}</tr></thead><tbody>${MATCHES.map(row => `<tr>${row.map(value => `<td>${esc(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function goalEventsTable(): string {
  const columns = [GOAL_EVENT_COLUMNS[0], GOAL_EVENT_COLUMNS[2], GOAL_EVENT_COLUMNS[3], GOAL_EVENT_COLUMNS[4], GOAL_EVENT_COLUMNS[5], GOAL_EVENT_COLUMNS[6]];
  return `<div class="table-wrap match-table-scroll"><table class="data-table"><thead><tr>${columns.map(column => `<th>${column}</th>`).join("")}</tr></thead><tbody>${GOAL_EVENTS.map(([eventId, , roundNo, team, venue, opponent, minute]) => [eventId, roundNo, team, venue, opponent, minute]).map(row => `<tr>${row.map(value => `<td>${esc(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function dictionary() {
  return `<div class="dict-grid"><div class="dict-item"><b>home_team</b><span>хозяева матча</span></div><div class="dict-item"><b>away_team</b><span>гости матча</span></div><div class="dict-item"><b>home_goals</b><span>голы хозяев</span></div><div class="dict-item"><b>away_goals</b><span>голы гостей</span></div><div class="dict-item"><b>round_no</b><span>номер тура</span></div><div class="dict-item"><b>WHERE</b><span>выбирает строки</span></div><div class="dict-item"><b>SELECT</b><span>выбирает столбцы</span></div></div><p class="side-note" style="margin:12px 0 0"><code>ЦСКА</code> — текстовое значение. В SQLite его пишут в одинарных кавычках: <code>'ЦСКА'</code>.</p>`;
}
function minuteDictionary() {
  return `<div class="dict-grid"><div class="dict-item"><b>scoring_team</b><span>кто забил</span></div><div class="dict-item"><b>venue</b><span><code>home</code> — дома, <code>away</code> — в гостях</span></div><div class="dict-item"><b>minute</b><span>минута гола</span></div><div class="dict-item"><b>COUNT(*)</b><span>считает строки</span></div><div class="dict-item"><b>AND</b><span>оба условия должны быть верны</span></div><div class="dict-item"><b>BETWEEN 1 AND 15</b><span>от 1 до 15 включительно</span></div><div class="dict-item"><b>WHERE</b><span>оставляет подходящие события</span></div></div><p class="side-note" style="margin:12px 0 0">В таблице событий одна строка означает один гол. Текстовые значения, например <code>'away'</code>, берутся в одинарные кавычки.</p>`;
}
function basicsPanel() {
 return `<section class="panel basics-panel"><div class="panel-label">SQL С НУЛЯ · ОСНОВЫ ЭТОЙ МИССИИ</div><p>Представь таблицу как список матчей. Строка — один матч, столбец — его свойство.</p><div class="concept-grid"><div><code>SELECT</code><span>что показать в ответе</span></div><div><code>FROM</code><span>из какой таблицы взять данные</span></div><div><code>WHERE</code><span>какие строки оставить</span></div><div><code>=</code><span>проверяет, совпадает ли значение</span></div></div><p class="side-note">Сначала выбери нужные поля, назови таблицу, затем задай условие отбора. Текст в SQL, например название команды, пишется в одинарных кавычках.</p></section>`;
}
function minuteBasicsPanel() {
 return `<section class="panel basics-panel"><div class="panel-label">НОВЫЕ ПОНЯТИЯ · МЕДЛЕННО И ПО ОДНОМУ</div><p>Здесь каждая строка таблицы событий — один забитый гол.</p><div class="concept-grid"><div><code>COUNT(*)</code><span>считает все оставшиеся строки; звёздочка значит «все»</span></div><div><code>AND</code><span>требует, чтобы совпали оба условия</span></div><div><code>BETWEEN 1 AND 15</code><span>берёт минуты с 1-й по 15-ю включительно</span></div><div><code>AS</code><span>даёт столбцу результата понятное имя</span></div></div><p class="side-note">А <code>WHERE</code> по-прежнему отбирает строки. Сторона матча записана как <code>home</code> — дома или <code>away</code> — в гостях.</p></section>`;
}
function sumBasicsPanel() {
 return `<section class="panel basics-panel"><div class="panel-label">НОВОЕ ПОНЯТИЕ · СУММА</div><p>В выездной таблице одна строка — один матч. В поле <code>away_goals</code> записаны голы команды гостей в этом матче.</p><div class="concept-grid"><div><code>SUM(away_goals)</code><span>складывает числа из выбранного столбца</span></div><div><code>COUNT(*)</code><span>считает строки; не складывает голы</span></div><div><code>WHERE</code><span>сначала оставляет нужные матчи</span></div><div><code>AS</code><span>даёт итоговому столбцу понятное имя</span></div></div><p class="side-note">Разница на примере: две строки с одним и тремя голами — это 2 матча, но 4 гола.</p></section>`;
}
function tablePanel(compact=false) {
  return `<section class="panel">${cardHeader("Матчи в учебной базе", `${MATCHES.length} матчей · ${PLAYED_ROUNDS} сыгранных туров из ${SEASON_TOTAL_ROUNDS}`)}${matchTable()}<div class="notice" style="margin-top:12px"><span class="notice-icon">i</span> Расписание и счёт вымышлены. Это не сезон РПЛ.</div>${compact?"":`<div class="row-question"><b>Разберём одну строку:</b> Динамо — ЦСКА, 1:2. Сколько забил ЦСКА? В каком столбце это видно?</div>`}</section>`;
}
function goalEventsPanel(compact = false) {
  return `<section class="panel">${cardHeader("События голов", `${GOAL_EVENTS.length} строк · каждая строка — один гол`)}${goalEventsTable()}<div class="notice" style="margin-top:12px"><span class="notice-icon">i</span> Счёт и минуты событий вымышлены и согласованы с учебными матчами.</div>${compact?"":`<div class="row-question"><b>Как читать эту таблицу:</b> у каждого гола указаны автор команды, сторона матча и минута.</div>`}</section>`;
}
function coachCard() {
 return `<section class="coach"><div class="coach-head"><div class="coach-avatar">Ц</div><div><b>Тренер ЦСКА</b><small>СООБЩЕНИЕ ПЕРЕД ВЫЕЗДОМ</small></div></div><blockquote>«Перед следующим выездом хочу понять, как мы играем в гостях. Покажи соперника и число голов ЦСКА в каждом из наших выездных матчей. Потом скажи: мы забивали в каждом выезде или нет?»</blockquote></section>`;
}
function minuteCoachCard() {
 return `<section class="coach"><div class="coach-head"><div class="coach-avatar">Ц</div><div><b>Тренер ЦСКА</b><small>МИССИЯ 02 · ГОЛЫ ПО МИНУТАМ</small></div></div><blockquote>«Насколько часто ЦСКА забивает в самом начале выездных матчей? Посчитай голы, забитые с <strong>1-й по 15-ю минуту</strong>, и подготовь короткий вывод.»</blockquote></section>`;
}
function sumCoachCard() {
 return `<section class="coach"><div class="coach-head"><div class="coach-avatar">Ц</div><div><b>Тренер ЦСКА</b><small>МИССИЯ 03 · СКОЛЬКО ГОЛОВ ВСЕГО</small></div></div><blockquote>«Подведи итог по сыгранным турам: сколько голов ЦСКА забил во всех выездных матчах вместе? Хочу знать общее число голов за эти матчи.»</blockquote></section>`;
}
function halvesCoachCard() {
 return `<section class="coach"><div class="coach-head"><div class="coach-avatar">Ц</div><div><b>Тренер ЦСКА</b><small>МИССИЯ 04 · ГОЛЫ ПО ТАЙМАМ</small></div></div><blockquote>«За сыгранные туры в каком тайме ЦСКА забил больше голов — в первом или во втором? Или поровну? Учти все голы, забитые самим ЦСКА, и дома, и в гостях.»</blockquote></section>`;
}
function sidePanels() { return `<section class="panel">${cardHeader("Мини-словарь", "Поля, которые помогут прочитать таблицу.")}${dictionary()}</section><section class="panel"><div class="panel-label">КАК ЧИТАТЬ ЗАПРОС</div><div class="example-box"><code>WHERE</code> оставляет подходящие строки. <code>SELECT</code> задаёт, какие столбцы показать.</div></section>`; }
function editor(sql: string, button: string, resultHtml = "", fileName = "matches.sql", tableName = "matches") {
 return `<section class="panel"><div class="section-heading"><div><h2>SQL-редактор</h2><p>Попробуй написать запрос своими словами. Можно запускать сколько угодно раз.</p></div></div><div class="editor"><div class="editor-top"><span><i class="editor-light"><i></i><i></i><i></i></i> &nbsp; ${fileName}</span><span>SQLite</span></div><label class="sr-only" for="sql-input">Твой SQL-запрос</label><textarea id="sql-input" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="Например: SELECT ...\nFROM ${tableName}\nWHERE ...;">${esc(sql)}</textarea><div class="editor-actions"><span>Черновик сохраняется автоматически</span><button class="button small" id="run-query">${button}</button></div></div>${resultHtml}</section>`;
}
function rowsTable(columns: string[], rows: Cell[][]) {
 return `<div class="table-wrap"><table><thead><tr>${columns.map(c=>`<th scope="col">${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.length?rows.map(row=>`<tr>${row.map(v=>`<td>${esc(v===null?'NULL':v)}</td>`).join("")}</tr>`).join(""):`<tr><td colspan="${columns.length}">Запрос вернул 0 строк.</td></tr>`}</tbody></table></div>`;
}
function renderQueryTable(result: QueryResult, title = "РЕЗУЛЬТАТ SQLITE", showSize = true) {
 const { columns, rows = [], truncated } = result;
 if (!result.ok || !columns) return "";
 return `<div class="result"><div class="result-head"><b>${esc(title)}</b>${showSize ? `<span>${rows.length}${truncated ? '+' : ''} строк · ${columns.length} столбца</span>` : ""}</div>${rowsTable(columns, rows)}</div>`;
}
function renderResult(result: QueryResult | null | undefined, demonstration = false, run?: ExecutedQuery | null) {
 if (!result) return "";
 const positive = result.kind === "correct";
 const staleMessage = run?.sql
  ? "Текст редактора изменился после этого запуска. Таблица относится к предыдущему запросу; запусти текущий текст ещё раз."
  : "Этот результат сохранён до обновления игры, и его SQL нельзя подтвердить. Запусти запрос из редактора ещё раз.";
 const isOriginalRun = demonstration && run?.sql === exampleSqlFor(game.activeLesson);
 const originalMessages: Record<LessonId, string> = {
  away: "Пример выполнен. WHERE выбрал домашние матчи ЦСКА, а SELECT показал соперника и голы хозяев.",
  minutes: "Пример выполнен. COUNT(*) посчитал строки-события, а BETWEEN включил минуты с 1-й по 15-ю.",
  sum: "Пример выполнен. SUM сложил значения home_goals в показанных домашних матчах. COUNT(*) на тех же строках считает матчи, а не голы.",
  halves: `Из ${HALVES_EXAMPLE_ROWS.length} строк с отдельными голами получились ${result.rows?.length} строки с итогами. GROUP BY собрал голы с одинаковым half в одну группу. В каждой строке результата half — номер тайма, а goal_count — сколько голов в этой группе насчитал COUNT(*).`,
 };
 const message = run?.stale ? staleMessage : demonstration && result.ok
  ? isOriginalRun ? originalMessages[game.activeLesson] : "Песочница: в таблице результат именно текущего текста редактора."
  : result.message;
 const previousSql=run?.stale&&run.sql?`<details class="stale-query"><summary>SQL, для которого получен этот результат</summary><pre>${esc(run.sql)}</pre></details>`:"";
 const style=run?.stale?"info":positive||demonstration&&result.ok?"success":result.ok?"info":"error";
 return `${renderQueryTable(result)}${previousSql}<div id="result-feedback" class="feedback ${style}" role="status">${esc(message)}</div>`;
}
function savedLinkWarning(saved: SavedReview) {
 return saved.verified?"":`<div class="feedback info" role="status">Этот разбор создан до обновления. Он сохранён, но прежняя версия не связывала результат с точным текстом запуска. Новые разборы сохраняют их парой.</div>`;
}
function seasonComplete() { return LESSON_ORDER.every(id => game[id].completedOnce); }
function finishBanner() {
 return `<section class="saved-banner" id="season-finish"><span aria-hidden="true">✓</span><div><h3>Все четыре миссии пройдены</h3>Штаб получил итоговый разбор. Учебный сезон завершён!</div></section>`;
}
function home() {
 const awayDone = Boolean(game.away.saved);
 const minuteDone = Boolean(game.minutes.saved);
 const sumDone = Boolean(game.sum.saved);
 const minuteUnlocked = game.away.completedOnce || game.minutes.step !== "home" || minuteDone || sumDone;
 const sumUnlocked = game.minutes.completedOnce || game.sum.step !== "home" || sumDone;
 const minuteStarted = game.minutes.step !== "home";
 const sumStarted = game.sum.step !== "home";
 const halvesDone = Boolean(game.halves.saved);
 const halvesStarted = game.halves.step !== "home";
 const halvesUnlocked = game.sum.completedOnce || halvesStarted || halvesDone;
 const completed = LESSON_ORDER.filter(id => game[id].completedOnce).length;
 return `${seasonComplete() ? finishBanner() : ""}<section class="hero"><div><div class="eyebrow">СИМУЛЯТОР РАБОТЫ АНАЛИТИКА · УРОКИ SQL</div><h1>Аналитика<br>ЦСКА</h1><p class="lead">Разбирай футбольные вопросы на примерах, а затем сам пиши запросы к учебной базе.</p><button class="button" id="start-lesson">${awayDone?'Открыть сохранённый разбор':'Начать первую миссию'} <span aria-hidden="true">→</span></button></div><div class="hero-art"><span class="art-caption">УЧЕБНЫЙ СЕЗОН · 20 ТУРОВ</span><div class="stadium-lines"><div class="pitch-line"></div><div class="pitch-circle"></div></div><div class="match-chip">ЦСКА <b>↗</b> АНАЛИТИКА</div><div class="hero-art-foot"><span>АНАЛИТИЧЕСКИЙ ОТДЕЛ</span><span>БЕЗ ТАЙМЕРА</span></div></div></section>
 <div class="home-grid"><div class="main-column"><article class="mission-card"><div class="mission-head"><div class="mission-title"><div class="mission-icon">01</div><div><div class="eyebrow">МИССИЯ · SQL ОСНОВЫ</div><h2 style="margin:5px 0 0">Первый выезд</h2></div></div><span class="status ${awayDone?'done':''}">${awayDone?'Разбор готов':'Новое'}</span></div><p>Покажи тренеру соперников и голы ЦСКА в гостевых матчах. Сначала разберёшь пример на домашних играх.</p><div class="opponent-row"><span>Команды</span><b>${TEAMS.length}</b></div><div class="opponent-row"><span>Сыграно</span><b>${PLAYED_ROUNDS} из ${SEASON_TOTAL_ROUNDS} туров · ${MATCHES.length} матчей</b></div><div class="opponent-row"><span>Ориентир</span><b>Около 10 минут</b></div></article>
 <article class="mission-card"><div class="mission-head"><div class="mission-title"><div class="mission-icon">02</div><div><div class="eyebrow">МИССИЯ · СОБЫТИЯ ГОЛОВ</div><h2 style="margin:5px 0 0">Гол с первых минут</h2></div></div><span class="status ${minuteDone?'done':''}">${!minuteUnlocked?'Закрыта':minuteDone?'Разбор готов':minuteStarted?'В работе':'Новое'}</span></div><p>Научись считать голы и отбирать их по минутам. Пример и задание открываются после первого разбора.</p><div class="opponent-row"><span>Данные</span><b>${GOAL_EVENTS.length} событий голов</b></div><button class="button small" id="start-minutes" ${minuteUnlocked?'':'disabled'}>${!minuteUnlocked?'Сначала первая миссия':minuteDone?'Открыть разбор':minuteStarted?'Продолжить миссию':'Начать миссию'} →</button></article>
 <article class="mission-card"><div class="mission-head"><div class="mission-title"><div class="mission-icon">03</div><div><div class="eyebrow">МИССИЯ · СУММА</div><h2 style="margin:5px 0 0">Сколько голов всего?</h2></div></div><span class="status ${sumDone?'done':''}">${!sumUnlocked?'Закрыта':sumDone?'Разбор готов':sumStarted?'В работе':'Новое'}</span></div><p>Разберись, чем сумма голов отличается от числа матчей, и посчитай общий результат выездов ЦСКА.</p><button class="button small" id="start-sum" ${sumUnlocked?'':'disabled'}>${!sumUnlocked?'Сначала вторая миссия':sumDone?'Открыть разбор':sumStarted?'Продолжить миссию':'Начать миссию'} →</button></article>
 <article class="mission-card"><div class="mission-head"><div class="mission-title"><div class="mission-icon">04</div><div><div class="eyebrow">МИССИЯ · ГРУППИРОВКА</div><h2 style="margin:5px 0 0">${HALVES_TITLE}</h2></div></div><span class="status ${halvesDone?'done':''}">${!halvesUnlocked?'Закрыта':halvesDone?'Разбор готов':halvesStarted?'В работе':'Новое'}</span></div><p>Раздели голы по таймам и сравни два итога для штаба.</p><button class="button small" id="start-halves" ${halvesUnlocked?'':'disabled'}>${!halvesUnlocked?'Сначала третья миссия':halvesDone?'Открыть разбор':halvesStarted?'Продолжить миссию':'Начать миссию'} →</button></article></div>
 <aside class="panel"><div class="panel-label">КАЛЕНДАРЬ · ${completed} ИЗ ${LESSON_ORDER.length} ПРОЙДЕНО</div><div class="calendar-line"><span class="calendar-pin"></span><div class="calendar-copy"><b>Первый выезд</b><span>${awayDone?'Разбор сохранён':game.away.step!=='home'?'Можно продолжить повтор':'Тренер ждёт отчёт'}</span></div></div><div class="calendar-line"><span class="calendar-pin" style="background:${minuteUnlocked?'#27755b':'#c9cec6'}"></span><div class="calendar-copy"><b>Гол с первых минут</b><span>${minuteDone?'Разбор сохранён':minuteUnlocked?minuteStarted?'В работе':'Можно начать':'Откроется после первой миссии'}</span></div></div><div class="calendar-line"><span class="calendar-pin" style="background:${sumUnlocked?'#27755b':'#c9cec6'}"></span><div class="calendar-copy"><b>Сколько голов всего?</b><span>${sumDone?'Разбор сохранён':sumUnlocked?sumStarted?'В работе':'Можно начать':'Откроется после второй миссии'}</span></div></div><div class="calendar-line"><span class="calendar-pin" style="background:${halvesUnlocked?'#27755b':'#c9cec6'}"></span><div class="calendar-copy"><b>${HALVES_TITLE}</b><span>${halvesDone?'Разбор сохранён':halvesUnlocked?halvesStarted?'В работе':'Можно начать':'Откроется после третьей миссии'}</span></div></div><p class="side-note" style="margin:17px 0 0">Никаких сроков и штрафов. Вернуться к миссиям можно в любой момент.</p></aside></div>`;
}
function lessonFrame(current: Step, left: string, right: string) { return `${stepbar(current)}<div class="mission-layout"><div class="main-column">${left}</div><aside class="side-column">${right}</aside></div>`; }
function exampleTeachingMarkup(): string {
 if (!isOriginalExample()) return `${cardHeader("Песочница", "Запусти тот текст, который сейчас видишь в редакторе.")}<div class="notice"><span class="notice-icon">i</span> Ты изменил пример, поэтому пояснение исходного запроса скрыто. Нажми «Вернуть исходный пример», чтобы снова увидеть разбор по строкам.</div>`;
 if (game.activeLesson === "halves") return `${cardHeader("Сначала вместе", `Посчитаем голы команды «${HALVES_EXAMPLE_TEAM}» отдельно по каждому тайму за первые три тура.`)}<div class="example-box"><code>${esc(HALVES_EXAMPLE_SQL).replaceAll("\n", "<br>")}</code></div><div class="sql-breakdown"><div><code>SELECT half, COUNT(*) AS goal_count</code><span>Покажи номер тайма и число голов в нём.</span></div><div><code>FROM goal_halves</code><span>Возьми события с готовым номером тайма.</span></div><div><code>WHERE scoring_team = '${HALVES_EXAMPLE_TEAM}'</code><span>Оставь только голы этой команды.</span></div><div><code>AND round_no BETWEEN ${HALVES_EXAMPLE_RANGE}</code><span>Ограничь пример первыми тремя турами.</span></div><div><code>GROUP BY half</code><span>Разложи оставшиеся события по номеру тайма. COUNT(*) считает события внутри каждой группы, а не все сразу.</span></div></div>`;
 if (game.activeLesson === "minutes") return `${cardHeader("Сначала вместе", "Посчитаем голы ЦСКА в начале домашних матчей.")}<div class="example-box"><code>${MINUTES_EXAMPLE_SQL.replaceAll("\n","<br>").replaceAll("  ","&nbsp;&nbsp;")}</code></div><div class="sql-breakdown"><div><code>SELECT COUNT(*)</code><span>Посчитай строки результата. Одна строка здесь — один гол, звёздочка означает все строки.</span></div><div><code>AS goal_count</code><span>Назови столбец с итогом goal_count — это имя видно в таблице результата.</span></div><div><code>FROM goal_events</code><span>Возьми таблицу событий голов.</span></div><div><code>WHERE scoring_team = 'ЦСКА'</code><span>Оставь голы, которые забил ЦСКА. Знак = значит «совпадает с».</span></div><div><code>AND venue = 'home'</code><span>И из них оставь голы, забитые дома.</span></div><div><code>AND minute BETWEEN 1 AND 15</code><span>Добавь минуты от 1 до 15. Обе границы включены.</span></div></div><div class="row-question">В самостоятельном задании будет другой контекст матча. Сначала посмотри, как эти же части запроса работают в примере.</div>`;
 if (game.activeLesson === "sum") return `${cardHeader("Сначала вместе", "Сложим голы ЦСКА в нескольких домашних матчах.")}<div class="example-box"><code>${esc(SUM_EXAMPLE_SQL).replaceAll("\n","<br>")}</code></div><div class="sql-breakdown"><div><code>SELECT SUM(home_goals)</code><span>Сложи числа в столбце голов хозяев.</span></div><div><code>AS total</code><span>Назови столбец с итогом total.</span></div><div><code>FROM matches</code><span>Возьми данные из таблицы матчей.</span></div><div><code>WHERE home_team = '${SUM_EXAMPLE_TEAM}'</code><span>Оставь только домашние матчи ЦСКА.</span></div><div><code>AND round_no BETWEEN ${SUM_EXAMPLE_ROUNDS}</code><span>Оставь только туры с ${SUM_EXAMPLE_FIRST_ROUND}-го по ${SUM_EXAMPLE_LAST_ROUND}-й включительно — как с минутами в прошлом уроке.</span></div></div>`;
 return `${cardHeader("Сначала вместе", "Найдём домашние матчи ЦСКА и посмотрим голы, забитые дома.")}<div class="example-box"><code>${EXAMPLE_SQL.replaceAll("\n","<br>")}</code></div><div class="sql-breakdown"><div><code>SELECT away_team, home_goals</code><span>Покажи соперника и число голов хозяев.</span></div><div><code>FROM matches</code><span>Возьми строки из таблицы матчей.</span></div><div><code>WHERE home_team = 'ЦСКА'</code><span>Оставь только матчи, где ЦСКА играл дома. Кавычки обозначают текст.</span></div></div><div class="row-question"><b>Проверь строку с Динамо:</b> ЦСКА здесь гости. Голы ЦСКА записаны в другом столбце — <code>away_goals</code>. Теперь запустим разобранный домашний пример.</div>`;
}
function exampleFooter() {
 return `<div class="footer-nav"><button class="link-button" id="back-coach">← К сообщению тренера</button><button class="button secondary small" id="restore-example">Вернуть исходный пример</button>${exampleRunIsCurrent()?`<button class="button" id="to-task">Теперь моя очередь →</button>`:""}</div>`;
}
function coachStep() {
 return lessonFrame("coach", `${coachCard()}${basicsPanel()}${tablePanel()}<div class="footer-nav"><button class="link-button" id="home-link">← К календарю</button><button class="button" id="to-example">Разобрать пример →</button></div>`, sidePanels());
}
function exampleStep() {
 const run=state.sqlResult?.source==="example"?state.sqlResult:null;
 return lessonFrame("example", `${coachCard()}<section class="panel" id="example-explanation">${exampleTeachingMarkup()}</section>${editor(visibleExampleSql(),"Запустить пример",run?renderResult(run.result,true,run):"")} ${exampleFooter()}`, `${tablePanel(true)}${sidePanels()}`);
}
function hintsPanel(labels: string[]) {
 return `<section class="panel hint-card">${cardHeader("Подсказки", "Бесплатно. Открывай по одной, когда понадобится.")}${labels.map((label,i)=>`<button class="${i<state.hints?'used':''}" data-hint="${i}" ${i>state.hints?'disabled':''}><b>Подсказка ${i+1}${i<state.hints?' · открыта':''}</b>${i<state.hints?esc(label):i===state.hints?"Показать подсказку →":"Откроется после предыдущей"}</button>`).join("")}<div class="hint-progress">Открыто ${state.hints} из ${labels.length}</div></section>`;
}
function hintsHtml() {
 return hintsPanel(["В выездном матче в каком столбце стоит ЦСКА?","Соперник — хозяин. Как обозначены его название и голы гостей?","Каркас: SELECT …, … FROM matches WHERE … = 'ЦСКА';"]);
}
function taskStep() {
 const run=state.sqlResult?.source==="task"?state.sqlResult:null;
 return lessonFrame("task", `${coachCard()}${tablePanel(true)}${editor(state.draft,"Запустить запрос",run?renderResult(run.result,false,run):"")}<div class="footer-nav"><button class="link-button" id="back-example">← Пересмотреть пример</button>${taskRunIsCurrent()?`<button class="button" id="to-note">Выбрать записку →</button>`:""}</div>`, `${hintsHtml()}<section class="panel">${cardHeader("Словарь рядом", "Домашние и выездные голы лежат в разных столбцах.")}${dictionary()}</section>`);
}
const CSKA_AWAY_SCORED=EXPECTED_AWAY.filter(([,goals])=>goals>0).length;
const NOTES: NoteOption[]=[
 {id:"scored_every_away",text:"ЦСКА забивал в каждом выездном матче.",correct:false},
 {id:"scored_in_some_away",text:`ЦСКА забил хотя бы один гол в ${CSKA_AWAY_SCORED} из ${EXPECTED_AWAY.length} выездных матчей.`,correct:true},
];
const MINUTE_NOTES: NoteOption[]=[
 {id:"early_away_total",text:`По таблице: ранних гостевых голов ЦСКА — ${EXPECTED_EARLY_AWAY_GOALS}.`,correct:true},
 {id:"early_away_plus_one",text:`По таблице: ранних гостевых голов ЦСКА — ${EXPECTED_EARLY_AWAY_GOALS + 1}.`,correct:false},
];
const SUM_NOTES: NoteOption[]=[
 {id:"away_scored_matches",text:`ЦСКА забил хотя бы один мяч в ${CSKA_AWAY_SCORED} выездных матчах.`,correct:false},
 {id:"away_total_goals",text:`Всего за выездные матчи ЦСКА забил ${EXPECTED_AWAY_GOALS_TOTAL} голов.`,correct:true},
];
function noteOptionsFor(lesson: LessonId, run: ExecutedQuery): NoteOption[] {
 if (lesson === "halves") {
  const count = (half: number) => Number(run.result.rows?.find(([value]) => String(value) === String(half))?.[1]);
  const first = count(1), second = count(2);
  return [
   { id: "halves_first_more", text: "За сыгранные туры ЦСКА забил больше голов в первом тайме.", correct: first > second },
   { id: "halves_second_more", text: "За сыгранные туры ЦСКА забил больше голов во втором тайме.", correct: second > first },
   { id: "halves_equal", text: "За сыгранные туры ЦСКА забил поровну в обоих таймах.", correct: first === second },
  ];
 }
 return lesson==="minutes"?MINUTE_NOTES:lesson==="sum"?SUM_NOTES:NOTES;
}
function noteStep() {
 const lesson = game.activeLesson;
 const run = currentTaskRun(state)!;
 const coach = { away: coachCard, minutes: minuteCoachCard, sum: sumCoachCard, halves: halvesCoachCard }[lesson]();
 const wrongFeedback: Record<string, string> = {
  scored_every_away: "В строке с нулём голов нет забитого мяча. Сверь этот матч с остальными, прежде чем говорить «в каждом».",
  early_away_plus_one: "Эта цифра не совпала с таблицей результата. Проверь счётчик и условия фильтра; запрос сохранён.",
  away_scored_matches: "Это вывод о числе матчей, в которых ЦСКА забил. Тренер спрашивает о сумме голов: в одном матче можно забить больше одного мяча.",
 };
 const notes = noteOptionsFor(lesson, run);
 const tried = notes.find(note => note.id === state.noteTried);
 const feedback = tried && !tried.correct
  ? lesson === "halves" ? "Эта записка не совпадает с таблицей. Найди строки по номерам таймов и сравни число голов: первое больше, второе больше или числа равны?" : wrongFeedback[tried.id]
  : "";
 const choices = notes.map(note => `<label class="choice ${tried === note ? 'wrong' : ''}"><input type="radio" name="note" value="${note.id}" ${tried === note ? 'checked' : ''}><span>${esc(note.text)}</span></label>`).join("");
 return lessonFrame("note", `${coach}<section class="panel">${cardHeader("Что ответим тренеру?", "Выбери вывод, который подтверждает результат твоего запроса.")}${renderQueryTable(run.result, "Результат твоего запроса", false)}<div class="choice-list">${choices}</div>${feedback ? `<div class="feedback error" role="status">${esc(feedback)}</div>` : ""}<div class="footer-nav"><button class="link-button" id="back-task">← К редактору</button></div></section>`, `<section class="panel">${cardHeader("Разбор останется с тобой", "После верной записки результат и запрос сохранятся у миссии.")}</section>`);
}
function savedStep() {
 const saved=state.saved!;
 return lessonFrame("saved", `${coachCard()}<div class="saved-banner"><span>✓</span><div><b>Разбор сохранён</b><br>Тренер получил записку, а запрос привязан к миссии.</div></div>${savedLinkWarning(saved)}<section class="panel">${cardHeader("Твоя записка", "Итог по данным учебных матчей.")}<div class="coach-answer">${esc(saved.note)}</div></section><section class="panel">${cardHeader("Сохранённый запрос", "Можно открыть редактор и вспомнить, как он устроен.")}<div class="editor"><div class="editor-top"><span>matches.sql</span><span>SQLite</span></div><textarea readonly aria-label="Сохранённый SQL-запрос">${esc(saved.sql)}</textarea></div>${renderResult(saved.result,false,{source:"task",sql:saved.sql,result:saved.result,stale:false})}</section><div class="footer-nav"><button class="link-button" id="home-link">← К календарю</button><button class="button secondary" id="restart">Начать миссию заново</button><button class="button" id="next-mission">Следующая миссия →</button></div>`, `${tablePanel(true)}${sidePanels()}`);
}
function minuteCoachStep() {
 return lessonFrame("coach", `${minuteCoachCard()}${minuteBasicsPanel()}${goalEventsPanel()}<div class="footer-nav"><button class="link-button" id="home-link">← К календарю</button><button class="button" id="to-example">Разобрать пример →</button></div>`, `<section class="panel">${cardHeader("Новый словарь", "Теперь одна строка таблицы — одно событие гола.")}${minuteDictionary()}</section>`);
}
function minuteExampleStep() {
 const run=state.sqlResult?.source==="example"?state.sqlResult:null;
 return lessonFrame("example", `${minuteCoachCard()}<section class="panel" id="example-explanation">${exampleTeachingMarkup()}</section>${editor(visibleExampleSql(),"Запустить пример",run?renderResult(run.result,true,run):"","goals.sql")} ${exampleFooter()}`, `<section class="panel">${cardHeader("События голов", "Каждая строка — один гол.")}${minuteDictionary()}</section>`);
}
function minuteHintsHtml() {
 return hintsPanel(["В таблице одна строка — один гол. Как посчитать все подходящие строки?","Как обозначена сторона матча для гостевого гола и где хранится его минута?","Каркас: SELECT COUNT(*) FROM goal_events WHERE … AND … AND minute BETWEEN … AND …;"]);
}
function minuteTaskStep() {
 const run=state.sqlResult?.source==="task"?state.sqlResult:null;
 return lessonFrame("task", `${minuteCoachCard()}${goalEventsPanel(true)}${editor(state.draft,"Запустить запрос",run?renderResult(run.result,false,run):"","goals.sql")}<div class="footer-nav"><button class="link-button" id="back-example">← Пересмотреть пример</button>${taskRunIsCurrent()?`<button class="button" id="to-note">Выбрать записку →</button>`:""}</div>`, `${minuteHintsHtml()}<section class="panel">${cardHeader("Мини-словарь", "Полезные поля и команды.")}${minuteDictionary()}</section>`);
}
function minuteSavedStep() {
 const saved=state.saved!;
 return lessonFrame("saved", `${minuteCoachCard()}<div class="saved-banner"><span>✓</span><div><b>Разбор сохранён</b><br>Запрос и записка сохранены у второй миссии.</div></div>${savedLinkWarning(saved)}<section class="panel">${cardHeader("Твоя записка", "Вывод по учебным событиям голов.")}<div class="coach-answer">${esc(saved.note)}</div></section><section class="panel">${cardHeader("Сохранённый запрос", "Его можно открыть и перечитать.")}<div class="editor"><div class="editor-top"><span>goals.sql</span><span>SQLite</span></div><textarea readonly aria-label="Сохранённый SQL-запрос">${esc(saved.sql)}</textarea></div>${renderResult(saved.result,false,{source:"task",sql:saved.sql,result:saved.result,stale:false})}</section><div class="footer-nav"><button class="link-button" id="home-link">← К календарю</button><button class="button secondary" id="restart">Начать миссию заново</button><button class="button" id="next-mission">Следующая миссия →</button></div>`, `${goalEventsPanel(true)}`);
}
function sumCoachStep() {
 return lessonFrame("coach", `${sumCoachCard()}${sumBasicsPanel()}${tablePanel(true)}<div class="footer-nav"><button class="link-button" id="home-link">← К календарю</button><button class="button" id="to-example">Разобрать пример →</button></div>`, `<section class="panel">${cardHeader("Поля матчей", "Одна строка — одна сыгранная встреча.")}${dictionary()}</section>`);
}
function sumExampleMatches() {
 const rows = MATCHES.filter(([, round, home]) => home === SUM_EXAMPLE_TEAM && round >= SUM_EXAMPLE_FIRST_ROUND && round <= SUM_EXAMPLE_LAST_ROUND)
  .map(([, round, home, away, goals]) => [round, home, away, goals]);
 return `<section class="panel" id="sum-example-matches">${cardHeader("Строки исходного примера", "Каждая строка — матч, home_goals — голы ЦСКА как хозяев.")}<div class="result">${rowsTable(["round_no", "home_team", "away_team", "home_goals"], rows)}</div><div class="row-question">До запуска посчитай и сумму <code>home_goals</code>, и число строк. Затем запусти пример, замени только <code>SUM(home_goals)</code> на <code>COUNT(*)</code> и запусти снова. Условия отбора оставь как есть: обе функции должны работать с одними и теми же матчами.</div></section>`;
}
function sumExampleStep() {
 const run=state.sqlResult?.source==="example"?state.sqlResult:null;
 return lessonFrame("example", `${sumCoachCard()}<section class="panel" id="example-explanation">${exampleTeachingMarkup()}</section>${sumExampleMatches()}${editor(visibleExampleSql(),"Запустить пример",run?renderResult(run.result,true,run):"")} ${exampleFooter()}`, `${tablePanel(true)}`);
}
function sumHintsHtml() {
 return hintsPanel(["В каком поле записаны голы гостей в одном матче?","SUM складывает числа, COUNT считает строки. Тебе нужно общее число голов.","Каркас: SELECT SUM(…) FROM matches WHERE … = 'ЦСКА';"]);
}
function sumTaskStep() {
 const run=state.sqlResult?.source==="task"?state.sqlResult:null;
 return lessonFrame("task", `${sumCoachCard()}${tablePanel(true)}${editor(state.draft,"Запустить запрос",run?renderResult(run.result,false,run):"","matches.sql")}<div class="footer-nav"><button class="link-button" id="back-example">← Пересмотреть пример</button>${taskRunIsCurrent()?`<button class="button" id="to-note">Выбрать записку →</button>`:""}</div>`, `${sumHintsHtml()}<section class="panel">${cardHeader("Не перепутай", "В самостоятельном задании ищем сумму голов, а не количество матчей.")}${sumBasicsPanel()}</section>`);
}
function sumSavedStep() {
 const saved=state.saved!;
 return lessonFrame("saved", `${sumCoachCard()}<div class="saved-banner"><span>✓</span><div><b>Разбор сохранён</b><br>Запрос и записка сохранены у третьей миссии.</div></div>${savedLinkWarning(saved)}<section class="panel">${cardHeader("Твоя записка", "Итог по учебным матчам.")}<div class="coach-answer">${esc(saved.note)}</div></section><section class="panel">${cardHeader("Сохранённый запрос", "Его можно открыть и перечитать.")}<div class="editor"><div class="editor-top"><span>matches.sql</span><span>SQLite</span></div><textarea readonly aria-label="Сохранённый SQL-запрос">${esc(saved.sql)}</textarea></div>${renderResult(saved.result,false,{source:"task",sql:saved.sql,result:saved.result,stale:false})}</section><div class="footer-nav"><button class="link-button" id="home-link">← К календарю</button><button class="button secondary" id="restart">Начать миссию заново</button><button class="button" id="next-mission">Финальная миссия →</button></div>`, `${tablePanel(true)}`);
}
function halvesDictionary() {
 return `<section class="panel basics-panel">${cardHeader("События и таймы", "goal_halves — готовое представление SQLite: читай его как таблицу, где одна строка — один гол.")}<div class="dict-grid"><div class="dict-item"><b>scoring_team</b><span>команда, которая забила</span></div><div class="dict-item"><b>half</b><span>номер тайма: 1 или 2</span></div><div class="dict-item"><b>minute</b><span>минута гола</span></div><div class="dict-item"><b>round_no</b><span>номер тура</span></div></div><p class="side-note">Тайм уже рассчитан из минуты: с 1-й по ${FIRST_HALF_LAST_MINUTE}-ю включительно — первый, с ${FIRST_HALF_LAST_MINUTE + 1}-й по 90-ю — второй. В учебном сезоне нет добавленного времени.</p></section>`;
}
function halvesExampleEvents(prompt: string) {
 return `<section class="panel" id="halves-example-events">${cardHeader("Строки исходного примера", `Голы команды «${HALVES_EXAMPLE_TEAM}» за первые три тура.`)}<div class="result">${rowsTable(["round_no", "scoring_team", "minute", "half"], HALVES_EXAMPLE_ROWS)}</div><div class="row-question">${prompt}</div></section>`;
}
function halvesCoachStep() {
 return lessonFrame("coach", `${halvesCoachCard()}${halvesDictionary()}${halvesExampleEvents("Найди голы на 45-й и 46-й минутах. Почему у них разный номер тайма?")}<div class="footer-nav"><button class="link-button" id="home-link">← К календарю</button><button class="button" id="to-example">Разобрать пример →</button></div>`,
  `<section class="panel">${cardHeader("Новый приём: GROUP BY", "Сначала отберём события, потом разложим их по группам и посчитаем каждую отдельно.")}</section>`);
}
function halvesExampleStep() {
 const run = state.sqlResult?.source === "example" ? state.sqlResult : null;
 const experiment = `<section class="panel">${cardHeader("Опыт в песочнице", "Что изменится, если считать все выбранные события вместе?")}<div class="example-box">В исходном примере убери <code>half,</code> из <code>SELECT</code> и строку с <code>GROUP BY</code>. Оставь условия прежними, запусти и сравни: теперь <code>COUNT(*)</code> считает все выбранные голы сразу.</div></section>`;
 return lessonFrame("example", `${halvesCoachCard()}<section class="panel" id="example-explanation">${exampleTeachingMarkup()}</section>${halvesExampleEvents("До запуска разложи эти голы по таймам и посчитай строки в каждом.")}${editor(visibleExampleSql(), "Запустить пример", run ? renderResult(run.result, true, run) : "", "halves.sql")}${experiment}${exampleFooter()}`, halvesDictionary());
}
function halvesTaskStep() {
 const run = state.sqlResult?.source === "task" ? state.sqlResult : null;
 return lessonFrame("task", `${halvesCoachCard()}<section class="panel">${cardHeader("Сравни таймы", "Используй goal_halves. Нужны две колонки: сначала номер тайма, затем число голов ЦСКА в этом тайме. Одна строка на каждый тайм. Порядок строк и имена колонок не важны.")}</section>${editor(state.draft, "Запустить запрос", run ? renderResult(run.result, false, run) : "", "halves.sql", "goal_halves")}<div class="footer-nav"><button class="link-button" id="back-example">← Пересмотреть пример</button>${taskRunIsCurrent() ? `<button class="button" id="to-note">Выбрать записку →</button>` : ""}</div>`,
  `${halvesDictionary()}${hintsPanel([
   "Чьи голы должны остаться до группировки? Сторону матча ограничивать не нужно.",
   "Какое поле даёт одинаковое значение для всех событий одного тайма? Сделай из этих событий одну группу.",
   "В каждой группе одна строка-событие соответствует одному голу. Счётчик группы и её номер — разные столбцы ответа.",
  ])}`);
}
function halvesSavedStep() {
 const saved = state.saved!;
 const titles = { away: "Первый выезд", minutes: "Гол с первых минут", sum: "Сколько голов всего?", halves: HALVES_TITLE };
 const reviews = LESSON_ORDER.filter(id => game[id].saved).map(id => `<button class="button secondary small" data-review="${id}" ${id === "halves" ? 'disabled' : ''}>${titles[id]}</button>`).join(" ");
 return lessonFrame("saved", `${seasonComplete() ? finishBanner() : ""}<div class="saved-banner"><span>✓</span><div><b>Разбор сохранён</b><br>Итоговая записка и подтверждающие её данные сохранены.</div></div><section class="panel">${cardHeader("Твоя записка", "Вывод по сыгранным турам, не прогноз следующего матча.")}<div class="coach-answer">${esc(saved.note)}</div></section><section class="panel">${cardHeader("Сохранённый запрос", "И результат SQLite того же запуска.")}<div class="editor"><div class="editor-top"><span>halves.sql</span><span>SQLite</span></div><textarea readonly aria-label="Сохранённый SQL-запрос">${esc(saved.sql)}</textarea></div>${renderResult(saved.result, false)}</section><div class="footer-nav"><button class="link-button" id="home-link">← К календарю</button><button class="button secondary" id="restart">Начать миссию заново</button></div>`,
  `<section class="panel">${cardHeader("Сохранённые разборы", "Разбор этой миссии уже открыт. Остальные можно перечитать здесь или с календаря.")}<div class="review-list">${reviews}</div></section>`);
}
function render() {
 if (game.page === "home") { app.innerHTML = home(); bind(); return; }
 const view=state.step==="note" ? noteStep() : game.activeLesson==="minutes"
  ? state.step==="coach"?minuteCoachStep():state.step==="example"?minuteExampleStep():state.step==="task"?minuteTaskStep():state.step==="saved"?minuteSavedStep():home()
  : game.activeLesson==="sum"
   ? state.step==="coach"?sumCoachStep():state.step==="example"?sumExampleStep():state.step==="task"?sumTaskStep():state.step==="saved"?sumSavedStep():home()
   : game.activeLesson==="halves"
    ? state.step==="coach"?halvesCoachStep():state.step==="example"?halvesExampleStep():state.step==="task"?halvesTaskStep():state.step==="saved"?halvesSavedStep():home()
    : state.step==="coach"?coachStep():state.step==="example"?exampleStep():state.step==="task"?taskStep():state.step==="saved"?savedStep():home();
 app.innerHTML=view;
 bind();
}
function runSql(sql: string, lesson: LessonId): Promise<QueryResult> {
 return new Promise(resolve => {
  const worker = new Worker(new URL("./sql.worker.ts", import.meta.url), { type: "module" });
  const timeout = window.setTimeout(() => {
   worker.terminate();
   resolve({ ok: false, kind: "timeout", message: "Этот запрос занял слишком много времени. Упрости его и попробуй снова." });
  }, QUERY_TIMEOUT_MS);
  worker.onmessage = (event: MessageEvent<QueryResult>) => {
   window.clearTimeout(timeout);
   worker.terminate();
   resolve(event.data);
  };
  worker.onerror = () => {
   window.clearTimeout(timeout);
   worker.terminate();
   resolve({ ok: false, kind: "error", message: "Локальный SQLite не смог запустить запрос. Черновик сохранён — попробуй ещё раз." });
  };
  worker.postMessage({ sql, lesson });
 });
}
function updateRunAsStale(run: ExecutedQuery) {
 const feedback=$("#result-feedback",app);
 if (feedback) {
  feedback.className="feedback info";
  feedback.textContent=run.sql?"Текст редактора изменился после этого запуска. Таблица относится к предыдущему запросу; запусти текущий текст ещё раз.":"Этот результат сохранён до обновления игры, и его SQL нельзя подтвердить. Запусти запрос из редактора ещё раз.";
 }
 $("#to-note",app)?.remove();
 $("#to-task",app)?.remove();
}
async function executeEditorQuery() {
 const editorEl=$("#sql-input",app) as HTMLTextAreaElement | null;
 if (!editorEl) return;
 const source=state.step==="example"?"example":"task";
 const lessonId=game.activeLesson;
 const lessonState=state;
 if (pendingLessons.has(lessonId)) return;
 const sql=editorEl.value;
 if (source==="task") lessonState.draft=sql;
 else lessonState.exampleDraft=sql;
 const editVersion=lessonState.editVersion;
 pendingLessons.add(lessonId);
 const button=$("#run-query",app) as HTMLButtonElement | null;
 const restore=$("#restore-example",app) as HTMLButtonElement | null;
 // Не отключаем кнопку нативно: фокус должен остаться на ней до получения результата.
 if (button) { button.setAttribute("aria-disabled", "true"); button.textContent="Выполняю…"; }
 if (restore) restore.disabled=true;
 $("#to-note",app)?.remove();
 $("#to-task",app)?.remove();
 persist(lessonId,lessonState);
 const result=await runSql(sql,lessonId);
 const stale=lessonState.editVersion!==editVersion;
 lessonState.sqlResult={source,sql,result,stale};
 pendingLessons.delete(lessonId);
 persist(lessonId,lessonState);
 if (game.activeLesson===lessonId && state===lessonState && game.page==="lesson") {
  const active = document.activeElement;
  const focusId = active?.id;
  const selection = active instanceof HTMLTextAreaElement ? [active.selectionStart, active.selectionEnd] as const : null;
  render();
  if (focusId === "run-query" || focusId === "sql-input") {
   const target = $(`#${focusId}`, app);
   target?.focus({ preventScroll: true });
   if (selection && target instanceof HTMLTextAreaElement) target.setSelectionRange(...selection);
  }
 }
}
function bind() {
 $("#start-lesson")?.addEventListener("click",()=>startLesson("away"));
 $("#start-minutes")?.addEventListener("click",()=>startLesson("minutes"));
 $("#start-sum")?.addEventListener("click",()=>startLesson("sum"));
 $("#start-halves")?.addEventListener("click",()=>startLesson("halves"));
 $("#home-link")?.addEventListener("click",showHome);
 $("#next-mission")?.addEventListener("click", () => {
  const next = LESSON_ORDER[LESSON_ORDER.indexOf(game.activeLesson) + 1];
  if (next) startLesson(next);
 });
 for (const id of LESSON_ORDER) {
  $(`[data-review="${id}"]`, app)?.addEventListener("click", () => startLesson(id));
 }
 $("#to-example")?.addEventListener("click",()=>go("example"));
 $("#back-coach")?.addEventListener("click",()=>go("coach"));
 $("#to-task")?.addEventListener("click",()=>{if(exampleRunIsCurrent()){state.sqlResult=null;go("task")}});
 $("#back-example")?.addEventListener("click",()=>go("example"));
 $("#to-note")?.addEventListener("click",()=>{if(taskRunIsCurrent())go("note")});
 $("#back-task")?.addEventListener("click",()=>go("task"));
 $("#restart")?.addEventListener("click",restartLesson);
 const editorEl=$("#sql-input",app) as HTMLTextAreaElement | null;
 editorEl?.addEventListener("input",()=>{
  const source=state.step==="example"?"example":state.step==="task"?"task":null;
  if (!source) return;
  state.editVersion++;
  if (source==="task") state.draft=editorEl.value;
  else {
   state.exampleDraft=editorEl.value;
   const explanation=$("#example-explanation",app);
   if (explanation) explanation.innerHTML=exampleTeachingMarkup();
  }
  if (state.sqlResult?.source===source && !state.sqlResult.stale) {
   state.sqlResult={...state.sqlResult,stale:true};
   updateRunAsStale(state.sqlResult);
  }
  persist();
 });
 editorEl?.addEventListener("keydown",e=>{
  if((e.metaKey||e.ctrlKey)&&e.key==="Enter")$("#run-query")?.click();
 });
 $("#run-query",app)?.addEventListener("click",()=>{void executeEditorQuery()});
 $("#restore-example")?.addEventListener("click",()=>{
  const lessonId=game.activeLesson;
  if (pendingLessons.has(lessonId)) return;
  state.editVersion++;
  state.exampleDraft=exampleSqlFor(lessonId);
  state.sqlResult=null;
  persist();
  render();
  $("#run-query",app)?.click();
 });
 app.querySelectorAll<HTMLButtonElement>("[data-hint]").forEach(button=>button.addEventListener("click",()=>{const index=Number(button.dataset.hint);if(index===state.hints){state.hints++;persist();render()}}));
 app.querySelectorAll<HTMLInputElement>('input[name="note"]').forEach(input=>input.addEventListener("change",()=>{
  const run = currentTaskRun(state);
  if (!run) return;
  const option=noteOptionsFor(game.activeLesson, run).find(note=>note.id===input.value);
  if (!option) return;
  state.noteTried=option.id;
  if (option.correct) {
   state.saved={sql:run.sql,note:option.text,result:run.result,verified:true};
   state.completedOnce = true;
   state.step="saved";
  }
  persist();
  render();
 }));
}
$(".brand")?.addEventListener("click", event => {
 event.preventDefault();
 showHome();
});
render();
