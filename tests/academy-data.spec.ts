import { expect, test } from '@playwright/test';
import initSqlJs from 'sql.js';
import { academyAnswers, academyNotes, acceptsAcademyResult, sumExample } from '../src/academy-rules';
import type { Cell } from '../src/career-rules';
import { GOAL_EVENTS, MATCHES, TEAMS, type LessonId } from '../src/lesson';
import { CLUBS, type SqlSlice } from '../src/season';
import { populateSql } from '../src/sql-data';

const sql: Record<LessonId, string> = {
  away: 'SELECT home_team AS rival, away_goals AS goals FROM matches WHERE away_team = ? ORDER BY match_id',
  minutes: "SELECT count(event_id) AS total FROM goal_events WHERE venue = 'away' AND minute >= 1 AND minute <= 15 AND scoring_team = ?",
  sum: 'SELECT coalesce(sum(away_goals),0) AS total FROM matches WHERE away_team = ?',
  // Derive the halves independently of goal_halves and halfForMinute().
  halves: 'SELECT CASE WHEN minute < 46 THEN 1 ELSE 2 END AS period, count(event_id) FROM goal_events WHERE scoring_team = ? GROUP BY period ORDER BY period DESC',
};

test('SQLite independently confirms Academy results, notes and SUM examples for all 16 clubs', async () => {
  expect(CLUBS.map(([club]) => club).sort()).toEqual([...TEAMS].sort());
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  let hasEarlyZero = false, hasEqualHalves = false;
  try {
    populateSql(db, { matches: MATCHES, goals: GOAL_EVENTS });
    for (const [club] of CLUBS) {
      const actual = academyAnswers(club);
      const notes = (lesson: LessonId) => {
        const options = academyNotes(lesson, club);
        expect(options.every(option => option.text.includes(`«${club}»`))).toBeTruthy();
        expect(new Set(options.map(option => option.text)).size).toBe(options.length);
        const correct = options.filter(option => option.correct);
        expect(correct).toHaveLength(1);
        return correct[0];
      };
      const oracle = (lesson: LessonId) => {
        const [{ columns, values }] = db.exec(sql[lesson], [club]);
        const rows = values as Cell[][];
        const ordered = (values: Cell[][]) => values.map(row => JSON.stringify(row)).sort();
        expect(ordered(actual[lesson]), `${club}: ${lesson}`).toEqual(ordered(rows));
        expect(acceptsAcademyResult(lesson, actual[lesson], columns, [...rows].reverse(), false)).toBe(true);
        expect(acceptsAcademyResult(lesson, actual[lesson], columns, rows, true)).toBe(false);
        return rows;
      };

      const away = oracle('away');
      const scored = away.filter(row => Number(row[1]) > 0).length;
      const awayNote = notes('away');
      expect(awayNote.id).toBe(scored === away.length ? 'scored_every_away' : 'scored_in_some_away');
      if (scored < away.length) expect(awayNote.text).toContain(`${scored} из ${away.length}`);
      const [[early]] = oracle('minutes');
      expect(notes('minutes')).toMatchObject({ id: 'early_away_total', text: expect.stringMatching(new RegExp(`— ${early}\\.$`)) });
      hasEarlyZero ||= early === 0;
      const [[sum]] = oracle('sum');
      expect(notes('sum')).toMatchObject({ id: 'away_total_goals', text: expect.stringContaining(`${sum} голов`) });
      const halves = new Map(oracle('halves') as [number, number][]);
      const first = halves.get(1) ?? 0, second = halves.get(2) ?? 0;
      hasEqualHalves ||= first === second;
      expect(notes('halves').id).toBe(first > second ? 'halves_first_more' : second > first ? 'halves_second_more' : 'halves_equal');

      const sample = sumExample(club);
      const bounds = [sample.team, sample.matches[0][1], sample.matches.at(-1)![1]];
      const where = 'WHERE home_team = ? AND round_no BETWEEN ? AND ?';
      const [{ values: [totals] }] = db.exec(`SELECT SUM(home_goals),COUNT(*) FROM matches ${where}`, bounds);
      expect(totals[0]).not.toBe(totals[1]);
      expect(db.exec(`SELECT * FROM matches ${where} ORDER BY round_no`, bounds)[0].values).toEqual(sample.matches);
    }
    expect(hasEarlyZero).toBe(true);
    expect(hasEqualHalves).toBe(true);
  } finally { db.close(); }
});

test('Academy accepts a missing half without requiring an explicit zero', async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  const slice: SqlSlice = { matches: [], goals: [[1, 1, 1, 'Рубин', 'away', 'ЦСКА', 51]] };
  try {
    populateSql(db, slice);
    const club = 'Рубин';
    const answers = academyAnswers(club, slice);
    const [{ columns, values }] = db.exec(sql.halves, [club]);
    expect(answers.halves).toEqual(values);
    expect(acceptsAcademyResult('halves', answers.halves, columns, values as Cell[][], false)).toBe(true);
    expect(acceptsAcademyResult('halves', answers.halves, columns, [[1, 0], [2, 1]], false)).toBe(true);
    expect(acceptsAcademyResult('halves', answers.halves, columns, [[1, 0], [1, 0], [2, 1]], false)).toBe(false);
    expect(academyNotes('halves', club, answers).find(note => note.correct)?.id).toBe('halves_second_more');
  } finally { db.close(); }
});
