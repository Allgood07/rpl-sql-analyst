import { test, expect } from "@playwright/test";
import initSqlJs from "sql.js";
import {
  assignment,
  COURSE_LENGTH,
  controlAssignment,
  gradeAssignment,
  startRound,
} from "../src/course-data";
import { populateSql } from "../src/sql-data";
import { CLUBS, type Seed } from "../src/season";

test("Параметры курса меняют условия; примеры исполняются на срезе задания, награда не раскрывается раньше", async () => {
  const SQL = await initSqlJs();
  const starts = new Set<number>(),
    prompts = new Set<string>(),
    orders = new Set<number>();
  for (let j = 0; j < 24; j++) {
    const seed: Seed = `v1-course${j}`,
      club = CLUBS[j % 16][0];
    starts.add(startRound(seed));
    prompts.add(assignment(seed, "Сочи", 0).prompt);
    for (let i = 0; i < COURSE_LENGTH; i++) {
      const task = assignment(seed, club, i);
      expect(task.round).toBeLessThan(15);
      expect(Math.max(...task.data.matches.map((m) => m[1]))).toBe(task.round);
      expect(task.choices).toHaveLength(4);
      expect(new Set(task.choices.map((c) => c.text)).size).toBe(4);
      orders.add(task.choices.findIndex((c) => c.id === 0));
      expect(task.peer).not.toBe(club);
      for (const evaluated of [task, controlAssignment(seed, club, i, task)]) {
        const db = new SQL.Database();
        try {
          populateSql(db, evaluated.data);
          const res = db.exec(task.exampleSql);
          if (res.length) {
            expect(res[0].columns).toHaveLength(task.columns);
          }
          const p = task.prompt;
          const home = p.includes("дома"),
            side = home ? "home" : "away",
            other = home ? "away" : "home";
          const goals =
            (p.includes("пропущенные") || p.includes("пропустила")
              ? other
              : side) + "_goals";
          let q: string;
          if (i < 3)
            q = `SELECT ${p.includes("номер тура") ? "round_no" : other + "_team"}, ${goals} FROM matches WHERE ${side}_team='${club}'`;
          else if (i < 6) {
            const m = p.match(/с (\d+)-й по (\d+)-ю/)!;
            q = `SELECT COUNT(*) FROM goal_events WHERE minute BETWEEN ${m[1]} AND ${m[2]} AND scoring_team='${club}' ${p.includes("во всех матчах") ? "" : `AND venue='${side}'`}`;
          } else if (i < 8)
            q = `SELECT SUM(${goals}) FROM matches WHERE ${side}_team='${club}'`;
          else {
            const group = p.includes("home/away") ? "venue" : "half";
            q = `SELECT ${group},COUNT(*) FROM goal_halves WHERE scoring_team='${club}' GROUP BY 1`;
          }
          const stmt = db.prepare(q);
          try {
            const rows: (string | number | null)[][] = [];
            while (stmt.step())
              rows.push(stmt.get() as (string | number | null)[]);
            expect(
              gradeAssignment(evaluated, {
                ok: true,
                kind: "query",
                message: "",
                columns: stmt.getColumnNames(),
                rows,
              }),
            ).toBe(true);
          } finally {
            stmt.free();
          }
        } finally {
          db.close();
        }
      }
    }
  }
  expect(starts.size).toBe(3);
  expect(prompts.size).toBeGreaterThan(1);
  expect(orders.size).toBe(4);
});
