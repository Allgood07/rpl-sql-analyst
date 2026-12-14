import type { Database } from "sql.js";
import type { SqlSlice } from "./season";
import { FIRST_HALF_LAST_MINUTE } from "./lesson";

export function populateSql(db: Database, { matches, goals }: SqlSlice) {
  db.run("CREATE TABLE matches (match_id INTEGER, round_no INTEGER, home_team TEXT, away_team TEXT, home_goals INTEGER, away_goals INTEGER);");
  const insert = db.prepare("INSERT INTO matches VALUES (?, ?, ?, ?, ?, ?);");
  for (const row of matches) insert.run(row);
  insert.free();
  db.run("CREATE TABLE goal_events (event_id INTEGER, match_id INTEGER, round_no INTEGER, scoring_team TEXT, venue TEXT, opponent TEXT, minute INTEGER);");
  const insertEvent = db.prepare("INSERT INTO goal_events VALUES (?, ?, ?, ?, ?, ?, ?);");
  for (const event of goals) insertEvent.run(event);
  insertEvent.free();
  db.run(`CREATE VIEW goal_halves AS
          SELECT goal_events.*, CASE WHEN minute <= ${FIRST_HALF_LAST_MINUTE} THEN 1 ELSE 2 END AS half
          FROM goal_events;`);
  db.run("PRAGMA query_only = ON;");
}
