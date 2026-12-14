import { DERBY_STEPS, DERBY_QUESTION, DISTINCT_EXAMPLE, DISTINCT_EXAMPLE_SQL, STEP_TITLE, derbyConclusions, evidenceKey, evidenceRows, type CaseRuns, type DerbyStep, type Evidence, type EvidenceRun } from "./derby";
import type { Club, SeasonPosition } from "./season";
import { cardHeader, editor, esc, renderQueryTable, rowsTable } from "./sql-ui";
import type { QueryResult } from "./sql-client";

type WorkBase = { id: string; seasonId: string; seed: SeasonPosition["seed"]; club: Club; round: number; note: string };
export type CaseReview = WorkBase & { kind: "derby"; opponent: Club; played: number; runs: CaseRuns; evidence: Evidence[] };
export type Finding = WorkBase & { kind: "finding"; title: string; run: EvidenceRun };
export type WorkEditor = { sql: string; version: number; run: EvidenceRun | null; pending: boolean };
export type WorkView = { kind: "work"; seasonId: string; round: number; help: boolean; issue?: string } & (
  { mode: "lab"; entry: WorkEditor; title: string; note: string } |
  { mode: "derby"; opponent: Club; played: number; screen: DerbyStep | "evidence"; entries: Record<DerbyStep, WorkEditor>; choice: string; picked: Set<string>; demo?: QueryResult; demoPending?: boolean }
);
export type CaseReplay = Partial<Record<DerbyStep, QueryResult>>;

export function workEditor(sql = ""): WorkEditor { return { sql, version: 0, run: null, pending: false }; }
export function currentEntry(work: WorkView) { return work.mode === "lab" ? work.entry : work.screen === "evidence" ? null : work.entries[work.screen]; }
export function accepted(entry: WorkEditor, graded = true): EvidenceRun | null {
  const run = entry.run;
  return !entry.pending && run?.sql === entry.sql && run.result.ok && (!graded || run.result.correct) ? run : null;
}
export function caseRuns(work: Extract<WorkView, {mode: "derby"}>): CaseRuns | null {
  const halves = accepted(work.entries.halves), matches = accepted(work.entries.matches);
  return halves && matches ? { halves, matches } : null;
}

export const workSchema = `<section class="panel schema">${cardHeader("Схема SQLite", "Только сыгранные встречи этого сезона.")}
<p><b>matches</b> · <code>match_id</code>, <code>round_no</code>, <code>home_team</code>, <code>away_team</code>, <code>home_goals</code>, <code>away_goals</code>.</p>
<p><b>goal_events</b> · <code>event_id</code>, <code>match_id</code>, <code>round_no</code>, <code>scoring_team</code>, <code>venue</code>, <code>opponent</code>, <code>minute</code>. <b>goal_halves</b> добавляет <code>half</code>: 1 — до перерыва, 2 — после.</p>
<p class="side-note"><code>match_id</code> связывает событие с матчем. В <code>goal_events</code> один матч может занимать несколько строк.</p></section>`;

const button = (name: string, action: string, secondary = false) => `<button type="button" class="button${secondary ? " secondary small" : ""}" data-work="${action}">${name}</button>`;
const issue = (work: WorkView) => `<p class="feedback error" id="work-issue" role="alert" tabindex="-1" ${work.issue ? "" : "hidden"}>${esc(work.issue ?? "")}</p>`;

export function resultPanel(result: QueryResult, label = "Результат SQLite") {
  return `${renderQueryTable(result, label)}<p class="feedback ${!result.ok ? "error" : result.correct ? "success" : "info"}" role="status">${esc(result.message)}${result.truncated ? " Показаны первые 100 строк." : ""}</p>`;
}
function workInput(entry: WorkEditor) {
  const result = entry.run && (entry.run.sql === entry.sql ? entry.run.result : { ...entry.run.result, correct: false, message: "Текст изменился. Таблица относится к предыдущему запуску." });
  return editor(entry.sql, entry.pending ? "Выполняю…" : "Запустить запрос", result ? resultPanel(result) : "");
}

