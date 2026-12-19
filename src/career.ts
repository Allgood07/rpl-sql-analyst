import { EXAMPLES, noteChoices, PRACTICE, taskQuestion, TITLES, type CareerTaskKind } from "./career-content";
import type { CareerCheck } from "./career-rules";
import { advanceRound, clubFixture, comparisonSeed, FIRST_PLAYED, newSeed, opponentOf, parseSeed, playedSlice, ROUND_COUNT, type Club, type Fixture, type SeasonPosition } from "./season";
import { isRunCurrent, runSql, type QueryResult } from "./sql-client";
import { cardHeader, editor, esc, renderQueryTable, restoreEditorFocus, rowsTable } from "./sql-ui";
import { clubEmblem } from "./club-emblem";
import { checkEvidence, derbyConclusions, derbyFacts, DERBY_STEPS, DERBY_TITLE, DISTINCT_EXAMPLE, DISTINCT_EXAMPLE_SQL, evidenceKey, evidenceRows } from "./derby";
import { accepted, caseArchive, caseRuns, currentEntry, findingArchive, replayUi, workContents, workEditor, workSchema, type CaseReplay, type CaseReview, type Finding, type WorkView } from "./career-work";
import { REPORT_TITLE, CLIENTS, ORDERS, REPORT_SAMPLE, type ReportReview } from "./missing-report";
import {footballSource, setShelf, openTable} from './data-shelf';
import { bindReport, interviewContents, reportArchive, reportContents, type InterviewView, type ReportView } from "./report-work";

type Mode = "learn" | "direct";
type CareerSeason = SeasonPosition & { id: string; mode: Mode; drafts: Record<string, string>; matchReviews: Record<number, string> };
type ClassicReview = { id: string; seasonId: string; seed: CareerSeason["seed"]; club: Club; round: number; kind: CareerTaskKind; check: CareerCheck; question: string; sql: string; result: QueryResult; note: string };
type Review = ClassicReview | CaseReview | Finding | ReportReview;
const workTitle = (review: Review) => review.kind === "missing-report" ? REPORT_TITLE : review.kind === "derby" ? DERBY_TITLE : review.kind === "finding" ? esc(review.title) : TITLES[review.kind];
const preMatch = (review: Review): review is (ClassicReview & {kind: "scout"}) | CaseReview | ReportReview => review.kind === "scout" || review.kind === "derby" || review.kind === "missing-report";
type Run = { sql: string; stale: boolean; result: QueryResult };
type Task = { kind: "task"; seasonId: string; round: number; check: CareerCheck; screen: "practice" | "example" | "note"; draft: string; demo: string; run: Run | null; demoRun: Run | null; version: number; pending: boolean; help: boolean; tried: number | null };
type Experiment = { label: string; result?: QueryResult };
type Screen = (Task | WorkView | ReportView | InterviewView | { kind: "setup" | "board" | "folder" } | { kind: "review"; review: Review; experiment?: Experiment } | { kind: "match"; round: number; experiment?: Experiment; replay?: CaseReplay }) & { saveIssue?: string };
type Save = { active: string | null; activeByClub?: Partial<Record<Club, string>>; seasons: CareerSeason[]; reviews: Review[] };

const SAVE_KEY = "rpl-analyst-career-v1";
const emptySave = (): Save => ({ active: null, seasons: [], reviews: [] });
function readSave(): Save {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw === null) return emptySave();
  const saved = JSON.parse(raw);
  if (!Array.isArray(saved?.seasons) || !Array.isArray(saved?.reviews)) throw new Error("Unreadable career save");
  return saved;
}
let model = emptySave();
let activeId: string | null = null;
let careerClub: Club;
const seasonById = (saved: Save, id: string | null) => saved.seasons.find(s => s.id === id);
const clubSeasons = () => model.seasons.filter(s => s.club === careerClub);
const activeSeason = () => clubSeasons().find(s => s.id === activeId);
function saveActive(saved: Save, season: CareerSeason) {
  saved.active = season.id;
  (saved.activeByClub ??= {})[season.club] = season.id;
}
let root: HTMLElement;
let view: Screen;
const isVisible = (screen: Screen) => view === screen && location.hash === "#career" && Boolean(root.querySelector(".career-page"));

function refreshModel() {
  try { model = readSave(); } catch { /* Keep the last readable view; a write will report the error. */ }
  if (!activeSeason()) {
    const seasons = clubSeasons();
    const preferred = model.activeByClub?.[careerClub] ?? model.active;
    activeId = (seasons.find(s => s.id === preferred) ?? seasons.at(-1))?.id ?? null;
  }
}

class SaveConflict extends Error {}
function currentSeason(saved: Save, id: string, round?: number) {
  const season = seasonById(saved, id);
  if (!season) throw new SaveConflict("Этот сезон больше недоступен. Обнови вкладку.");
  if (round !== undefined && season.played !== round) {
    throw new SaveConflict("В другой вкладке уже сыгран новый тур. Обнови вкладку. Если в редакторе есть новый текст, сначала скопируй его.");
  }
  return season;
}

