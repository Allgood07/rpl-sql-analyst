import type { CareerCheck, Cell } from "./career-rules";
import type { DerbyCheck } from "./derby";
import type { ReportCheck } from "./missing-report";
import type { LessonId } from "./lesson";
import type { Club, SqlSlice } from "./season";

export type QueryResult = { ok: boolean; kind: string; message: string; columns?: string[]; rows?: Cell[][]; truncated?: boolean; correct?: boolean };
export type SqlTarget = { lesson: LessonId; club: Club } | { slice: SqlSlice; check?: CareerCheck | DerbyCheck | ReportCheck } | { interview: true };
export type SqlRequest = { sql: string } & SqlTarget;

export function runSql(sql: string, target: SqlTarget): Promise<QueryResult> {
  return new Promise(resolve => {
    const worker = new Worker(new URL("./sql.worker.ts", import.meta.url), { type: "module" });
    const finish = (result: QueryResult) => {
      window.clearTimeout(timeout);
      worker.terminate();
      resolve(result);
    };
    const timeout = window.setTimeout(() => finish({ ok: false, kind: "timeout", message: "Запрос занял слишком много времени. Упрости его и попробуй снова." }), 2_000);
    worker.onmessage = (event: MessageEvent<QueryResult>) => finish(event.data);
    worker.onerror = () => finish({ ok: false, kind: "error", message: "Локальный SQLite не смог запустить запрос. Черновик сохранён." });
    worker.postMessage({ sql, ...target } satisfies SqlRequest);
  });
}

export function isRunCurrent<T extends { sql: string; stale: boolean; result: QueryResult }>(run: T | null, sql: string) {
  return Boolean(run && !run.stale && run.sql === sql && run.result.ok && run.result.correct);
}