const evidenceText = (row: Evidence["row"]) => row === null ? "0 строк" : row.map(cell => cell === null ? "NULL" : String(cell)).join(" · ");
function evidenceTable(run: EvidenceRun, step: DerbyStep, picked?: Set<string>) {
  const entries = evidenceRows(run);
  const choices = entries.map(evidence => {
    const value = evidenceKey(evidence);
    const cells = evidence.row?.map(cell => `<td>${esc(cell === null ? "NULL" : cell)}</td>`).join("") ?? `<td colspan="${run.result.columns?.length ?? 1}">0 строк</td>`;
    const input = picked ? `<td><input type="checkbox" name="proof" value="${esc(value)}" aria-label="${STEP_TITLE[step]}: ${esc(evidenceText(evidence.row))}" ${picked.has(value) ? "checked" : ""}></td>` : "";
    return `<tr${picked ? " data-proof-row" : ""}>${input}${cells}</tr>`;
  }).join("");
  return `<div class="result"><div class="result-head"><b>${STEP_TITLE[step]}</b></div><div class="table-wrap"><table aria-label="${STEP_TITLE[step]}"><thead><tr>${picked ? '<th scope="col">Приложить</th>' : ""}${run.result.columns?.map(col => `<th scope="col">${esc(col)}</th>`).join("") ?? ""}</tr></thead><tbody>${choices}</tbody></table></div></div>`;
}

function derbyWork(work: Extract<WorkView, {mode: "derby"}>) {
  if (work.screen === "evidence") {
    const runs = caseRuns(work);
    if (!runs) return "";
    return `<section class="panel">${cardHeader("Записка с доказательствами", "Выбери вывод и отметь строки, без которых его нельзя проверить. Если результат пуст, приложи «0 строк».")}
      <form id="derby-memo"><fieldset class="choice-list"><legend>Вывод штабу</legend>${derbyConclusions(runs, work.played).map(option => `<label class="choice"><input type="radio" name="conclusion" value="${option.id}" ${work.choice === option.id ? "checked" : ""}><span>${esc(option.text)}</span></label>`).join("")}</fieldset>
      <div class="portal-grid evidence-grid">${DERBY_STEPS.map(step => evidenceTable(runs[step], step, work.picked)).join("")}</div>${issue(work)}
      <div class="career-actions"><button type="submit" class="button">Отправить записку</button>${button("К запросу 1", "halves", true)}${button("К запросу 2", "matches", true)}</div></form></section>`;
  }
  const step = work.screen;
  const prompt = step === "halves"
    ? "Запрос 1 из 2. Сравни число голов соперника по таймам. Две колонки: номер тайма и количество голов. Если голов в тайме не было, отдельная строка не нужна."
    : "Запрос 2 из 2. А в скольких разных матчах он забивал после перерыва? Нужна одна колонка с числом матчей, не числом голов.";
  const next = step === "halves" ? button("К запросу 2", "matches") : button("К записке", "evidence");
  const ready = step === "halves" ? accepted(work.entries.halves) : caseRuns(work);
  const help = work.help && step === "matches" ? `<section class="panel">${cardHeader("Пример на других данных", "Три гола «Маяка» после перерыва; два из них в одном матче. Строк с голами три, разных номеров матча два.")}
    <div class="result">${rowsTable(["match_id", "scoring_team", "minute"], DISTINCT_EXAMPLE.goals.map(row => [row[1], row[3], row[6]]))}</div>
    <p class="side-note"><code>COUNT(DISTINCT match_id)</code> считает неповторяющиеся ID. В самостоятельном запросе сначала оставь только нужные голы.</p>
    <pre class="work-sql">${esc(DISTINCT_EXAMPLE_SQL)}</pre>${button(work.demoPending ? "Выполняю пример…" : "Запустить пример", "demo", true)}${work.demo ? resultPanel(work.demo) : ""}</section>`
    : work.help ? `<p class="feedback info">В <code>goal_halves</code> уже есть номер тайма. Сначала отфильтруй автора гола, затем посчитай строки в каждой группе.</p>` : "";
  return `<section class="panel">${cardHeader(STEP_TITLE[step], prompt)}${button(work.help ? "Скрыть помощь" : "Открыть помощь", "help", true)}</section>${help}${workInput(work.entries[step])}${issue(work)}<div class="career-actions" id="work-next">${ready ? next : ""}${step === "matches" ? button("К запросу 1", "halves", true) : ""}</div>`;
}

