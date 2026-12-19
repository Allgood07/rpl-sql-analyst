/// <reference lib="webworker" />
import initSqlJs from "sql.js";
import sqlWasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { GOAL_EVENTS, MATCHES, type LessonId } from "./lesson";
import { academyAnswers, acceptsAcademyResult, byHalf, sameRows } from "./academy-rules";
import type { Club } from "./season";

import { gradeCareer, type Cell } from "./career-rules";
import { gradeDerby } from "./derby";
import { gradeInterview, gradeReport, populateInterview } from "./missing-report";
import type { QueryResult as QueryResponse, SqlRequest } from "./sql-client";
import { populateSql } from "./sql-data";

const MAX_SQL_LENGTH = 20_000;
const MAX_ROWS = 100;

function error(kind: string, message: string): QueryResponse {
  return { ok: false, kind, message };
}

function explainSqlError(message: string, lesson?: LessonId): string {
  const missingColumn = message.match(/no such column: (.+)/i)?.[1];
  if (missingColumn) return `В выбранной таблице нет столбца «${missingColumn}». Сверь заголовки в панели «Таблицы базы». Черновик сохранён — его можно исправить и запустить снова.`;
  const missingTable = message.match(/no such table: (.+)/i)?.[1];
  if (missingTable) return `Таблица «${missingTable}» не найдена. Проверь её название в панели «Таблицы базы». Черновик сохранён.`;
  const near = message.match(/near ["'](.+?)["']:/i)?.[1];
  if (/syntax error|incomplete input|unrecognized token/i.test(message)) {
    const location = near ? ` Ошибка рядом с «${near}».` : "";
    const order = lesson === "halves" ? "SELECT → FROM → WHERE → GROUP BY" : "SELECT → FROM → WHERE";
    return `SQLite не понял запись.${location} Проверь порядок частей (${order}), скобки и кавычки. Черновик сохранён — исправь его и попробуй ещё раз.`;
  }
  return `SQLite не смог выполнить запрос: ${message}. Проверь названия в панели «Таблицы базы». Черновик сохранён.`;
}

function equalityValue(sql: string, column: string): string | undefined {
  const match = sql.match(new RegExp(`\\b${column}\\b\\s*=\\s*'([^']*)'`, "i"));
  return match?.[1];
}

function minuteRange(sql: string): [number, number] | null {
  const between = sql.match(/\bminute\s+BETWEEN\s+(\d+)\s+AND\s+(\d+)/i);
  if (between) return [Number(between[1]), Number(between[2])];
  const lower = sql.match(/\bminute\s*(>=|>)\s*(\d+)/i);
  const upper = sql.match(/\bminute\s*(<=|<)\s*(\d+)/i);
  if (lower && upper) {
    return [Number(lower[2]) + (lower[1] === ">" ? 1 : 0), Number(upper[2]) - (upper[1] === "<" ? 1 : 0)];
  }
  return null;
}

function explainWrongResult(lesson: LessonId, club: Club, answers: ReturnType<typeof academyAnswers>, sql: string, columns: string[], rows: Cell[][]): string {
  const empty = rows.length === 0;
  const name = `«${club}»`;
  if (lesson === "halves") {
    const team = equalityValue(sql, "scoring_team");
    if (team && team.toLocaleUpperCase("ru-RU") !== club.toLocaleUpperCase("ru-RU")) return `Условие scoring_team отбирает команду «${team}». Для сравнения таймов нужны голы команды ${name}. Черновик сохранён.`;
    if (empty) return `Запрос не вернул ни одной строки. Проверь, чьи события оставляет WHERE. Нужны голы команды ${name} и дома, и в гостях.`;
    if (rows.length === 1 && answers.halves.length > 1) return "Получилась одна строка. Где в результате видно разбивку по таймам? В примере GROUP BY делил события на группы, а COUNT(*) считал строки внутри каждой группы.";
    if (columns.length !== 2) return `Сейчас столбцов: ${columns.length}. Для сравнения нужны два: номер тайма и число голов в этом тайме.`;
    if (sameRows(rows, byHalf(GOAL_EVENTS))) return `Эти числа совпадают с подсчётом голов всех команд. Как оставить только голы команды ${name} перед группировкой?`;
    if (rows.length > 2) return `Сейчас строк: ${rows.length}. Проверь, по какому признаку образуются группы. Если в тайме голов не было, отдельную строку добавлять не нужно.`;
    return "Два итога пока не совпали с задачей. Проверь порядок столбцов (сначала тайм, затем число голов), чьи события остались и учтены ли и домашние, и выездные голы.";
  }

  if (lesson === "minutes") {
    if (columns.length !== 1) return `Нужен один столбец с итоговым числом. Сейчас запрос показал ${columns.length}. Посмотри в примере, как COUNT(*) выводит один общий счёт. Черновик сохранён.`;
    if (rows.length > 1) return `COUNT(*) обычно возвращает одну строку с общим числом. Сейчас получилось ${rows.length} строк; проверь, не разделяет ли запрос счёт на группы. Черновик сохранён.`;
    const team = equalityValue(sql, "scoring_team");
    if (team && team.toLocaleUpperCase("ru-RU") !== club.toLocaleUpperCase("ru-RU")) return `Вижу, что scoring_team отбирает «${team}». Это поле означает «кто забил», а тренер спрашивает про команду ${name}. Проверь значение в этом условии. Черновик сохранён.`;
    const venue = equalityValue(sql, "venue");
    if (venue?.toLowerCase() === "home") return `Вижу условие venue = 'home': оно выбирает голы дома. В задании нужны выездные голы. В таблице home значит «дома», away — «в гостях». Проверь условие venue. Черновик сохранён.`;
    if (venue && venue.toLowerCase() !== "away") return `Значение venue «${venue}» не обозначает гостевой матч. В таблице home значит «дома», away — «в гостях». Проверь этот фильтр. Черновик сохранён.`;
    const range = minuteRange(sql);
    if (range && (range[0] !== 1 || range[1] !== 15)) return `Сейчас фильтр minute охватывает минуты ${range[0]}–${range[1]}; вопрос тренера — про интервал с 1-й по 15-ю включительно. Проверь границы минут. Черновик сохранён.`;
    if (empty) return "Запрос выполнился, но не нашёл событий. Проверь, что после WHERE одновременно отбираются нужная команда, сторона матча и интервал минут. Черновик сохранён.";
    return "Запрос выполнился, но итог не совпал с вопросом тренера. COUNT(*) считает строки, а AND соединяет условия: проверь, что нужные фильтры применяются одновременно. Черновик сохранён. После подходящего результата появится кнопка «Выбрать записку».";
  }

  if (lesson === "sum") {
    if (columns.length !== 1) return `Нужен один столбец с итоговой суммой, а запрос показал ${columns.length}. В примере SUM(...) возвращает одно число. Черновик сохранён.`;
    if (rows.length > 1) return `SUM обычно даёт одну строку с итогом. Сейчас получилось ${rows.length} строк; проверь, не разделяет ли запрос матчи на группы. Черновик сохранён.`;
    const awayTeam = equalityValue(sql, "away_team");
    if (awayTeam && awayTeam.toLocaleUpperCase("ru-RU") !== club.toLocaleUpperCase("ru-RU")) return `Условие away_team отбирает «${awayTeam}». Это поле хранит гостевую команду, а тренер спрашивает о выездах команды ${name}. Проверь значение. Черновик сохранён.`;
    const homeTeam = equalityValue(sql, "home_team");
    if (homeTeam?.toLocaleUpperCase("ru-RU") === club.toLocaleUpperCase("ru-RU")) return `Вижу условие home_team = '${club}': оно выбирает домашние матчи команды ${name}. Здесь тренер спрашивает про выезды. Проверь, какую сторону матча фильтруешь. Черновик сохранён.`;
    const aggregate = sql.match(/\b(SUM|COUNT)\s*\(\s*(home_goals|away_goals|\*)\s*\)/i);
    if (aggregate?.[1].toUpperCase() === "COUNT") return "В запросе COUNT: он считает строки, то есть матчи. Тренеру нужно общее количество голов — для этого складывают числа из столбца голов. Черновик сохранён.";
    if (aggregate?.[2].toLowerCase() === "home_goals") return `SUM складывает числа из home_goals — это голы хозяев. Тренер спрашивает про голы команды ${name} в гостевых матчах. Проверь столбец голов и фильтр выездов. Черновик сохранён.`;
    if (empty) return `Запрос выполнился, но подходящих матчей не нашёл. Проверь, что WHERE оставляет выездные матчи команды ${name}. Черновик сохранён.`;
    return `Итог не совпал с вопросом. SUM складывает значения, а WHERE выбирает матчи для суммы. Проверь столбец голов и условие, которое оставляет выезды команды ${name}. Черновик сохранён. После подходящего результата появится кнопка «Выбрать записку».`;
  }

  if (columns.length !== 2) return `Для отчёта нужны два столбца: соперник и голы команды ${name}. Сейчас запрос показал ${columns.length}. Сверь SELECT с примером; черновик сохранён.`;
  const awayTeam = equalityValue(sql, "away_team");
  if (awayTeam && awayTeam.toLocaleUpperCase("ru-RU") !== club.toLocaleUpperCase("ru-RU")) return `Условие away_team отбирает выезды команды «${awayTeam}», а нужны выезды команды ${name}. Черновик сохранён.`;
  if (empty) return `Запрос выполнился, но матчей не найдено. away_team хранит гостевую команду; проверь это поле и название ${name} в WHERE. Черновик сохранён.`;
  if (rows.length < answers.away.length) return `Нашлось ${rows.length} строк, а нужно проверить все ${answers.away.length} выездных матчей. WHERE отбирает строки: проверь, не исключил ли фильтр часть выездов. Черновик сохранён.`;
  if (rows.length > answers.away.length) return `Нашлось ${rows.length} строк, больше числа выездов команды ${name} (${answers.away.length}). Проверь, что WHERE оставляет только её гостевые матчи. Черновик сохранён.`;
  const expectedOpponents = new Set(answers.away.map(([opponent]) => opponent));
  const sameOpponents = rows.every(row => expectedOpponents.has(String(row[0]))) && new Set(rows.map(row => String(row[0]))).size === expectedOpponents.size;
  if (sameOpponents) return "Соперники в строках похожи на нужные, но числа голов отличаются. Для гостевой команды голы записаны отдельно от голов хозяев. Проверь выбранный столбец в SELECT. Черновик сохранён.";
  return `Часть результата не совпала с выездами команды ${name}. Проверь WHERE: он должен отбирать матчи, где она была гостем; затем сверь соперника и гостевые голы. Черновик сохранён.`;
}

function isReadQuery(sql: string): boolean {
  // Пропускаем комментарии перед первым ключевым словом, остальное проверяет SQLite.
  const firstToken = sql
    .replace(/^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, "")
    .match(/^[A-Za-z]+/)?.[0]
    .toUpperCase();
  return firstToken === "SELECT" || firstToken === "WITH";
}

async function execute(request: SqlRequest): Promise<QueryResponse> {
  const { sql } = request;
  if (!sql.trim()) return error("empty_query", "Сначала напиши запрос в редакторе.");
  if (sql.length > MAX_SQL_LENGTH) return error("error", "Запрос слишком длинный. Попробуй короче.");
  if (!isReadQuery(sql)) return error("error", "В этом упражнении можно читать данные запросом SELECT.");

  const SQL = await initSqlJs({ locateFile: () => sqlWasmUrl });
  const db = new SQL.Database();
  try {
    if ("interview" in request) populateInterview(db);
    else populateSql(db, "lesson" in request ? { matches: MATCHES, goals: GOAL_EVENTS } : request.slice);

    const statements = db.iterateStatements(sql);
    const first = statements.next();
    if (first.done) return error("empty_query", "Сначала напиши запрос в редакторе.");
    const second = statements.next();
    if (!second.done) {
      second.value.free();
      return error("error", "Запусти один запрос за раз.");
    }
    const statement = db.prepare(sql);

    try {
      const columns = statement.getColumnNames();
      if (!columns.length) return error("error", "Нужен запрос, который показывает результат таблицей.");
      if (columns.length > 32) return error("error", "Слишком много столбцов в результате. Оставь только нужные.");

      const rows: Cell[][] = [];
      while (statement.step()) {
        rows.push(statement.get().map(value => value instanceof Uint8Array ? Array.from(value).join(",") : value));
        if (rows.length > MAX_ROWS) break;
      }
      const truncated = rows.length > MAX_ROWS;
      if (truncated) rows.pop();

      if ("interview" in request) {
        const feedback = gradeInterview(columns, rows, truncated);
        return { ok: true, columns, rows, truncated, correct: !feedback, kind: feedback ? "query" : "correct", message: feedback ?? "Результат верен: показаны клиенты без заказов." };
      }
      if ("slice" in request) {
        const feedback = !request.check ? null
          : request.check.kind === "derby" ? gradeDerby(request.check, request.slice, columns, rows, truncated)
          : request.check.kind === "missing-report" ? gradeReport(request.check.opponent, request.slice, columns, rows, truncated)
          : gradeCareer(request.check, request.slice, columns, rows, truncated);
        const correct = Boolean(request.check && feedback === null);
        return { ok: true, columns, rows, truncated, correct, kind: correct ? "correct" : "query",
          message: feedback ?? (correct ? "Результат отвечает вопросу штаба. Сверь таблицу и отправь записку." : "Результат текущего запроса SQLite.") };
      }
      const { lesson, club } = request;
      const answers = academyAnswers(club);
      const correct = acceptsAcademyResult(lesson, answers[lesson], columns, rows, truncated);
      const name = `«${club}»`;
      const successMessages: Record<LessonId, string> = {
        away: `Отлично: соперник и голы команды ${name} показаны для всех выездов.`,
        minutes: `Верно: посчитаны гостевые голы команды ${name} в заданном интервале.`,
        sum: `Верно: показана сумма голов команды ${name} во всех выездных матчах.`,
        halves: `Верно: результат показывает голы команды ${name} по таймам. Если тайм отсутствует, голов в нём не было.`,
      };
      return {
        ok: true,
        columns,
        rows,
        truncated,
        correct,
        kind: correct ? "correct" : rows.length === 0 ? "empty_result" : "wrong_result",
        message: correct ? successMessages[lesson] : explainWrongResult(lesson, club, answers, sql, columns, rows),
      };
    } finally {
      statement.free();
    }
  } finally {
    db.close();
  }
}

self.onmessage = async (event: MessageEvent<SqlRequest>) => {
  try {
    self.postMessage(await execute(event.data));
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : String(caught);
    self.postMessage(error("error", explainSqlError(message, "lesson" in event.data ? event.data.lesson : undefined)));
  }
};
