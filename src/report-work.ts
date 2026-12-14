import type { Cell } from "./career-rules";
import type { EvidenceRun } from "./derby";
import { resultPanel, type WorkEditor } from "./career-work";
import { CLIENTS, compareReports, internSql, NOTE_TEXT, ORDERS, REPORT_QUESTION, REPORT_SAMPLE, SAMPLE_LEFT, SAMPLE_WHERE, type ReportDiff, type ReportReview } from "./missing-report";
import type { Club, SqlSlice } from "./season";
import { runSql, type QueryResult } from "./sql-client";
import { cardHeader, editor, esc, renderQueryTable, restoreEditorFocus, rowsTable } from "./sql-ui";

export type ReportView = { kind: "report"; opponent: Club; round: number; draft: WorkEditor; stage: "inspect" | "fix" | "compare";
  learn: boolean; intern?: EvidenceRun; reading: boolean; diagnosis: string; attempted: boolean; help: boolean;
  sample?: QueryResult[]; samplePending?: boolean; issue?: string };
export type InterviewView = { kind: "interview"; review: ReportReview; draft: WorkEditor; tried: boolean };

type ReportSubmission = Pick<ReportReview, "intern" | "mine" | "diff" | "note" | "cited">;
const action = (name: string, key: string, secondary = false, disabled = false) => `<button class="button${secondary ? " secondary small" : ""}" type="button" data-report="${key}" ${disabled ? "disabled" : ""}>${name}</button>`;
const teaching = "События голов не содержат строк о матчах, в которых команда не забила. Чтобы проверить все выезды, нужен список встреч, независимый от наличия гола.";
const starter = (view: ReportView) => internSql(view.opponent);
const proofRow = (row: Cell[]) => `Матч ${esc(row[0])} · тур ${esc(row[1])} · ${esc(row[2])} · голы гостей: ${esc(row[3])}`;
const issue = (view: ReportView) => `<p role="alert" class="feedback error" id="report-issue" tabindex="-1" ${view.issue ? "" : "hidden"}>${esc(view.issue ?? "")}</p>`;

function comparisonPanel(a: QueryResult, b: QueryResult, diff: ReportDiff, training = false) {
  const id = training ? "training-report-comparison" : "report-comparison";
  const title = training ? "Тренировочное сравнение" : "Сравнение моего отчёта с отчётом стажёра";
  const mine = training ? "LEFT JOIN · тренировочный отчёт" : "Мой отчёт";
  const summary = diff.verdict === "refuted" ? "Полный отчёт опровергает вывод: был выезд без голов."
    : diff.verdict === "confirmed" ? "Отчёты совпали. Вывод подтвердился после сверки с полным календарём, но один отчёт по голам не мог его доказать."
    : "Сыгранных выездов пока нет. Пустой календарь не говорит, как соперник забивает в гостях.";
  return `<section class="panel" id="${id}">${cardHeader(title, "Сопоставляем встречи по ID, а не по номеру строки.")}
  <div class="portal-grid evidence-grid"><div>${renderQueryTable(a, "Отчёт стажёра")}</div><div>${renderQueryTable(b, mine)}</div></div>
  <p><b>Появилось матчей: ${diff.appeared.length}.</b> Выездов в полном отчёте: ${diff.played}. С голами: ${diff.scored}.</p>
  ${diff.appeared.length ? `<ul class="report-delta">${diff.appeared.map(row => `<li>${proofRow(row)}</li>`).join("")}</ul>` : ""}
  <p class="feedback info">${summary}</p></section>`;
}