function saveAlert(screen: Screen) {
  return `<p class="feedback error" role="alert" id="career-save-alert" ${screen.saveIssue ? "" : "hidden"}>${esc(screen.saveIssue ?? "")}</p>`;
}
function setSaveIssue(screen: Screen, message?: string) {
  screen.saveIssue = message;
  const alert = isVisible(screen) ? root.querySelector<HTMLElement>("#career-save-alert") : null;
  if (alert) { alert.hidden = !message; alert.textContent = message ?? ""; }
}
async function updateSave(screen: Screen, change: (saved: Save) => void) {
  try {
    // Serialize read/modify/write across tabs. Start from storage, never from a tab's view.
    await navigator.locks.request(SAVE_KEY, () => {
      const latest = readSave();
      change(latest);
      localStorage.setItem(SAVE_KEY, JSON.stringify(latest));
      model = latest;
    });
    // Refreshing the snapshot does not change this tab's selected club.
    if (screen.saveIssue) setSaveIssue(screen);
    return true;
  } catch (error) {
    setSaveIssue(screen, error instanceof SaveConflict ? error.message : "Не удалось сохранить изменение. Обнови вкладку; если в редакторе есть новый текст, сначала скопируй его.");
    return false;
  }
}
const pendingActions = new WeakSet<Screen>();
async function commitAction(screen: Screen, change: (saved: Save) => void, done: () => void) {
  if (pendingActions.has(screen)) return;
  pendingActions.add(screen);
  try {
    if (await updateSave(screen, change) && isVisible(screen)) done();
  } finally { pendingActions.delete(screen); }
}

export function mountCareer(element: HTMLElement, club: Club) {
  root = element;
  if (club !== careerClub) activeId = null;
  careerClub = club;
  refreshModel();
  view = { kind: activeSeason() ? "board" : "setup" };
  draw();
}

const button = (text: string, action: string, extra = "") => `<button class="button" data-action="${action}" ${extra}>${text}</button>`;
const small = (text: string, action: string, extra = "") => `<button class="button secondary small" data-action="${action}" ${extra}>${text}</button>`;
const careerTitle = (title: string, sub: string) => `<header class="career-title"><div class="eyebrow">КАРЬЕРА · ВЫМЫШЛЕННЫЙ СЕЗОН</div><h1 tabindex="-1">${title}</h1><p class="lead">${sub}</p></header>`;
const meta = (s: CareerSeason) => `Клуб: ${esc(s.club)} · Код сезона: <code>${esc(s.seed)}</code> · Сыграно туров: ${s.played} из ${ROUND_COUNT}`;

