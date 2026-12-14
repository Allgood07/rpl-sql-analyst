import { expect, test } from '@playwright/test';
import initSqlJs from 'sql.js';
import { checkEvidence, derbyFacts, evidenceRows, gradeDerby, type CaseRuns } from '../src/derby';
import { populateSql } from '../src/sql-data';
import type { Cell } from '../src/career-rules';
import type { SqlSlice } from '../src/season';

const club = 'Рубин';
const fixtures: SqlSlice['matches'] = [[1, 1, club, 'Динамо', 3, 0], [2, 2, 'Зенит', club, 0, 1], [3, 2, 'Спартак', 'Сочи', 1, 0]];
const goals: SqlSlice['goals'] = [[1, 1, 1, club, 'home', 'Динамо', 45], [2, 1, 1, club, 'home', 'Динамо', 46], [3, 1, 1, club, 'home', 'Динамо', 70], [4, 2, 2, club, 'away', 'Зенит', 90], [5, 3, 2, 'Спартак', 'home', 'Сочи', 77]];

test('Derby facts match an independent SQLite oracle across repeated, sparse, zero and equal goals', async () => {
  const SQL = await initSqlJs();
  const samples = [[goals, 1, 3, 2], [goals.slice(0, 3), 1, 2, 1], [goals.slice(0, 2), 1, 1, 1], [goals.slice(0, 1), 1, 0, 0], [goals.slice(4), 0, 0, 0]] as const;
  for (const [events, first, second, distinct] of samples) {
    const db = new SQL.Database();
    const slice = { matches: fixtures, goals: events };
    try {
      populateSql(db, slice);
      const [[a,b,c,d]] = db.exec(`SELECT
        (SELECT COUNT(*) FROM goal_events WHERE scoring_team=$team AND minute<=45),
        (SELECT COUNT(*) FROM goal_events WHERE scoring_team=$team AND minute>=46),
        (SELECT COUNT(*) FROM matches m WHERE EXISTS (SELECT 1 FROM goal_events g WHERE m.match_id=g.match_id AND g.scoring_team=$team AND g.minute>=46)),
        (SELECT COUNT(*) FROM matches WHERE $team IN (home_team, away_team));`, { $team: club })[0].values;
      expect([a,b,c,d]).toEqual([first, second, distinct, 2]);
      expect(derbyFacts(slice, club)).toEqual({ first: a, second: b, distinct: c, played: d });
      const grouped = db.exec("SELECT half AS h, COUNT(*) AS n FROM goal_halves WHERE scoring_team=? GROUP BY half ORDER BY h DESC", [club])[0];
      expect(gradeDerby({kind:'derby',opponent:club,step:'halves'},slice,grouped?.columns ?? ['h','n'],(grouped?.values ?? []) as Cell[][],false)).toBeNull();
      expect(gradeDerby({kind:'derby',opponent:club,step:'matches'},slice,['games'],[[Number(c)]],false)).toBeNull();
      if (b !== c) expect(gradeDerby({kind:'derby',opponent:club,step:'matches'},slice,['games'],[[Number(b)]],false)).not.toBeNull();
      if (c === 0) expect(gradeDerby({kind:'derby',opponent:club,step:'matches'},slice,['games'],[],false)).toBeNull();
    } finally { db.close(); }
  }
});

test('Derby evidence is tied to run and row values, including an empty result', () => {
  const run = (id: string, rows: Cell[][]) => ({ id, sql: id, result: { ok: true, message: '', kind: 'correct', correct: true, rows } });
  const runs: CaseRuns = { halves: run('halves', [[2, 3], [1, 2]]), matches: run('matches', [[1]]) };
  const proof = [...evidenceRows(runs.halves), ...evidenceRows(runs.matches)];
  expect(checkEvidence('observed', runs, proof.slice(0, 2))).toContain('разным матчам');
  expect(checkEvidence('prediction', runs, proof)).not.toBeNull();
  expect(checkEvidence('observed', { ...runs, halves: run('halves', [[1, 2], [2, 3]]) }, proof)).toBeNull();
  expect(checkEvidence('observed', { ...runs, halves: run('new-launch', [[1, 2], [2, 3]]) }, proof)).not.toBeNull();
  const empty: CaseRuns = { halves: run('empty', []), matches: run('zero', [[0]]) };
  expect(checkEvidence('observed', empty, evidenceRows(empty.matches))).not.toBeNull();
  expect(checkEvidence('observed', empty, [...evidenceRows(empty.halves), ...evidenceRows(empty.matches)])).toBeNull();
});