function sample(view: ReportView) {
  if (!view.help) return "";
  const result = view.sample;
  return `<section class="panel">${cardHeader("Тренировочный пример", "Две выездные встречи команды «Маяк». Одна без события гола. Это не данные сезона.")}
    <p>${teaching}</p>
    <div class="result">${rowsTable(["match_id", "round_no", "home_team", "away_team"], REPORT_SAMPLE.matches.map(m => m.slice(0, 4)))}</div>
    <div class="result">${rowsTable(["event_id", "match_id", "scoring_team", "venue"], REPORT_SAMPLE.goals.map(g => [g[0], g[1], g[3], g[4]]))}</div>
    <p><code>LEFT JOIN</code> оставляет обе встречи. У встречи без гола поля событий равны <code>NULL</code>. Сравни <code>hits</code> (счётчик непустых ID событий) с <code>joined_rows</code> (считает даже строку с NULL).</p>
    <pre class="work-sql">${esc(SAMPLE_LEFT)}</pre>
    <p>Теперь перенесём фильтр по стороне гола из <code>ON</code> в <code>WHERE</code>. У строки без события <code>venue</code> пустое и не равно <code>'away'</code>, поэтому эта встреча снова исчезнет:</p>
    <pre class="work-sql">${esc(SAMPLE_WHERE)}</pre>
    ${action(view.samplePending ? "Сравниваю…" : "Выполнить тренировочное сравнение", "sample", true, Boolean(view.samplePending))}
    ${result ? `<div id="training-comparison">${result[0].ok && result[1].ok ? comparisonPanel(result[0], result[1], compareReports(result[0].rows ?? [], (result[1].rows ?? []).map(row => row.slice(0, 4))), true) : result.map(r => resultPanel(r)).join("")}${result[2] ? resultPanel(result[2], "Если фильтр перенести в WHERE") : ""}</div>` : ""}
    </section>`;
}

const diagnosis = [
  ["multiple", "Выезд, в котором соперник забил несколько голов."],
  ["zero", "Выезд, в котором соперник не забил."],
  ["home", "Домашний матч соперника: он должен быть в гостевом отчёте."],
];
function inspect(view: ReportView) {
  return `<section class="panel">${cardHeader("Отчёт стажёра", "Это его исходный SQL. Запусти запрос и посмотри, что он показывает.")}<pre class="work-sql">${esc(starter(view))}</pre>
    ${action(view.reading ? "Выполняю…" : "Запустить отчёт стажёра", "intern", false, view.reading)}
    ${view.intern ? resultPanel(view.intern.result, "Отчёт стажёра") : ""}
    ${view.intern?.result.ok ? `<form id="report-diagnosis"><fieldset class="choice-list"><legend>Какой матч мог вообще не попасть в эту таблицу?</legend>${diagnosis.map(([id, text]) => `<label class="choice"><input type="radio" name="cause" value="${id}" ${view.diagnosis === id ? "checked" : ""}><span>${text}</span></label>`).join("")}</fieldset>
    <button type="submit" class="button secondary small">Проверить предположение</button></form>
    ${view.attempted && view.diagnosis === "zero" ? `<p class="feedback info">${teaching}</p>${action("Исправить отчёт", "fix")}` : ""}` : ""}${issue(view)}</section>`;
}

function correction(view: ReportView) {
  const run = view.draft.run;
  return `<section class="panel" id="report-correction">${cardHeader("Восстанови список выездов", "Одна строка на каждый сыгранный выезд соперника, включая встречи без голов. Столбцы: ID матча, тур, хозяева, голы гостей — в этом порядке. Порядок строк и имена столбцов не важны.")}
    <p><code>matches</code>: <code>match_id</code>, <code>round_no</code>, <code>home_team</code>, <code>away_team</code>, <code>home_goals</code>, <code>away_goals</code>. <code>goal_events</code>: <code>event_id</code>, <code>match_id</code>, <code>round_no</code>, <code>scoring_team</code>, <code>venue</code>, <code>opponent</code>, <code>minute</code>.</p>
    </section>${editor(view.draft.sql, view.draft.pending ? "Выполняю…" : "Запустить запрос", run ? resultPanel(run.result, "Мой отчёт") : "")}
    <div class="career-actions">${run?.result.correct ? action("Сравнить отчёты", "compare") : ""}${action("К отчёту стажёра", "inspect", true)}</div>${issue(view)}`;
}

function memo(view: ReportView, intern: EvidenceRun, mine: EvidenceRun) {
  const diff = compareReports(intern.result.rows ?? [], mine.result.rows ?? []);
  return `${comparisonPanel(intern.result, mine.result, diff)}<section class="panel">${cardHeader("Записка штабу", "Выбери вывод, который подтверждает полный отчёт.")}
    <form id="report-memo"><fieldset class="choice-list"><legend>Что показала проверка?</legend>${Object.entries(NOTE_TEXT).map(([id,text]) => `<label class="choice"><input type="radio" name="verdict" value="${id}" required><span>${esc(text)}</span></label>`).join("")}</fieldset>
    ${diff.verdict === "refuted" ? `<fieldset class="choice-list"><legend>Встреча для ссылки в записке</legend>${mine.result.rows?.map(row => `<label class="choice"><input type="radio" name="citation" value="${esc(row[0])}" required><span>${proofRow(row)}</span></label>`).join("") ?? ""}</fieldset>` : ""}
    <div class="career-actions"><button type="submit" class="button">Отправить записку</button>${action("К редактору", "fix", true)}</div>${issue(view)}</form></section>`;
}