function clubsVs(match: Fixture) {
  return `<div class="club-versus"><div>${clubEmblem(match.home)} <b>${esc(match.home)}</b><small>дома</small></div><div>${clubEmblem(match.away)} <b>${esc(match.away)}</b><small>в гостях</small></div></div>`;
}
function navigate(next: Screen) {
  if (next.kind === "board" || next.kind === "folder") refreshModel();
  view = next;
  draw();
  root.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function setup(season?: CareerSeason) {
  return `${careerTitle("Новый сезон", `Команда «${esc(careerClub)}». Это учебный сезон, не реальный календарь.`)}
  <form class="panel career-form" id="season-form">
  <fieldset><legend>Как работать с SQL</legend><div class="career-actions"><label><input type="radio" name="mode" value="learn" ${season?.mode !== "direct" ? "checked" : ""}> Учу SQL</label><label><input type="radio" name="mode" value="direct" ${season?.mode === "direct" ? "checked" : ""}> Сразу к делу</label></div></fieldset>
  <label>Сыграно туров на старте <select name="starting"><option value="3">3 тура</option><option value="6">6 туров</option><option value="9">9 туров</option></select></label>
  <label class="seed-label" for="season-code">Код сезона (необязательно)</label><input id="season-code" name="seed" maxlength="19" placeholder="Например: v1-friend" aria-describedby="seed-help"><p class="side-note" id="seed-help">Оставь поле пустым для нового кода. Формат: v1- и до 16 латинских букв или цифр. Совпадение кода даёт один календарь и события для любого клуба.</p>
  <div class="feedback error" role="alert" id="seed-error" hidden></div><div class="career-actions"><button class="button" type="submit">Начать сезон</button>${season ? small("Отмена", "board", 'type="button"') : ""}</div></form>`;
}

function seasonPicker(season: CareerSeason) {
  if (clubSeasons().length < 2) return "";
  return `<label for="season-select">Мои сезоны</label><select id="season-select">${clubSeasons().map(s => `<option value="${s.id}" ${s === season ? "selected" : ""}>${esc(s.club)} · ${esc(s.seed)} · сыграно ${s.played}</option>`).join("")}</select>`;
}
function roundReview(s: CareerSeason, round: number) {
  return model.reviews.filter(preMatch).find(r => r.id === s.matchReviews[round]);
}
function preMatchReview(s: CareerSeason, kind: "scout" | "derby" | "missing-report") {
  return [...model.reviews].reverse().find(r => r.seasonId === s.id && r.kind === kind && r.round === s.played);
}
function calendar(s: CareerSeason) {
  const scores = new Map(playedSlice(s.seed, s.played).matches.map(row => [row[0], row]));
  return `<details class="panel career-details"><summary>Календарь клуба</summary><ol class="fixture-list">${Array.from({ length: ROUND_COUNT }, (_, i) => {
    const round = i + 1;
    const fixture = clubFixture(s, round)!;
    const score = scores.get(fixture.id);
    return `<li>Тур ${round} · ${esc(fixture.home)} — ${esc(fixture.away)} · ${score ? `${score[4]}:${score[5]}` : "ещё не сыгран"}</li>`;
  }).join("")}</ol></details>`;
}
function board(s: CareerSeason) {
  const next = clubFixture(s, s.played + 1);
  const scouting = preMatchReview(s, "scout");
  const completedCase = preMatchReview(s, "derby");
  const audit = preMatchReview(s, "missing-report");
  return `${careerTitle("Календарь клуба", meta(s))}<div class="career-toolbar panel">${seasonPicker(s)}${small("Новый сезон", "setup")}${small("Папка аналитика", "folder")}${s.matchReviews[s.played] ? small("Последний матч", "last") : ""}</div>
  <section class="panel next-fixture">${cardHeader(next ? `Следующий матч · тур ${next.round}` : "Сезон завершён", next ? "Тур — один игровой день: каждый клуб играет один матч. Хозяева играют дома, гости — на выезде." : "Можно продолжить работу с данными или начать другой сезон, не удаляя эту работу.")}${next ? clubsVs(next) : ""}</section>
  <div class="portal-grid"><section class="panel">${cardHeader(TITLES.away, "Сравни гостевую результативность команд по сыгранным матчам.")}${button("Сравнить команды", "away")}</section>
  <section class="panel">${cardHeader(TITLES.scout, next ? `Штаб «${esc(s.club)}» ждёт записку о сопернике «${esc(opponentOf(next, s.club))}». После неё можно сыграть тур.` : "Больше нет будущих матчей в этом сезоне.")}${next ? `<div class="career-actions">${button("Изучить соперника", "scout")}${scouting ? small("Предматчевая записка", "latest-review", `data-id="${scouting.id}"`) : ""}</div>` : ""}</section></div>
  <div class="portal-grid"><section class="panel">${cardHeader(DERBY_TITLE, next ? "Перед ближайшим матчем проверь слух о сопернике и приложи результаты двух запросов к записке." : "В этом сезоне больше нет несыгранных матчей.")}${next ? (completedCase ? button("Открыть дело", "latest-review", `data-id="${completedCase.id}"`) : button("Открыть дело", "derby")) : ""}</section>
  <section class="panel">${cardHeader("Свободный кабинет аналитика", "Задай свой вопрос к сыгранным матчам и сохрани находку без проверки по эталону.")}${button("Свободный кабинет", "lab")}</section></div>
  <section class="panel">${cardHeader(REPORT_TITLE, next ? "Проверь гостевой отчёт стажёра перед ближайшей встречей." : "В этом сезоне больше нет несыгранных матчей.")}${next ? (audit ? button("Открыть сравнение отчётов", "latest-review", `data-id="${audit.id}"`) : button("Открыть аудит отчёта", "report")) : ""}</section>${calendar(s)}`;
}

function startTask(s: CareerSeason, kind: CareerTaskKind) {
  const next = clubFixture(s, s.played + 1);
  if (kind === "scout" && !next) return;
  const check: CareerCheck = kind === "away" ? { kind } : { kind, opponent: opponentOf(next!, s.club) };
  navigate({ kind: "task", seasonId: s.id, round: s.played, check, screen: s.mode === "learn" ? "example" : "practice",
    draft: s.drafts[`${s.played}:${kind}`] ?? "", demo: EXAMPLES[kind].sql, demoRun: null, run: null, version: 0, pending: false, help: s.mode === "learn", tried: null });
}

function schema(check: CareerCheck) {
  return `<section class="panel schema">${cardHeader("Схема SQLite", "База показывает только сыгранные туры.")}${small('Посмотреть строки matches','browse-matches')}
  <p><b>matches</b> — один матч на строку. <code>match_id</code> — ID, <code>round_no</code> — тур, <code>home_team</code> / <code>away_team</code> — хозяева / гости, <code>home_goals</code> / <code>away_goals</code> — их голы.</p>
  ${check.kind === "scout" ? `<p><b>goal_events</b> — один гол на строку. <code>match_id</code> связывает гол с матчем, <code>scoring_team</code> — кто забил, <code>minute</code> — минута. Перерыв делит матч на таймы: 1–45 и 46–90.</p>` : ""}</section>`;
}
function actualResult(result?: QueryResult, title?: string) {
  if (!result) return "";
  return `${renderQueryTable(result, title, false)}<p class="feedback ${!result.ok ? "error" : result.correct ? "success" : "info"}" role="status">${esc(result.message)}${result.truncated ? " Показаны только первые 100 строк." : ""}</p>`;
}
function editorResult(run: Run | null) {
  if (!run) return undefined;
  return run.stale ? { ...run.result, correct: false, message: "Запрос изменился. Этот результат относится к предыдущему тексту; запусти заново." } : run.result;
}
function taskUi(task: Task, s: CareerSeason) {
  const example = EXAMPLES[task.check.kind];
  const teaching = task.demo === example.sql;
  const current = isRunCurrent(task.run, task.draft) && !task.pending;
  const question = `<section class="coach"><div class="coach-head"><div>${clubEmblem(s.club)}</div><div><b>Штаб команды «${esc(s.club)}»</b><small>СЫГРАНО ТУРОВ: ${task.round}</small></div></div><blockquote>${esc(taskQuestion(task.check))}</blockquote></section>`;
  let main: string;
  if (task.screen === "note" && current && task.run) {
    const choices = noteChoices(task.check, task.run.result);
    main = `<section class="panel">${cardHeader("Записка штабу", "Выбери утверждение, которое подтверждает твоя таблица. Это не прогноз следующего матча.")}${renderQueryTable(task.run.result, "РЕЗУЛЬТАТ ТВОЕГО ЗАПРОСА", false)}<fieldset class="choice-list"><legend>Какой вывод отправим?</legend>${choices.map((option, i) => `<label class="choice"><input type="radio" name="career-note" value="${i}" ${task.tried === i ? "checked" : ""}><span>${esc(option.text)}</span></label>`).join("")}</fieldset>${task.tried !== null ? '<p class="feedback error" role="alert">Таблица не подтверждает этот вывод. Сверь строки ещё раз.</p>' : ""}<div class="career-actions">${small("К моему запросу", "practice")}</div></section>`;
  } else if (task.screen === "example") {
    main = `<section class="panel">${cardHeader("Разобранный пример", example.question)}<p>${esc(teaching ? example.explanation : "Песочница: здесь исполняется твой текст на тренировочной базе. Для разбора верни исходный пример.")}</p><details><summary>Посмотреть исходные строки примера</summary><h3>matches</h3><div class="result">${rowsTable(["match_id", "round_no", "home_team", "away_team", "home_goals", "away_goals"], PRACTICE.matches)}</div>${task.check.kind === "scout" ? `<h3>goal_events</h3><div class="result">${rowsTable(["event_id", "match_id", "scoring_team", "minute"], PRACTICE.goals.map(g => [g[0], g[1], g[3], g[6]]))}</div>` : ""}</details></section>
    ${editor(task.demo, "Запустить пример", actualResult(editorResult(task.demoRun)))}
    ${teaching && task.demoRun?.result.ok && !task.demoRun.stale ? `<p class="feedback success">${esc(example.result)}</p>` : ""}<div class="career-actions">${small("Вернуть исходный пример", "restore")}${button("К моему заданию", "practice")}</div>`;
  } else {
    main = `${editor(task.draft, "Запустить запрос", actualResult(editorResult(task.run)))}<div class="career-actions" id="career-task-actions">${current ? button("Выбрать записку", "note") : ""}${small("Снова посмотреть пример", "example")}${small(task.help ? "Скрыть помощь" : "Открыть помощь", "help")}</div>
    ${task.help ? `<section class="panel">${cardHeader("Подсказки", "Открываются без штрафов.")}<ul>${example.hints.map(hint => `<li>${esc(hint)}</li>`).join("")}</ul>${small("Разобрать пример", "example")}</section>` : ""}`;
  }
  return `${careerTitle(TITLES[task.check.kind], meta(s))}<div class="mission-layout career-layout"><div class="main-column">${question}${main}${saveAlert(task)}</div><aside class="side-column">${schema(task.check)}${small("К календарю клуба", "board")}</aside></div>`;
}

function runEditor(task: Task, s: CareerSeason) {
  if (task.pending) return;
  const field = root.querySelector<HTMLTextAreaElement>("#sql-input")!;
  const sql = field.value;
  const demo = task.screen === "example";
  const version = task.version;
  task.pending = true;
  const runButton = root.querySelector<HTMLButtonElement>("#run-query")!;
  runButton.setAttribute("aria-disabled", "true");
  runButton.textContent = "Выполняю…";
  root.querySelector('[data-action="note"]')?.remove();
  void runSql(sql, demo ? { slice: PRACTICE } : { slice: playedSlice(s.seed, task.round), check: task.check }).then(result => {
    const run = { sql, stale: task.version !== version, result };
    if (demo) task.demoRun = run;
    else task.run = run;
    task.pending = false;
    if (!isVisible(task)) return;
    const active = document.activeElement;
    draw();
    restoreEditorFocus(root, active);
  });
}

function saveNote(task: Task, s: CareerSeason, index: number) {
  const run = task.run;
  if (!run || task.pending || !isRunCurrent(run, task.draft)) return;
  const selected = noteChoices(task.check, run.result)[index];
  if (!selected?.correct) { task.tried = index; draw(); return; }
  const review: ClassicReview = { id: crypto.randomUUID(), seasonId: task.seasonId, seed: s.seed, club: s.club, round: task.round,
    kind: task.check.kind, check: task.check, question: taskQuestion(task.check), sql: run.sql, result: run.result, note: selected.text };
  void commitAction(task, saved => {
    currentSeason(saved, task.seasonId, task.round);
    saved.reviews.push(review);
  }, () => navigate({ kind: "review", review }));
}

function reviewContents(review: ClassicReview) {
  return `<section class="panel review-body">${cardHeader("Сохранённый разбор", `${esc(review.club)} · ${esc(review.seed)} · после тура ${review.round}`)}<p class="review-question">${esc(review.question)}</p><h3>Записка штабу</h3><div class="coach-answer">${esc(review.note)}</div><h3>Сохранённый SQL</h3><pre aria-label="Сохранённый SQL-запрос">${esc(review.sql)}</pre>${renderQueryTable(review.result, "СОХРАНЁННЫЙ РЕЗУЛЬТАТ", false)}</section>`;
}
function comparison(review: ClassicReview, experiment: Experiment, showOriginal: boolean) {
  const result = experiment.result;
  const note = showOriginal && result?.correct ? noteChoices(review.check, result).find(option => option.correct)?.text : undefined;
  return `<section class="panel">${cardHeader(esc(experiment.label), "Тот же SQL без правок: сохраняются и фильтры, и названия команд. Числа могут совпасть; исходная записка не меняется.")}${result ? `<div class="portal-grid compare-grid">${showOriginal ? renderQueryTable(review.result, `ДО · ТУР ${review.round}`, false) : renderQueryTable(review.result, `${review.seed} · ТУР ${review.round}`, false)}<div>${actualResult(result, experiment.label)}</div></div>${note ? `<p class="coach-answer"><b>Что говорят данные теперь:</b> ${esc(note)}</p>` : ""}` : "<p role=\"status\">Выполняю запрос SQLite…</p>"}</section>`;
}
function reviewUi(screen: Extract<Screen, { kind: "review" }>, s: CareerSeason | undefined) {
  const r = screen.review;
  const canPlay = s?.id === r.seasonId && preMatch(r) && s.played === r.round && s.played < ROUND_COUNT;
  const classic = r.kind === "away" || r.kind === "scout";
  const contents = r.kind === "missing-report" ? reportArchive(r) : r.kind === "derby" ? caseArchive(r) : r.kind === "finding" ? findingArchive(r) : reviewContents(r);
  return `${careerTitle(workTitle(r), r.kind === "finding" ? "Находка сохранена в папке аналитика." : "Записка сохранена в папке аналитика.")}${contents}<div class="career-toolbar panel">${canPlay ? button("Сыграть тур", "play") : ""}${r.kind === "missing-report" ? small("Попробовать без футбола", "interview") : ""}${classic ? small("Проверить мой запрос на другом сезоне", "compare") : ""}${small("Папка аналитика", "folder")}${small("К календарю клуба", "board")}</div>
  ${classic && screen.experiment ? comparison(r, screen.experiment, false) : ""}`;
}
function folder() {
  return `${careerTitle("Папка аналитика", `Работы клуба «${esc(careerClub)}» по всем его сезонам. Записка закреплена за тем срезом, на котором была сделана.`)}${model.reviews.filter(r => r.club === careerClub).reverse().map(r => `<section class="panel review-entry">${cardHeader(workTitle(r), `${esc(r.club)} · ${esc(r.seed)} · после тура ${r.round}${r.kind === "finding" ? " · Авторское наблюдение" : ""}`)}${button(r.kind === "finding" ? "Открыть находку" : "Открыть разбор", "latest-review", `data-id="${r.id}"`)}</section>`).join("") || '<p>Здесь появятся отправленные записки.</p>'}<div class="career-actions">${small("К календарю клуба", "board")}</div>`;
}

function play(s: CareerSeason, screen: Extract<Screen, { kind: "review" }>) {
  const { review } = screen;
  if (s.id !== review.seasonId || !preMatch(review)) return;
  void commitAction(screen, saved => {
    const season = currentSeason(saved, review.seasonId, review.round);
    const next = advanceRound(season, review.round);
    if (next === null || !saved.reviews.some(r => r.id === review.id)) {
      throw new SaveConflict("Нельзя сыграть этот тур с текущей запиской. Обнови вкладку.");
    }
    season.played = next;
    season.matchReviews[next] = review.id;
  }, () => navigate({ kind: "match", round: review.round + 1 }));
}
function matchUi(screen: Extract<Screen, {kind: "match"}>, s: CareerSeason) {
  const fixture = clubFixture(s, screen.round)!;
  const slice = playedSlice(s.seed, s.played);
  const match = slice.matches.find(row => row[0] === fixture.id)!;
  const goals = slice.goals.filter(row => row[1] === fixture.id);
  const before = roundReview(s, screen.round);
  return `${careerTitle(`Тур ${screen.round} сыгран`, `${esc(s.club)} · ${esc(s.seed)}`)}<div class="portal-grid"><section class="panel match-summary">${clubsVs(fixture)}<h2>Счёт: ${match[4]}:${match[5]}</h2><h3>Голы матча</h3>${goals.length ? `<ol>${goals.map(g => `<li>${g[6]}′ · ${esc(g[3])}</li>`).join("")}</ol>` : "<p>Голов не было.</p>"}</section>
  <section class="panel">${cardHeader("Перед матчем", "Историческая статистика не обещает результат следующей игры.")}${before ? `<p class="coach-answer">${esc(before.note)}</p><div class="career-actions">${small("Открыть предматчевый разбор", "latest-review", `data-id="${before.id}"`)}${before.kind !== "missing-report" ? button(before.kind === "derby" ? "Повторить анализ после тура" : "Повторить запрос после тура", "recheck") : ""}</div>` : "<p>Записка к этому туру не найдена.</p>"}</section></div>
  ${before?.kind === "derby" && screen.replay ? replayUi(screen.replay, screen.round) : before?.kind === "scout" && screen.experiment ? comparison(before, screen.experiment, true) : ""}<div class="career-actions">${small("К календарю клуба", "board")}${small("Папка аналитика", "folder")}</div>`;
}
function compare(screen: Extract<Screen, {kind: "review" | "match"}>, review: ClassicReview, seed: CareerSeason["seed"], round: number, label: string) {
  if (screen.experiment && !screen.experiment.result) return;
  const experiment: Experiment = { label };
  screen.experiment = experiment;
  draw();
  const slice = playedSlice(seed, round);
  void runSql(review.sql, screen.kind === "match" ? { slice, check: review.check } : { slice }).then(result => {
    experiment.result = result;
    if (!isVisible(screen)) return;
    draw();
  });
}

const FREE_TITLE = "Свободный кабинет аналитика";

function startWork(s: CareerSeason, mode: "lab" | "derby") {
  const context = { kind: "work" as const, seasonId: s.id, round: s.played, help: s.mode === "learn" };
  if (mode === "lab") {
    navigate({ ...context, mode, entry: workEditor(s.drafts[`${s.played}:lab`]), title: "", note: "" });
    return;
  }
  const fixture = clubFixture(s, s.played + 1);
  if (!fixture) return;
  const opponent = opponentOf(fixture, s.club);
  const { played } = derbyFacts(playedSlice(s.seed, s.played), opponent);
  navigate({ ...context, mode, opponent, played, screen: "halves", choice: "", picked: new Set(),
    entries: { halves: workEditor(s.drafts[`${s.played}:derby:halves`]), matches: workEditor(s.drafts[`${s.played}:derby:matches`]) } });
}

function workUi(work: WorkView, s: CareerSeason) {
  return `${careerTitle(work.mode === "lab" ? FREE_TITLE : DERBY_TITLE, `${esc(s.club)} · ${esc(s.seed)} · срез после тура ${work.round}`)}<div class="mission-layout"><div class="main-column">${workContents(work)}</div><aside class="side-column">${workSchema}${small("К календарю клуба", "board")}${small("Папка аналитика", "folder")}</aside></div>`;
}

function clearProof(work: WorkView) {
  work.issue = undefined;
  if (work.mode === "derby") { work.picked.clear(); work.choice = ""; }
}

function saveDraft(screen: Screen, seasonId: string, round: number | undefined, key: string, previous: string, draft: string) {
  void updateSave(screen, saved => {
    const season = currentSeason(saved, seasonId, round);
    const stored = season.drafts[key] ?? "";
    if (stored !== previous && stored !== draft) {
      throw new SaveConflict("Этот черновик изменился в другой вкладке. Скопируй свой текст и обнови вкладку.");
    }
    season.drafts[key] = draft;
  });
}

function bindWork(work: WorkView, s: CareerSeason) {
  const entry = currentEntry(work);
  const field = root.querySelector<HTMLTextAreaElement>("#sql-input");
  const pending = () => work.mode === "lab" ? work.entry.pending : DERBY_STEPS.some(step => work.entries[step].pending);
  const workAction = (action: string) => root.querySelector<HTMLElement>(`[data-work="${action}"]`);
  const showIssue = (message: string) => {
    work.issue = message;
    const alert = root.querySelector<HTMLElement>("#work-issue");
    if (alert) { alert.hidden = false; alert.textContent = message; alert.focus(); }
  };
  const invalidate = () => {
    clearProof(work);
    const alert = root.querySelector<HTMLElement>("#work-issue");
    if (alert) alert.hidden = true;
    if (entry) entry.run = null;
    root.querySelector("#work-next [data-work=evidence], #work-next [data-work=matches]")?.remove();
    const submit = root.querySelector<HTMLButtonElement>("#finding-form button[type=submit]");
    if (submit) submit.disabled = true;
  };
  field?.addEventListener("input", () => {
    if (!entry) return;
    const previous = entry.sql;
    entry.sql = field.value;
    entry.version++;
    invalidate();
    const feedback = root.querySelector<HTMLElement>(".editor + .result + .feedback, .editor + .feedback");
    if (feedback) { feedback.className = "feedback info"; feedback.textContent = "Текст изменился. Запусти запрос заново, чтобы сохранить его результат."; }
    const key = work.mode === "lab" ? "lab" : `derby:${work.screen}`;
    saveDraft(work, work.seasonId, work.round, `${work.round}:${key}`, previous, entry.sql);
  });
  function execute() {
    if (!entry || entry.pending || !field) return;
    invalidate();
    const { value: sql } = field;
    const version = entry.version;
    entry.pending = true;
    const runButton = root.querySelector<HTMLButtonElement>("#run-query");
    runButton?.setAttribute("aria-disabled", "true");
    if (runButton) runButton.textContent = "Выполняю…";
    const slice = playedSlice(s.seed, work.round);
    const target = work.mode === "derby" && work.screen !== "evidence"
      ? { slice, check: { kind: "derby", opponent: work.opponent, step: work.screen } as const } : { slice };
    void runSql(sql, target).then(result => {
      if (entry.version === version) entry.run = { id: crypto.randomUUID(), sql, result };
      entry.pending = false;
      if (!isVisible(work)) return;
      const focused = document.activeElement;
      draw();
      restoreEditorFocus(root, focused);
    });
  }
  field?.addEventListener("keydown", e => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") execute(); });
  root.querySelector("#run-query")?.addEventListener("click", execute);
  if (pending()) root.querySelector("#run-query")?.setAttribute("aria-disabled", "true");
  if (work.mode === "lab") {
    const form = root.querySelector<HTMLFormElement>("#finding-form");
    form?.addEventListener("input", () => {
      const data = new FormData(form);
      work.title = String(data.get("title"));
      work.note = String(data.get("note"));
    });
    form?.addEventListener("submit", event => {
      event.preventDefault();
      const run = accepted(work.entry, false);
      if (!run) return showIssue("Запусти текущий текст, чтобы сохранить его таблицу.");
      const title = work.title.trim(), note = work.note.trim();
      if (!title || !note) return showIssue("Добавь название и короткую заметку.");
      const review: Finding = { kind: "finding", id: crypto.randomUUID(), seasonId: s.id, seed: s.seed, club: s.club, round: work.round, title, note, run };
      void commitAction(work, saved => {
        currentSeason(saved, work.seasonId, work.round);
        saved.reviews.push(review);
      }, () => navigate({ kind: "review", review }));
    });
    return;
  }
  workAction("help")?.addEventListener("click", () => { work.help = !work.help; draw(); workAction("help")?.focus(); });
  workAction("demo")?.addEventListener("click", () => {
    if (work.demoPending) return;
    work.demoPending = true;
    const control = workAction("demo");
    if (control) control.textContent = "Выполняю пример…";
    void runSql(DISTINCT_EXAMPLE_SQL, { slice: DISTINCT_EXAMPLE }).then(result => {
      work.demoPending = false;
      work.demo = result;
      if (isVisible(work) && work.screen === "matches") { draw(); workAction("demo")?.focus(); }
    });
  });
  for (const step of [...DERBY_STEPS, "evidence"] as const) workAction(step)?.addEventListener("click", () => {
    if (pending()) return;
    if (step === "matches" && !accepted(work.entries.halves)) return;
    if (step === "evidence" && !caseRuns(work)) return;
    work.screen = step;
    work.issue = undefined;
    navigate(work);
  });
  const form = root.querySelector<HTMLFormElement>("#derby-memo");
  form?.addEventListener("change", () => {
    const data = new FormData(form);
    work.choice = String(data.get("conclusion") ?? "");
    work.picked = new Set(data.getAll("proof").map(String));
  });
  form?.querySelectorAll<HTMLTableRowElement>("[data-proof-row]").forEach(row => row.addEventListener("click", event => {
    if (!(event.target instanceof HTMLInputElement)) row.querySelector<HTMLInputElement>("input")?.click();
  }));
  form?.addEventListener("submit", event => {
    event.preventDefault();
    const runs = caseRuns(work);
    if (!runs) return showIssue("Сначала заново запусти изменившиеся запросы.");
    const evidence = DERBY_STEPS.flatMap(step => evidenceRows(runs[step])).filter(row => work.picked.has(evidenceKey(row)));
    const feedback = !work.choice ? "Выбери вывод для штаба." : checkEvidence(work.choice, runs, evidence);
    if (feedback) return showIssue(feedback);
    const note = derbyConclusions(runs, work.played).find(option => option.id === work.choice)!.text;
    const review: CaseReview = { kind: "derby", id: crypto.randomUUID(), seasonId: s.id, seed: s.seed, club: s.club, round: work.round,
      opponent: work.opponent, played: work.played, runs, evidence, note };
    void commitAction(work, saved => {
      currentSeason(saved, work.seasonId, work.round);
      saved.reviews.push(review);
    }, () => navigate({ kind: "review", review }));
  });
}

function replayCase(screen: Extract<Screen, { kind: "match" }>, review: CaseReview, season: CareerSeason) {
  if (screen.replay && DERBY_STEPS.some(step => !screen.replay?.[step])) return;
  const replay: CaseReplay = {};
  screen.replay = replay;
  const slice = playedSlice(season.seed, screen.round);
  draw();
  void Promise.all(DERBY_STEPS.map(async step => { replay[step] = await runSql(review.runs[step].sql, { slice }); })).then(() => {
    if (isVisible(screen)) draw();
  });
}

function startReport(s: CareerSeason) {
  const fixture = clubFixture(s, s.played + 1);
  if (!fixture) return;
  navigate({ kind: "report", opponent: opponentOf(fixture, s.club), round: s.played, learn: s.mode === "learn", stage: "inspect",
    draft: workEditor(s.drafts[`${s.played}:missing-report`]), reading: false, diagnosis: "", attempted: false, help: false });
}

function reportUi(screen: ReportView, s: CareerSeason) {
  return `${careerTitle(REPORT_TITLE, meta(s))}<div class="main-column">${reportContents(screen)}<div class="career-actions">${small("К календарю клуба", "board")}</div></div>`;
}

const interviewDraftKey = (review: ReportReview) => `interview:${review.id}`;

function startInterview(review: ReportReview) {
  refreshModel();
  const text = seasonById(model, review.seasonId)?.drafts[interviewDraftKey(review)];
  navigate({ kind: "interview", review, draft: workEditor(text), tried: false });
}

function interviewUi(screen: InterviewView) {
  return `${careerTitle("Попробовать без футбола", "Необязательный вопрос для собеседования")}<div class="main-column">${interviewContents(screen)}<div>${small("К сохранённому делу", "back-report")}</div></div>`;
}

function attachReport(screen: ReportView | InterviewView, season: CareerSeason) {
  bindReport(root, screen, {
    visible: () => isVisible(screen),
    draw,
    draft: (previous, next) => {
      if (screen.kind === "report") saveDraft(screen, season.id, screen.round, `${screen.round}:missing-report`, previous, next);
      // Unlike a live football case, the archived exercise remains editable after advancing the round.
      else saveDraft(screen, screen.review.seasonId, undefined, interviewDraftKey(screen.review), previous, next);
    },
    submit: data => {
      if (screen.kind !== "report") return;
      const review: ReportReview = { ...data, kind: "missing-report", id: crypto.randomUUID(), seasonId: season.id, club: season.club,
        seed: season.seed, round: screen.round, opponent: screen.opponent };
      void commitAction(screen, saved => {
        currentSeason(saved, season.id, screen.round);
        saved.reviews.push(review);
      }, () => navigate({ kind: "review", review }));
    },
  }, screen.kind === "report" ? playedSlice(season.seed, screen.round) : undefined);
}

function draw() {
  const s = activeSeason();
  const screen = view;
  if (!s && screen.kind !== "setup") { navigate({ kind: "setup" }); return; }
  if(screen.kind==='interview') setShelf({label:'Собеседование · отдельная база',tables:[{name:'clients',columns:['client_id','name'],rows:CLIENTS},{name:'orders',columns:['order_id','client_id'],rows:ORDERS}]});
  else if(s){
    const snap=screen.kind==='review'?screen.review:s;
    const round=screen.kind==='review'?screen.review.round:'round' in screen?screen.round:s.played;
    const live=footballSource(`Сезон ${snap.seed} · после тура ${round}`,playedSlice(snap.seed,round));
    if(screen.kind==='task'&&screen.screen==='example')setShelf(footballSource('Пример · тренировочные матчи',PRACTICE),live);
    else if(screen.kind==='work'&&screen.mode==='derby'&&screen.help)setShelf(live,footballSource('Пример · голы «Маяка»',DISTINCT_EXAMPLE));
    else if(screen.kind==='report'&&screen.help)setShelf(live,footballSource('Пример · выезды «Маяка»',REPORT_SAMPLE));
    else setShelf(live);
  }else setShelf();
  const html = screen.kind === "setup" ? setup(s) : screen.kind === "board" ? board(s!) : screen.kind === "folder" ? folder()
    : screen.kind === "task" ? taskUi(screen, s!) : screen.kind === "work" ? workUi(screen, s!) : screen.kind === "report" ? reportUi(screen, s!)
    : screen.kind === "interview" ? interviewUi(screen) : screen.kind === "review" ? reviewUi(screen, s) : screen.kind === "match" ? matchUi(screen, s!) : "";
  root.innerHTML = `<div class="career-page"><nav class="career-nav" aria-label="Разделы игры"><a href="#home">На главную</a> <a href="#academy">Академия</a></nav>${screen.kind === "task" ? "" : saveAlert(screen)}${html}</div>`;
  for (const el of root.querySelectorAll<HTMLButtonElement>("[data-action]")) el.addEventListener("click", () => {
    if (view !== screen) return;
    const action = el.dataset.action;
    if (action === "board" || action === "folder" || action === "setup") { navigate({ kind: action }); return; }
    if (!s) return;
    if(action==='browse-matches'){openTable('matches');return;}
    if (action === "away" || action === "scout") startTask(s, action);
    else if (action === "derby" || action === "lab") startWork(s, action);
    else if (action === "report") startReport(s);
    else if (action === "interview" && screen.kind === "review" && screen.review.kind === "missing-report") startInterview(screen.review);
    else if (action === "back-report" && screen.kind === "interview") navigate({ kind: "review", review: screen.review });
    else if (action === "last") navigate({ kind: "match", round: s.played });
    else if (action === "latest-review") {
      const review = model.reviews.find(review => review.id === el.dataset.id);
      if (review?.club === careerClub) navigate({ kind: "review", review });
    } else if (screen.kind === "review" && action === "play") play(s, screen);
    else if (screen.kind === "review" && action === "compare" && (screen.review.kind === "away" || screen.review.kind === "scout")) {
      const seed = comparisonSeed(screen.review.seed);
      compare(screen, screen.review, seed, screen.review.round, `Другой сезон: ${seed} · тур ${screen.review.round}`);
    } else if (screen.kind === "match" && action === "recheck") {
      const review = roundReview(s, screen.round);
      if (review?.kind === "derby") replayCase(screen, review, s);
      else if (review?.kind === "scout") compare(screen, review, s.seed, screen.round, `После тура ${screen.round}`);
    } else if (screen.kind === "task") {
      if (action === "help") { screen.help = !screen.help; draw(); root.querySelector<HTMLElement>('[data-action="help"]')?.focus(); }
      else if (action === "restore" && !screen.pending) { screen.demo = EXAMPLES[screen.check.kind].sql; screen.demoRun = null; draw(); runEditor(screen, s); }
      else if (action === "practice" || action === "example" || action === "note") {
        if (screen.pending || (action === "note" && !isRunCurrent(screen.run, screen.draft))) return;
        screen.screen = action;
        navigate(screen);
      }
    }
  });
  const form = root.querySelector<HTMLFormElement>("#season-form");
  form?.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    const club = careerClub;
    const entered = String(data.get("seed") ?? "").trim();
    const requested = entered ? parseSeed(entered) : null;
    if (entered && !requested) {
      const alert = root.querySelector<HTMLElement>("#seed-error")!;
      alert.hidden = false;
      alert.textContent = "Код не распознан. Пример формата: v1-friend.";
      root.querySelector<HTMLElement>("#season-code")?.focus();
      return;
    }
    const id = crypto.randomUUID();
    void commitAction(screen, saved => {
      let seed = requested ?? newSeed();
      if (!requested) while (saved.seasons.some(s => s.seed === seed)) seed = newSeed();
      const season: CareerSeason = { id, club, seed, mode: data.get("mode") === "direct" ? "direct" : "learn", played: [3,6,9].includes(Number(data.get('starting')))?Number(data.get('starting')):FIRST_PLAYED, drafts: {}, matchReviews: {} };
      saved.seasons.push(season);
      saveActive(saved, season);
    }, () => { activeId = id; navigate({ kind: "board" }); });
  });
  root.querySelector<HTMLSelectElement>("#season-select")?.addEventListener("change", event => {
    const id = (event.target as HTMLSelectElement).value;
    void commitAction(screen, saved => {
      saveActive(saved, currentSeason(saved, id));
    }, () => { activeId = id; navigate({ kind: "board" }); });
  });
  if (screen.kind === "work" && s) bindWork(screen, s);
  if ((screen.kind === "report" || screen.kind === "interview") && s) attachReport(screen, s);
  if (screen.kind !== "task" || !s) return;
  const field = root.querySelector<HTMLTextAreaElement>("#sql-input");
  field?.addEventListener("input", () => {
    screen.version++;
    if (screen.screen === "example") {
      screen.demo = field.value;
      if (screen.demoRun) screen.demoRun.stale = true;
      const teaching = root.querySelector(".career-layout .main-column > .panel p");
      if (teaching) teaching.textContent = field.value === EXAMPLES[screen.check.kind].sql ? EXAMPLES[screen.check.kind].explanation : "Песочница: запусти свой текст на тренировочной базе.";
      root.querySelector(".career-layout .main-column > p.feedback.success")?.remove();
    } else {
      const previous = screen.draft;
      const draft = screen.draft = field.value;
      if (screen.run) screen.run.stale = true;
      const key = `${screen.round}:${screen.check.kind}`;
      saveDraft(screen, screen.seasonId, screen.round, key, previous, draft);
      root.querySelector('[data-action="note"]')?.remove();
    }
    const feedback = root.querySelector(".editor + .result + p.feedback, .editor + p.feedback");
    if (feedback) { feedback.className = "feedback info"; feedback.textContent = "Запрос изменился. Запусти его заново."; }
  });
  field?.addEventListener("keydown", event => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") runEditor(screen, s); });
  root.querySelector<HTMLButtonElement>("#run-query")?.addEventListener("click", () => runEditor(screen, s));
  root.querySelectorAll<HTMLInputElement>('input[name="career-note"]').forEach(input => input.addEventListener("change", () => saveNote(screen, s, Number(input.value))));
}
