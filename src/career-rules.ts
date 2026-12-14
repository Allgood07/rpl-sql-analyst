import type { Club, SqlSlice } from "./season";

export type CareerCheck = { kind: "away" } | { kind: "scout"; opponent: Club };
export type Cell = string | number | null;

export function awayTotals(slice: SqlSlice) {
  const totals = new Map<string, number>();
  for (const [, , , team, , goals] of slice.matches) totals.set(team, (totals.get(team) ?? 0) + goals);
  return [...totals].sort((a, b) => b[1] - a[1]);
}

export function scoutMatches(slice: SqlSlice, opponent: Club) {
  const matches = new Set(slice.goals.filter(goal => goal[3] === opponent && goal[6] > 45).map(goal => goal[1]));
  return slice.matches.filter(match => matches.has(match[0])).map(match => match.slice(0, 4));
}

export function gradeCareer(check: CareerCheck, slice: SqlSlice, columns: string[], rows: Cell[][], truncated: boolean): string | null {
  if (truncated) return "Нужен итоговый список, а не вся таблица событий.";
  if (check.kind === "scout") {
    if (columns.length !== 4) return "Нужны четыре колонки: ID матча, тур, хозяева и гости — в этом порядке.";
    const expected = new Set(scoutMatches(slice, check.opponent).map(row => JSON.stringify(row.map(String))));
    const actual = new Set(rows.map(row => JSON.stringify(row.map(String))));
    if (actual.size !== rows.length) return "Один матч появился несколько раз. Несколько голов одного матча не должны превращаться в несколько встреч.";
    return actual.size === expected.size && [...actual].every(row => expected.has(row)) ? null
      : "Сверь автора гола и минуты после перерыва. Нужны только сыгранные встречи, где есть хотя бы одно подходящее событие.";
  }
  if (columns.length !== 2) return "Нужны две колонки: гостевая команда и сумма её голов в гостях.";
  const all = awayTotals(slice);
  const size = Math.min(3, all.length);
  const boundary = all[size - 1]?.[1] ?? 0;
  const eligible = new Map(all.filter(([, total]) => total >= boundary));
  const shown = new Set<string>();
  let last = Infinity;
  for (const [team, goals] of rows) {
    const name = String(team);
    const expected = eligible.get(name);
    if (shown.has(name) || expected === undefined || goals === null || goals === "" || Number(goals) !== expected) {
      return "Сверь, что каждая команда показывается один раз и что складываются именно её гостевые голы. В список входят только лидеры.";
    }
    if (expected > last) return "Отсортируй итог от большего числа голов к меньшему. Команды с равными итогами можно показать в любом порядке.";
    last = expected;
    shown.add(name);
  }
  return shown.size >= size && all.every(([team, total]) => total <= boundary || shown.has(team)) ? null
    : "Покажи тройку лидеров. Никого с результатом строго выше границы пропускать нельзя; на самой границе можно включить всех с равным итогом.";
}