export function workContents(work: WorkView) {
  if (work.mode === "derby") return `<section class="coach"><div class="coach-head"><b>Вопрос штаба · соперник «${esc(work.opponent)}»</b></div><blockquote>«${DERBY_QUESTION}»</blockquote><p>Срез после тура ${work.round}. Матчей у соперника: ${work.played}. Ближайший матч — тур ${work.round + 1}.</p></section>${derbyWork(work)}`;
  return `<section class="panel">${cardHeader("Твой вопрос", "Здесь нет эталонного ответа. Запросы читают текущий срез и не двигают тур.")}</section>${workInput(work.entry)}${issue(work)}
    <form class="panel work-finding" id="finding-form">${cardHeader("Сохранить находку", "Это авторское наблюдение, а не проверенная записка штаба.")}
    <label for="finding-title">Название</label><input id="finding-title" name="title" maxlength="80" value="${esc(work.title)}" required>
    <label for="finding-note">Короткая заметка</label><textarea id="finding-note" name="note" maxlength="360" rows="3" required>\n${esc(work.note)}</textarea>
    <button type="submit" class="button" ${accepted(work.entry, false) ? "" : "disabled"}>Сохранить находку</button></form>`;
}

function savedRun(run: EvidenceRun, title: string) {
  return `<section class="panel work-run"><h3>${esc(title)}</h3><pre class="work-sql" aria-label="SQL: ${esc(title)}">${esc(run.sql)}</pre>${renderQueryTable(run.result, title)}</section>`;
}
export function caseArchive(review: CaseReview) {
  return `<section class="panel review-body">${cardHeader("Сохранённое дело", `${esc(review.club)} — ${esc(review.opponent)} · ${esc(review.seed)} · после тура ${review.round}`)}<p>${DERBY_QUESTION}</p><p>Соперник сыграл ${review.played} встреч на этом срезе.</p><div class="coach-answer">${esc(review.note)}</div></section>
    <div class="portal-grid evidence-grid">${DERBY_STEPS.map(step => savedRun(review.runs[step], STEP_TITLE[step])).join("")}</div><section class="panel">${cardHeader("Приложенные доказательства", "Строки именно принятых запусков; SQL заново не выполнялся.")}<ul class="saved-proof">${review.evidence.map(evidence => `<li>${review.runs.halves.id === evidence.runId ? STEP_TITLE.halves : STEP_TITLE.matches}: ${esc(evidenceText(evidence.row))}</li>`).join("")}</ul></section>`;
}
export function findingArchive(finding: Finding) {
  return `<section class="panel review-body">${cardHeader("Авторское наблюдение", `${esc(finding.club)} · ${esc(finding.seed)} · после тура ${finding.round}. Не проверялось штабом.`)}<div class="coach-answer finding-note">${esc(finding.note)}</div></section>${savedRun(finding.run, "Результат находки")}${finding.run.result.truncated ? '<p class="side-note">Сохранены первые 100 строк запуска.</p>' : ""}`;
}

export function replayUi(replay: CaseReplay, round: number) {
  return `<section class="panel">${cardHeader(`Дело после тура ${round}`, "Повтор двух исходных запросов. Это новый срез, не оценка прежней записки.")}<div class="portal-grid evidence-grid">${DERBY_STEPS.map(step => `<div>${replay[step] ? resultPanel(replay[step], STEP_TITLE[step]) : '<p role="status">Выполняю запрос…</p>'}</div>`).join("")}</div></section>`;
}
