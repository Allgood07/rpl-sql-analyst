import { expect, test } from '@playwright/test';
import initSqlJs from 'sql.js';
import { gradeCareer } from '../src/career-rules';
import { populateSql } from '../src/sql-data';
import { advanceRound, CLUBS, clubFixture, comparisonSeed, FIRST_PLAYED, playedSlice, ROUND_COUNT, schedule, type Seed, type SqlSlice } from '../src/season';

const seed = 'v1-generator' as const;

test('season is reproducible and each club plays precisely once per round', () => {
  expect(schedule(seed)).toEqual(schedule(seed));
  expect(playedSlice(seed, ROUND_COUNT)).toEqual(playedSlice(seed, ROUND_COUNT));
  const other = comparisonSeed(seed);
  expect(other).not.toBe(seed);
  expect({ fixtures: schedule(seed), data: playedSlice(seed, ROUND_COUNT) }).not.toEqual({ fixtures: schedule(other), data: playedSlice(other, ROUND_COUNT) });
  const fixtures = schedule(seed);
  expect(new Set(fixtures.map(m => [m.home, m.away].sort().join(':'))).size).toBe(16 * 15 / 2);
  for (let round = 1; round <= ROUND_COUNT; round++) {
    const clubs = fixtures.filter(m => m.round === round).flatMap(m => [m.home, m.away]);
    expect(clubs.sort()).toEqual(CLUBS.map(([name]) => name).sort());
  }
  for (const [club] of CLUBS) expect(clubFixture({ seed, club, played: 3 }, 4)?.round).toBe(4);
});

test('goals reconcile with scores and advancing twice with the same state is rejected', () => {
  for (const seed of ['v1-alpha', 'v1-beta', 'v1-gamma'] as Seed[]) {
    const season = playedSlice(seed, ROUND_COUNT);
    for (const [id, round, home, away, hg, ag] of season.matches) {
      const goals = season.goals.filter(goal => goal[1] === id);
      expect(hg).toBe(goals.filter(goal => goal[3] === home && goal[4] === 'home').length);
      expect(ag).toBe(goals.filter(goal => goal[3] === away && goal[4] === 'away').length);
      expect(goals.every(goal => goal[2] === round && goal[6] >= 1 && goal[6] <= 90)).toBeTruthy();
    }
    const before = { seed, club: 'Рубин', played: FIRST_PLAYED } as const;
    const played = advanceRound(before, FIRST_PLAYED)!;
    expect(played).toBe(FIRST_PLAYED + 1);
    expect(advanceRound({ ...before, played }, FIRST_PLAYED)).toBeNull();
    expect(playedSlice(seed, played).matches.filter(m => m[1] <= FIRST_PLAYED)).toEqual(playedSlice(seed, FIRST_PLAYED).matches);
  }
});

test('SQLite contains no results or events from future fixtures, including in the half view', async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  try {
    populateSql(db, playedSlice(seed, FIRST_PLAYED));
    for (const table of ['matches', 'goal_events', 'goal_halves']) {
      expect(db.exec(`SELECT COUNT(*) FROM ${table} WHERE round_no > ${FIRST_PLAYED}`)[0].values).toEqual([[0]]);
      expect(db.exec(`SELECT MAX(round_no) FROM ${table}`)[0].values).toEqual([[FIRST_PLAYED]]);
    }
    expect(db.exec('SELECT COUNT(*) FROM matches')[0].values).toEqual([[FIRST_PLAYED * 8]]);
    expect(db.exec("SELECT name FROM sqlite_master WHERE type IN ('table','view') ORDER BY name")[0].values).toEqual([['goal_events'], ['goal_halves'], ['matches']]);
    expect(() => db.run('DELETE FROM matches')).toThrow();
  } finally { db.close(); }
});

test('ranking accepts boundary ties and scouting accepts zero rows but not duplicate matches', () => {
  const slice: SqlSlice = {
    matches: [['A',5],['B',4],['C',3],['D',3],['E',2]].map(([club, goals], i) => [i+1, 1, 'Рубин', String(club), 0, Number(goals)]),
    goals: [[1, 1, 1, 'Рубин', 'home', 'A', 50], [2, 1, 1, 'Рубин', 'home', 'A', 55]],
  };
  const check = { kind: 'away' } as const;
  expect(gradeCareer(check, slice, ['team', 'total'], [['A',5],['B',4],['D',3]], false)).toBeNull();
  expect(gradeCareer(check, slice, ['team', 'total'], [['A',5],['B',4],['D',3],['C',3]], false)).toBeNull();
  expect(gradeCareer(check, slice, ['team', 'total'], [['A',5],['C',3],['D',3]], false)).not.toBeNull();
  expect(gradeCareer(check, slice, ['team', 'total'], [['B',4],['A',5],['D',3]], false)).not.toBeNull();
  const columns = ['match', 'round', 'home', 'away'];
  expect(gradeCareer({kind:'scout',opponent:'ЦСКА'}, slice, columns, [], false)).toBeNull();
  const row = [1, 1, 'Рубин', 'A'];
  expect(gradeCareer({kind:'scout',opponent:'Рубин'}, slice, columns, [row], false)).toBeNull();
  expect(gradeCareer({kind:'scout',opponent:'Рубин'}, slice, columns, [row, row], false)).not.toBeNull();
});
