import type { Cell } from "./career-rules";
import type { Club, SqlSlice } from "./season";
import type { QueryResult } from "./sql-client";

export type DerbyStep = "halves" | "matches";
export type DerbyCheck = { kind: "derby"; opponent: Club; step: DerbyStep };
export type EvidenceRun = { id: string; sql: string; result: QueryResult };
export type Evidence = { runId: string; row: Cell[] | null }; // null denotes an empty result, not a SQL NULL cell
export type CaseRuns = Record<DerbyStep, EvidenceRun>;

export const DERBY_TITLE = "Дело перед дерби";
export const DERBY_QUESTION = "Говорят, наш следующий соперник особенно опасен после перерыва. Это повторяется от матча к матчу или впечатление создала одна яркая игра?";
export const DERBY_STEPS = ["halves", "matches"] as const;
export const STEP_TITLE = { halves: "Голы по таймам", matches: "Матчи с голами после перерыва" };

export function derbyFacts(slice: SqlSlice, opponent: Club) {
  const fixtures = new Set(slice.matches.filter(m => m[2] === opponent || m[3] === opponent).map(m => m[0]));
  let first = 0, second = 0;
  const afterBreak = new Set<number>();
  for (const goal of slice.goals) {
    if (goal[3] !== opponent || !fixtures.has(goal[1])) continue;
    if (goal[6] <= 45) first++;
    else { second++; afterBreak.add(goal[1]); }
  }
  return { first, second, distinct: afterBreak.size, played: fixtures.size };
}

function count(value: Cell) {
  if (typeof value === "number") return value;
  return typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
}

export function gradeDerby(check: DerbyCheck, slice: SqlSlice, columns: string[], rows: Cell[][], truncated: boolean) {
  const facts = derbyFacts(slice, check.opponent);
  if (truncated) return "Показана только часть результата. Нужен компактный итог по вопросу штаба.";
  if (check.step === "matches") {
    if (columns.length !== 1) return "Нужна одна колонка: число разных матчей с голом после перерыва.";
    if ((rows.length === 1 && count(rows[0][0]) === facts.distinct) || (rows.length === 0 && facts.distinct === 0)) return null;
    return "Считай разные ID матчей с голом после перерыва, а не строки голов. Два гола в одном матче — одна встреча.";
  }
  if (columns.length !== 2) return "Нужны две колонки: номер тайма и число голов в нём.";
  const shown = new Map<number, number>();
  for (const [half, goals] of rows) {
    const h = count(half);
    if ((h !== 1 && h !== 2) || shown.has(h)) return "Один тайм — одна группа. Проверь первый столбец и группировку.";
    shown.set(h, count(goals));
  }
  return (shown.get(1) ?? 0) === facts.first && (shown.get(2) ?? 0) === facts.second ? null
    : "Проверь автора гола и группировку по тайму. Если в тайме нет голов, его строка не обязательна.";
}

export function derbyConclusions(runs: CaseRuns, played: number) {
  const times = new Map(runs.halves.result.rows?.map(row => [count(row[0]), count(row[1])]));
  const first = times.get(1) ?? 0, second = times.get(2) ?? 0;
  const matches = count(runs.matches.result.rows?.[0]?.[0] ?? 0);
  const relation = second > first ? "После перерыва голов больше, чем в первом тайме" : second < first ? "После перерыва голов меньше, чем в первом тайме" : "По таймам голов поровну";
  const opposite = second > first ? "В первом тайме голов больше, чем после перерыва" : "После перерыва голов больше, чем в первом тайме";
  const spread = matches === 0 ? "Таких встреч не было" : matches === 1 ? "Все голы после перерыва пришлись на одну встречу" : "Голы после перерыва были в нескольких встречах";
  const summary = `${spread}: ${matches} из ${played} сыгранных встреч соперника. Это наблюдение по сыгранным матчам, а не прогноз.`;
  return [
    { id: "standings", text: "Эти цифры показывают набранные командой очки в турнирной таблице." },
    { id: "prediction", text: "Соперник обязательно забьёт после перерыва в ближайшем матче." },
    { id: "other-half", text: `${opposite}. ${summary}` },
    { id: "observed", text: `${relation}. ${summary}` },
  ];
}

export function evidenceRows(run: EvidenceRun): Evidence[] {
  return (run.result.rows?.length ? run.result.rows : [null]).map(row => ({ runId: run.id, row }));
}
export const evidenceKey = (evidence: Evidence) => JSON.stringify([evidence.runId, evidence.row]);

export function checkEvidence(conclusion: string, runs: CaseRuns, chosen: Evidence[]) {
  if (conclusion !== "observed") return "Вывод должен описывать сыгранные встречи, а не обещать гол в следующей игре. Сверь формулировку с итогами по таймам.";
  const keys = new Set(chosen.map(evidenceKey));
  const matches = evidenceRows(runs.matches);
  if (!matches.every(evidence => keys.has(evidenceKey(evidence)))) return "Приложи итог по разным матчам из запроса 2. Число голов само по себе не подтверждает число встреч.";
  const halves = evidenceRows(runs.halves);
  if (!halves.every(evidence => keys.has(evidenceKey(evidence)))) return "Для сравнения таймов приложи все показанные итоги запроса 1. Если строк нет, приложи сам пустой результат.";
  if (chosen.length !== matches.length + halves.length) return "Часть доказательств относится к другому запуску. Выбери строки заново.";
  return null;
}

export const DISTINCT_EXAMPLE_SQL = "SELECT COUNT(*) AS goals, COUNT(DISTINCT match_id) AS games\nFROM goal_events\nWHERE scoring_team = 'Маяк' AND minute > 45;";
export const DISTINCT_EXAMPLE: SqlSlice = {
  matches: [[1, 1, "Маяк", "Бриз", 2, 0], [2, 2, "Волна", "Маяк", 0, 1]],
  goals: [[1, 1, 1, "Маяк", "home", "Бриз", 52], [2, 1, 1, "Маяк", "home", "Бриз", 81], [3, 2, 2, "Маяк", "away", "Волна", 63]],
};
