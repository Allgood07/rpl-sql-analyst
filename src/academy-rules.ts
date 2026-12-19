import { GOAL_EVENTS, halfForMinute, MATCHES, type LessonId } from "./lesson";
import type { Cell } from "./career-rules";
import type { Club, SqlSlice } from "./season";

const academySlice: SqlSlice = { matches: MATCHES, goals: GOAL_EVENTS };
export const ACADEMY_COLUMNS: Record<LessonId, number> = { away: 2, minutes: 1, sum: 1, halves: 2 };

export function byHalf(goals: SqlSlice["goals"]): [number, number][] {
  const counts = new Map<number, number>();
  for (const goal of goals) {
    const half = halfForMinute(goal[6]);
    counts.set(half, (counts.get(half) ?? 0) + 1);
  }
  // GROUP BY returns only groups for which rows exist.
  return [...counts].sort(([a], [b]) => a - b);
}

export function academyAnswers(club: Club, slice = academySlice) {
  const away: [string, number][] = slice.matches.filter(match => match[3] === club).map(match => [match[2], match[5]]);
  const goals = slice.goals.filter(goal => goal[3] === club);
  const early = goals.filter(goal => goal[4] === "away" && goal[6] >= 1 && goal[6] <= 15).length;
  const sum = away.reduce((total, [, score]) => total + score, 0);
  return { away, minutes: [[early]], sum: [[sum]], halves: byHalf(goals) };
}

export function sameRows(left: Cell[][], right: Cell[][]): boolean {
  const keys = (rows: Cell[][]) => rows.map(row => JSON.stringify(row.map(String))).sort();
  return JSON.stringify(keys(left)) === JSON.stringify(keys(right));
}

export function acceptsAcademyResult(lesson: LessonId, expected: Cell[][], columns: string[], rows: Cell[][], truncated: boolean) {
  if (truncated || columns.length !== ACADEMY_COLUMNS[lesson]) return false;
  if (sameRows(rows, expected)) return true;
  if (lesson !== "halves") return false;
  // Also accept an explicit zero for an absent half, but never duplicate groups.
  const missing = new Set(["1", "2"].filter(half => !expected.some(row => String(row[0]) === half)));
  const nonZero = rows.filter(([half, count]) => {
    if (String(count) !== "0" || !missing.has(String(half))) return true;
    missing.delete(String(half));
    return false;
  });
  return sameRows(nonZero, expected);
}

export function academyNotes(lesson: LessonId, club: Club, answers = academyAnswers(club)) {
  const base=classicNotes(lesson,club,answers);
  return [...base,...[{id:'forecast',text:`Эти данные гарантируют победу «${club}» в следующей игре.`,correct:false},{id:'ranking',text:`Это место «${club}» в турнирной таблице.`,correct:false}].slice(0,4-base.length)];
}
function classicNotes(lesson: LessonId, club: Club, answers = academyAnswers(club)) {
  const team = `Команда «${club}»`;
  if (lesson === "away") {
    const scored = answers.away.filter(([, goals]) => goals > 0).length;
    const all = scored === answers.away.length;
    return [
      { id: "scored_every_away", text: `${team} забивала в каждом выездном матче.`, correct: all },
      { id: "scored_in_some_away", text: all ? `${team} не забила хотя бы в одном выездном матче.` : `${team} забила хотя бы один гол в ${scored} из ${answers.away.length} выездных матчей.`, correct: !all },
    ];
  }
  if (lesson === "minutes") {
    const [[count]] = answers.minutes;
    return [
      { id: "early_away_total", text: `По таблице: ранних гостевых голов команды «${club}» — ${count}.`, correct: true },
      { id: "early_away_plus_one", text: `По таблице: ранних гостевых голов команды «${club}» — ${count + 1}.`, correct: false },
    ];
  }
  if (lesson === "sum") {
    const scored = answers.away.filter(([, goals]) => goals > 0).length;
    return [
      { id: "away_scored_matches", text: `${team} забила хотя бы один мяч в ${scored} выездных матчах.`, correct: false },
      { id: "away_total_goals", text: `Всего за выездные матчи команда «${club}» забила ${answers.sum[0][0]} голов.`, correct: true },
    ];
  }
  const first = answers.halves.find(([half]) => half === 1)?.[1] ?? 0;
  const second = answers.halves.find(([half]) => half === 2)?.[1] ?? 0;
  return [
    { id: "halves_first_more", text: `За сыгранные туры команда «${club}» забила больше голов в первом тайме.`, correct: first > second },
    { id: "halves_second_more", text: `За сыгранные туры команда «${club}» забила больше голов во втором тайме.`, correct: second > first },
    { id: "halves_equal", text: `За сыгранные туры команда «${club}» забила поровну в обоих таймах.`, correct: first === second },
  ];
}

export function sumExample(club: Club, slice = academySlice) {
  const home = slice.matches.filter(match => match[2] === club);
  const differs = (rows: typeof home) => rows.reduce((sum, match) => sum + match[4], 0) !== rows.length;
  const familiar = home.filter(match => match[1] >= 9 && match[1] <= 13);
  if (familiar.length >= 2 && familiar.length <= 3 && differs(familiar)) return { team: club, matches: familiar };
  for (const length of [3, 2, 1]) {
    for (let i = 0; i + length <= home.length; i++) {
      const rows = home.slice(i, i + length);
      if (differs(rows)) return { team: club, matches: rows };
    }
  }
  // If every home match is a one-goal game, demonstrate the contrast elsewhere.
  const contrast = slice.matches.find(match => match[4] !== 1)!;
  return { team: contrast[2], matches: [contrast] };
}
