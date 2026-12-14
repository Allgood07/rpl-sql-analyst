import { expect, test } from '@playwright/test';
import initSqlJs, { type Database } from 'sql.js';
import { compareReports, completeAwayRows, gradeInterview, gradeReport, internSql, populateInterview, REPORT_SAMPLE, SAMPLE_LEFT, SAMPLE_WHERE } from '../src/missing-report';
import type { Cell } from '../src/career-rules';
import { populateSql } from '../src/sql-data';
import type { SqlSlice } from '../src/season';

function query(db: Database, sql: string, bind: string[] = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(bind);
    const columns = stmt.getColumnNames(), rows: Cell[][] = [];
    while (stmt.step()) rows.push(stmt.get() as Cell[]);
    return {columns, rows};
  } finally { stmt.free(); }
}

test('Report validator and diff agree with independent SQLite facts for missing, identical, no-away and no-goal reports', async () => {
  const SQL = await initSqlJs();
  const club = 'Рубин';
  for (const [caseName, scores, missing, verdict] of [
    ['mixed', [2, 0, 1], 1, 'refuted'], ['all score', [3, 1], 0, 'confirmed'],
    ['no away', [], 0, 'insufficient'], ['no goals', [0, 0], 2, 'refuted'],
  ] as const) {
    const hosts = ['Сочи', 'Факел', 'Балтика'];
    const slice: SqlSlice = { matches: [[91, 1, club, 'Зенит', 1, 0]], goals: [[901, 91, 1, club, 'home', 'Зенит', 45]] };
    scores.forEach((n, i) => {
      const id = 15 + i * 4, round = i + 2;
      slice.matches.push([id, round, hosts[i], club, 0, n]);
      for (let j = 0; j < n; j++) slice.goals.push([id * 10 + j, id, round, club, 'away', hosts[i], 12 + j]);
    });
    const db = new SQL.Database();
    try {
      populateSql(db, slice);
      const fromCalendar = query(db, 'SELECT match_id AS x, round_no AS y, home_team AS z, away_goals AS w FROM matches WHERE away_team=? ORDER BY match_id DESC', [club]);
      const fromJoin = query(db, `SELECT m.match_id, m.round_no, m.home_team, COUNT(g.event_id) FROM matches m
        LEFT JOIN goal_events g ON m.match_id=g.match_id AND g.scoring_team=m.away_team AND g.venue='away'
        WHERE m.away_team=? GROUP BY m.match_id ORDER BY m.match_id`, [club]);
      const intern = query(db, internSql(club));
      const zeros = query(db, 'SELECT match_id FROM matches WHERE away_team=? AND away_goals=0 ORDER BY match_id', [club]);
      expect(fromCalendar.rows.length, caseName).toBe(scores.length);
      expect(fromCalendar.rows.slice().reverse()).toEqual(fromJoin.rows);
      expect(fromJoin.rows.map(r => r[3])).toEqual([...scores]);
      expect(intern.rows).toEqual(fromJoin.rows.filter(r => Number(r[3]) > 0));
      expect(completeAwayRows(slice, club)).toEqual(fromJoin.rows);
      for (const result of [fromCalendar, fromJoin]) expect(gradeReport(club, slice, result.columns, result.rows, false)).toBeNull();
      const diff = compareReports(intern.rows, fromJoin.rows);
      expect(diff.verdict).toBe(verdict);
      expect(diff.appeared.map(r => [r[0]])).toEqual(zeros.rows);
      expect(diff.appeared.length).toBe(missing);
      expect(diff.played).toBe(scores.length);
      expect(diff.scored).toBe(scores.length - missing);
      if (missing) expect(gradeReport(club, slice, intern.columns, intern.rows, false)).not.toBeNull();
      if (fromJoin.rows.length) expect(gradeReport(club, slice, fromJoin.columns, [...fromJoin.rows, fromJoin.rows[0]], false)).toContain('несколько раз');
      if (intern.rows.length) expect(gradeReport(club, slice, fromJoin.columns, fromJoin.rows.map(r => [...r.slice(0, 3), 0]), false)).not.toBeNull();
      expect(gradeReport(club, slice, fromJoin.columns, [[91, 1, club, 0]], false)).not.toBeNull();
    } finally { db.close(); }
  }
});

test('Teaching comparison exposes COUNT(*) on a preserved row and WHERE removing it', async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  try {
    populateSql(db, REPORT_SAMPLE);
    const left = query(db, SAMPLE_LEFT).rows;
    const where = query(db, SAMPLE_WHERE).rows;
    expect(left.map(r => [r[3], r[4]])).toEqual([[2, 2], [0, 1]]);
    expect(where).toEqual(left.slice(0, 1));
  } finally { db.close(); }
});

test('Interview uses its own SQLite database and accepts LEFT JOIN and NOT EXISTS', async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  try {
    populateInterview(db);
    expect(query(db, "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").rows).toEqual([['clients'], ['orders']]);
    const left = query(db, 'SELECT c.client_id, c.name FROM clients c LEFT JOIN orders o ON o.client_id=c.client_id WHERE o.order_id IS NULL ORDER BY c.client_id');
    const notExists = query(db, 'SELECT c.client_id, c.name FROM clients c WHERE NOT EXISTS(SELECT 1 FROM orders o WHERE o.client_id=c.client_id) ORDER BY c.client_id DESC');
    expect(left.rows).toEqual([[2, 'Марат'], [4, 'Олег']]);
    expect(notExists.rows).toEqual(left.rows.slice().reverse());
    for (const result of [left, notExists]) expect(gradeInterview(result.columns, result.rows, false)).toBeNull();
    const invalid = query(db, 'SELECT c.client_id, c.name FROM clients c JOIN orders o ON o.client_id=c.client_id');
    expect(gradeInterview(invalid.columns, invalid.rows, false)).not.toBeNull();
  } finally { db.close(); }
});