export function reportContents(view: ReportView) {
  const own = view.draft.run;
  const contents = view.stage === "compare" && view.intern && own ? memo(view, view.intern, own) : view.stage === "inspect" ? inspect(view) : correction(view);
  return `<section class="coach"><div class="coach-head"><b>Вопрос тренера · соперник «${esc(view.opponent)}»</b></div><blockquote>«${REPORT_QUESTION}»</blockquote><p>Данные после тура ${view.round}. Ближайшая встреча — тур ${view.round + 1}.</p></section>
    <div class="career-actions">${action(view.help ? "Скрыть помощь" : view.learn ? "Разобранный пример" : "Открыть помощь", "help", true)}</div>${sample(view)}${contents}`;
}

export function reportArchive(review: ReportReview) {
  return `<section class="panel review-body">${cardHeader("Сохранённый аудит", `${esc(review.club)} — ${esc(review.opponent)} · ${esc(review.seed)} · после тура ${review.round}`)}
    <p>${REPORT_QUESTION}</p><div class="coach-answer">${esc(review.note)}</div>${review.cited ? `<p><b>Встреча в записке:</b> ${proofRow(review.cited)}</p>` : ""}</section>
    ${comparisonPanel(review.intern.result, review.mine.result, review.diff)}<div class="portal-grid evidence-grid">${([["SQL стажёра", review.intern], ["Мой SQL", review.mine]] as const).map(([label, run]) => `<section class="panel"><h3>${label}</h3><pre class="work-sql" aria-label="${label}">${esc(run.sql)}</pre></section>`).join("")}</div>`;
}

export function interviewContents(view: InterviewView) {
  const run = view.draft.run;
  return `<section class="panel">${cardHeader("Какие клиенты ещё не сделали ни одного заказа?", "Отдельная тренировочная база. Покажи ID клиента и его имя. Упражнение необязательное, матч и записку не меняет.")}
  <details><summary>Схема и строки: клиенты и заказы</summary><div class="result"><div class="result-head"><b>clients</b></div>${rowsTable(["client_id", "name"], CLIENTS)}</div><div class="result"><div class="result-head"><b>orders</b></div>${rowsTable(["order_id", "client_id"], ORDERS)}</div></details></section>
  ${editor(view.draft.sql, view.draft.pending ? "Выполняю…" : "Запустить запрос", run ? resultPanel(run.result) : "", "clients.sql", "clients")}
  ${view.tried ? '<p class="feedback info">Если начать только с заказов, клиенты без заказов не попадут в исходный список. Это та же ловушка, что и в отчёте о выездах.</p>' : ""}`;
}

