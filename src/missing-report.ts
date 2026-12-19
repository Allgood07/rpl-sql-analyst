import { sameRows } from "./academy-rules";
import type { Cell } from "./career-rules";
import type { Club, SeasonPosition, SqlSlice } from "./season";
import type { EvidenceRun } from "./derby";
import type { Database } from "sql.js";

export const REPORT_TITLE = "Матчи, которых нет в отчёте";
export const REPORT_QUESTION = "Стажёр говорит, что наш следующий соперник забивал в каждом выезде. По его таблице так и выглядит. Проверь перед установкой: мы точно видим все матчи?";
export type ReportCheck = { kind: "missing-report"; opponent: Club };
export type ReportDiff = { verdict: "refuted" | "confirmed" | "insufficient"; played: number; scored: number; appeared: Cell[][] };
export type ReportReview = { kind: "missing-report"; id: string; seasonId: string; seed: SeasonPosition["seed"]; club: Club; round: number; opponent: Club; intern: EvidenceRun; mine: EvidenceRun; diff: ReportDiff; note: string; cited: Cell[] | null };

export function internSql(opponent: string) {
  const name = opponent.replaceAll("'", "''");
  return `SELECT m.match_id, m.round_no, m.home_team, COUNT(g.event_id) AS away_goals
FROM goal_events AS g
JOIN matches AS m ON m.match_id = g.match_id
WHERE g.scoring_team = '${name}' AND g.venue = 'away'
GROUP BY m.match_id, m.round_no, m.home_team
ORDER BY m.round_no;`;
}

export function completeAwayRows(slice: SqlSlice, opponent: Club): Cell[][] {
  return slice.matches.filter(m => m[3] === opponent).map(([id, round, home, , , goals]) => [id, round, home, goals]);
}

export function gradeReport(opponent: Club, slice: SqlSlice, columns: string[], rows: Cell[][], truncated: boolean) {
  if (columns.length !== 4) return "Нужны четыре столбца в этом порядке: ID матча, тур, хозяева, голы гостей.";
  if (truncated) return "Отчёт обрезан. Нужен полный список выездов одного соперника.";
  if (new Set(rows.map(row => String(row[0]))).size !== rows.length) return "Один матч показан несколько раз. Нужна одна строка на встречу.";
  const expected = completeAwayRows(slice, opponent);
  if (sameRows(rows, expected)) return null;
  if (!rows.length) return "Запрос вернул 0 строк, но календарь содержит выезды соперника. Сверь, откуда берётся список встреч.";
  if (rows.length < expected.length) return "В отчёте не все выезды. Сверь охват календаря, в том числе матчи без голов гостей.";
  return "Встречи или их голы не совпали с календарём. Проверь, что соперник был гостем и что голы гостей для каждой встречи сохранены без изменений.";
}

export function compareReports(intern: Cell[][], full: Cell[][]): ReportDiff {
  const shown = new Set(intern.map(row => String(row[0])));
  const scored = full.filter(row => Number(row[3]) > 0).length;
  return { verdict: full.length === 0 ? "insufficient" : scored === full.length ? "confirmed" : "refuted", played: full.length, scored,
    appeared: full.filter(row => !shown.has(String(row[0]))) };
}

export const NOTE_TEXT = {
  prediction: "Отчёт гарантирует, что соперник забьёт в следующем выезде.",
  refuted: "Нет: соперник не забивал хотя бы в одном сыгранном выезде.",
  confirmed: "Да: полный календарь подтверждает гол соперника в каждом сыгранном выезде.",
  insufficient: "Пока нечего оценивать: у соперника нет сыгранных выездов.",
};

export const REPORT_SAMPLE: SqlSlice = {
  matches: [[31, 1, "Волна", "Маяк", 0, 2], [42, 2, "Бриз", "Маяк", 0, 0]],
  goals: [[51, 31, 1, "Маяк", "away", "Волна", 18], [52, 31, 1, "Маяк", "away", "Волна", 82]],
};
const SAMPLE_SELECT = `SELECT m.match_id, m.round_no, m.home_team,
       COUNT(g.event_id) AS hits, COUNT(*) AS joined_rows
FROM matches AS m
LEFT JOIN goal_events AS g ON m.match_id = g.match_id`;
export const SAMPLE_LEFT = `${SAMPLE_SELECT} AND g.venue = 'away'
WHERE m.away_team = 'Маяк'
GROUP BY m.match_id ORDER BY m.round_no;`;
export const SAMPLE_WHERE = `${SAMPLE_SELECT}
WHERE m.away_team = 'Маяк' AND g.venue = 'away'
GROUP BY m.match_id ORDER BY m.round_no;`;

export const CLIENTS: [number, string][] = [[1, "Ирина"], [2, "Марат"], [3, "Елена"], [4, "Олег"]];
export const ORDERS: [number, number][] = [[101, 1], [102, 1], [103, 3]];
export function populateInterview(db: Database) {
  db.run("CREATE TABLE clients (client_id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE orders (order_id INTEGER PRIMARY KEY, client_id INTEGER);");
  for (const row of CLIENTS) db.run("INSERT INTO clients VALUES (?, ?)", row);
  for (const row of ORDERS) db.run("INSERT INTO orders VALUES (?, ?)", row);
  db.run("PRAGMA query_only = ON;");
}
export function gradeInterview(columns: string[], rows: Cell[][], truncated: boolean) {
  const ordered = new Set(ORDERS.map(row => row[1]));
  if (columns.length !== 2) return "Покажи два столбца: ID клиента и его имя.";
  return !truncated && sameRows(rows, CLIENTS.filter(row => !ordered.has(row[0]))) ? null
    : "Выборка не совпала со списком клиентов без заказов. Сверь, какие клиенты отсутствуют в таблице заказов.";
}