type Hooks = { visible: () => boolean; draw: () => void; draft: (previous: string, next: string) => void; submit: (review: ReportSubmission) => void };
export function bindReport(root: HTMLElement, view: ReportView | InterviewView, hooks: Hooks, slice?: SqlSlice) {
  const find = (key: string) => root.querySelector<HTMLElement>(`[data-report="${key}"]`);
  const repaint = (key?: string) => { hooks.draw(); if (key) find(key)?.focus(); };
  const changeStage = (stage: ReportView["stage"]) => {
    if (view.kind !== "report") return;
    view.stage = stage;
    view.issue = undefined;
    repaint();
    const selector = stage === "compare" ? "#report-comparison h2"
      : stage === "fix" ? "#report-correction h2" : "section.panel:has(#report-diagnosis) h2";
    const heading = root.querySelector<HTMLElement>(selector);
    if (!heading) return;
    heading.tabIndex = -1;
    if (stage === "compare") {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "center" });
    } else heading.focus();
  };
  const showIssue = (text: string) => {
    if (view.kind !== "report") return;
    view.issue = text;
    const alert = root.querySelector<HTMLElement>("#report-issue");
    if (alert) { alert.hidden = false; alert.textContent = text; alert.focus(); }
  };
  if (view.kind === "report") {
    find("intern")?.addEventListener("click", () => {
      if (view.reading || !slice) return;
      view.reading = true;
      repaint();
      const sql = starter(view);
      void runSql(sql, { slice }).then(result => {
        view.intern = { id: crypto.randomUUID(), sql, result };
        view.reading = false;
        if (hooks.visible()) repaint("intern");
      });
    });
    find("help")?.addEventListener("click", () => { view.help = !view.help; repaint("help"); });
    find("sample")?.addEventListener("click", () => {
      if (view.samplePending) return;
      view.samplePending = true;
      repaint();
      void Promise.all([internSql("Маяк"), SAMPLE_LEFT, SAMPLE_WHERE].map(sql => runSql(sql, { slice: REPORT_SAMPLE }))).then(results => {
        view.sample = results;
        view.samplePending = false;
        if (hooks.visible()) repaint("sample");
      });
    });
    const form = root.querySelector<HTMLFormElement>("#report-diagnosis");
    form?.addEventListener("submit", event => {
      event.preventDefault();
      view.diagnosis = String(new FormData(form).get("cause") ?? "");
      view.attempted = true;
      if (view.diagnosis === "zero") changeStage("inspect");
      else showIssue("Посмотри, из какой таблицы берутся исходные строки. Какие выезды не оставят в ней ни одного события?");
    });
    find("fix")?.addEventListener("click", () => { if (view.intern?.result.ok && view.attempted && view.diagnosis === "zero") changeStage("fix"); });
    find("inspect")?.addEventListener("click", () => changeStage("inspect"));
    find("compare")?.addEventListener("click", () => { if (view.draft.run?.result.correct && view.draft.run.sql === view.draft.sql && !view.draft.pending) changeStage("compare"); });
    const memoForm = root.querySelector<HTMLFormElement>("#report-memo");
    memoForm?.addEventListener("submit", event => {
      event.preventDefault();
      const mine = view.draft.run, intern = view.intern;
      if (!mine?.result.correct || mine.sql !== view.draft.sql || view.draft.pending || !intern?.result.ok) return showIssue("Сначала выполни актуальные запросы.");
      const diff = compareReports(intern.result.rows ?? [], mine.result.rows ?? []);
      const data = new FormData(memoForm);
      if (data.get("verdict") !== diff.verdict) return showIssue("Вывод не следует из полного отчёта. Сверь число выездов и голы в каждой встрече.");
      const cited = diff.verdict === "refuted" ? diff.appeared.find(row => String(row[0]) === data.get("citation") && Number(row[3]) === 0) ?? null : null;
      if (diff.verdict === "refuted" && !cited) return showIssue("Со ссылкой на встречу с голами нельзя опровергнуть вывод. Приложи пропущенный выезд без голов.");
      hooks.submit({ intern, mine, diff, note: NOTE_TEXT[diff.verdict], cited });
    });
  }
  const field = root.querySelector<HTMLTextAreaElement>("#sql-input");
  const button = root.querySelector<HTMLButtonElement>("#run-query");
  if (view.draft.pending) button?.setAttribute("aria-disabled", "true");
  field?.addEventListener("input", () => {
    const previous = view.draft.sql;
    view.draft.sql = field.value;
    view.draft.version++;
    view.draft.run = null;
    find("compare")?.remove();
    const feedback = root.querySelector<HTMLElement>(".editor + .result + .feedback, .editor + .feedback");
    if (feedback) { feedback.className = "feedback info"; feedback.textContent = "Запрос изменился. Выполни его заново для нового результата."; }
    hooks.draft(previous, field.value);
  });
  function execute() {
    if (!field || view.draft.pending || (view.kind === "report" && !slice)) return;
    const { value: sql } = field, { version } = view.draft;
    view.draft.pending = true;
    view.draft.run = null;
    find("compare")?.remove();
    button?.setAttribute("aria-disabled", "true");
    if (button) button.textContent = "Выполняю…";
    const target = view.kind === "interview" ? { interview: true } as const : { slice: slice!, check: { kind: "missing-report", opponent: view.opponent } as const };
    void runSql(sql, target).then(result => {
      view.draft.pending = false;
      if (view.draft.version === version) view.draft.run = { id: crypto.randomUUID(), sql, result };
      if (view.kind === "interview") view.tried = true;
      if (!hooks.visible()) return;
      const active = document.activeElement;
      repaint();
      restoreEditorFocus(root, active);
    });
  }
  field?.addEventListener("keydown", e => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") execute(); });
  button?.addEventListener("click", execute);
}
