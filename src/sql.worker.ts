/// <reference lib="webworker" />
import initSqlJs from "sql.js";
import sqlWasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { ALL_GOALS_BY_HALF, EXPECTED_AWAY, EXPECTED_AWAY_GOALS_TOTAL, EXPECTED_CSKA_GOALS_BY_HALF, EXPECTED_EARLY_AWAY_GOALS, FIRST_HALF_LAST_MINUTE, GOAL_EVENTS, MATCHES, type LessonId } from "./lesson";

type Cell = string | number | null;
type QueryResponse = {
  ok: boolean;
  kind: string;
  message: string;
  columns?: string[];
  rows?: Cell[][];
  truncated?: boolean;
  correct?: boolean;
};

const MAX_SQL_LENGTH = 20_000;
const MAX_ROWS = 100;

function error(kind: string, message: string): QueryResponse {
  return { ok: false, kind, message };
}

function explainSqlError(message: string, lesson: LessonId): string {
  const missingColumn = message.match(/no such column: (.+)/i)?.[1];
  if (missingColumn) return `В выбранной таблице нет столбца «${missingColumn}». Сверь название с мини-словарём. Черновик сохранён — его можно исправить и запустить снова.`;
  const missingTable = message.match(/no such table: (.+)/i)?.[1];
  if (missingTable) return `Таблица «${missingTable}» не найдена. Проверь её название в примере или словаре. Черновик сохранён.`;
  const near = message.match(/near ["'](.+?)["']:/i)?.[1];
  if (/syntax error|incomplete input|unrecognized token/i.test(message)) {
    const location = near ? ` Ошибка рядом с «${near}».` : "";
    const order = lesson === "halves" ? "SELECT → FROM → WHERE → GROUP BY" : "SELECT → FROM → WHERE";
    return `SQLite не понял запись.${location} Проверь порядок частей (${order}), скобки и кавычки. Черновик сохранён — исправь его и попробуй ещё раз.`;
  }
  return `SQLite не смог выполнить запрос: ${message}. Проверь названия таблицы и столбцов по словарю. Черновик сохранён.`;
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

function sameRows(left: Cell[][], right: Cell[][]): boolean {
  const keys = (rows: Cell[][]) => rows.map(row => JSON.stringify(row.map(String))).sort();
  return JSON.stringify(keys(left)) === JSON.stringify(keys(right));
}

function explainWrongResult(lesson: LessonId, empty: boolean, sql: string, columns: string[], rows: Cell[][]): string {
  if (lesson === "halves") {
    if (empty) return "Запрос не вернул ни одной строки. Проверь, чьи события оставляет WHERE. Нужны голы ЦСКА и дома, и в гостях.";
    if (rows.length === 1) return "Получилась одна строка. Где в результате видно отдельный итог для каждого тайма? В примере GROUP BY разделял события по таймам, а COUNT(*) считал строки внутри каждой группы.";
    if (columns.length !== 2) return `Сейчас столбцов: ${columns.length}. Для сравнения нужны два: номер тайма и число голов в этом тайме.`;
    if (sameRows(rows, ALL_GOALS_BY_HALF)) return "Эти числа совпадают с подсчётом голов всех команд. Чьи события нужно оставить через WHERE, прежде чем делить их на группы?";
    if (rows.length !== 2) return `Сейчас строк: ${rows.length}. Для сравнения нужна одна строка на каждый тайм. Проверь, по какому признаку образуются группы и что считает каждая строка результата.`;
    return "Два итога пока не совпали с задачей. Проверь порядок столбцов (сначала тайм, затем число голов), чьи события остались и учтены ли и домашние, и выездные голы.";
  }

  if (lesson === "minutes") {
    if (columns.length !== 1) return `Нужен один столбец с итоговым числом. Сейчас запрос показал ${columns.length}. Посмотри в примере, как COUNT(*) выводит один общий счёт. Черновик сохранён.`;
    if (rows.length > 1) return `COUNT(*) обычно возвращает одну строку с общим числом. Сейчас получилось ${rows.length} строк; проверь, не разделяет ли запрос счёт на группы. Черновик сохранён.`;
    const team = equalityValue(sql, "scoring_team");
    if (team && team.toLocaleUpperCase("ru-RU") !== "ЦСКА") return `Вижу, что scoring_team отбирает «${team}». Это поле означает «кто забил», а тренер спрашивает про ЦСКА. Проверь значение в этом условии. Черновик сохранён.`;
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
    if (awayTeam && awayTeam.toLocaleUpperCase("ru-RU") !== "ЦСКА") return `Условие away_team отбирает «${awayTeam}». Это поле хранит гостевую команду, а тренер спрашивает о выездах ЦСКА. Проверь значение. Черновик сохранён.`;
    const homeTeam = equalityValue(sql, "home_team");
    if (homeTeam?.toLocaleUpperCase("ru-RU") === "ЦСКА") return "Вижу условие home_team = 'ЦСКА': оно выбирает матчи, где ЦСКА играет дома. Здесь тренер спрашивает про выезды. Проверь, какую сторону матча фильтруешь. Черновик сохранён.";
    const aggregate = sql.match(/\b(SUM|COUNT)\s*\(\s*(home_goals|away_goals|\*)\s*\)/i);
    if (aggregate?.[1].toUpperCase() === "COUNT") return "В запросе COUNT: он считает строки, то есть матчи. Тренеру нужно общее количество голов — для этого складывают числа из столбца голов. Черновик сохранён.";
    if (aggregate?.[2].toLowerCase() === "home_goals") return "SUM складывает числа из home_goals — это голы хозяев. Тренер спрашивает про голы ЦСКА в гостевых матчах. Проверь столбец голов и фильтр выездов. Черновик сохранён.";
    if (empty) return "Запрос выполнился, но подходящих матчей не нашёл. Проверь, что WHERE оставляет выездные матчи ЦСКА. Черновик сохранён.";
    return "Итог не совпал с вопросом. SUM складывает значения, а WHERE выбирает матчи для суммы. Проверь столбец голов и условие, которое оставляет выезды ЦСКА. Черновик сохранён. После подходящего результата появится кнопка «Выбрать записку».";
  }

  if (columns.length !== 2) return `Для отчёта нужны два столбца: соперник и голы ЦСКА. Сейчас запрос показал ${columns.length}. Сверь SELECT с примером; черновик сохранён.`;
  if (empty) return "Запрос выполнился, но матчей не найдено. away_team хранит гостевую команду; проверь это поле и значение ЦСКА в WHERE. Черновик сохранён.";
  if (rows.length < EXPECTED_AWAY.length) return `Нашлось ${rows.length} строк, а нужно проверить все ${EXPECTED_AWAY.length} выездных матчей. WHERE отбирает строки: проверь, не исключил ли фильтр часть выездов. Черновик сохранён.`;
  if (rows.length > EXPECTED_AWAY.length) return `Нашлось ${rows.length} строк, больше числа выездов ЦСКА (${EXPECTED_AWAY.length}). Проверь, что WHERE оставляет только матчи, в которых ЦСКА был гостем. Черновик сохранён.`;
  const expectedOpponents = new Set(EXPECTED_AWAY.map(([opponent]) => String(opponent)));
  const sameOpponents = rows.every(row => expectedOpponents.has(String(row[0]))) && new Set(rows.map(row => String(row[0]))).size === expectedOpponents.size;
  if (sameOpponents) return "Соперники в строках похожи на нужные, но числа голов отличаются. Для гостевой команды голы записаны отдельно от голов хозяев. Проверь выбранный столбец в SELECT. Черновик сохранён.";
  return "Часть результата не совпала с выездами ЦСКА. Проверь WHERE: он должен отбирать матчи, где ЦСКА — гости; затем сверь соперника и гостевые голы. Черновик сохранён.";
}

function isReadQuery(sql: string): boolean {
  // Пропускаем комментарии перед первым ключевым словом, остальное проверяет SQLite.
  const firstToken = sql
    .replace(/^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, "")
    .match(/^[A-Za-z]+/)?.[0]
    .toUpperCase();
  return firstToken === "SELECT" || firstToken === "WITH";
}

async function execute(sql: string, lesson: LessonId): Promise<QueryResponse> {
  if (!sql.trim()) return error("empty_query", "Сначала напиши запрос в редакторе.");
  if (sql.length > MAX_SQL_LENGTH) return error("error", "Запрос слишком длинный. Попробуй короче.");
  if (!isReadQuery(sql)) return error("error", "В этом упражнении можно читать данные запросом SELECT.");

  const SQL = await initSqlJs({ locateFile: () => sqlWasmUrl });
  const db = new SQL.Database();
  try {
    db.run("CREATE TABLE matches (match_id INTEGER, round_no INTEGER, home_team TEXT, away_team TEXT, home_goals INTEGER, away_goals INTEGER);");
    const insert = db.prepare("INSERT INTO matches VALUES (?, ?, ?, ?, ?, ?);");
    for (const row of MATCHES) insert.run(row);
    insert.free();
    db.run("CREATE TABLE goal_events (event_id INTEGER, match_id INTEGER, round_no INTEGER, scoring_team TEXT, venue TEXT, opponent TEXT, minute INTEGER);");
    const insertEvent = db.prepare("INSERT INTO goal_events VALUES (?, ?, ?, ?, ?, ?, ?);");
    for (const event of GOAL_EVENTS) insertEvent.run(event);
    insertEvent.free();
    db.run(`CREATE VIEW goal_halves AS
            SELECT goal_events.*, CASE WHEN minute <= ${FIRST_HALF_LAST_MINUTE} THEN 1 ELSE 2 END AS half
            FROM goal_events;`);
    db.run("PRAGMA query_only = ON;");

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

      const expectedRows: Record<LessonId, Cell[][]> = {
        away: EXPECTED_AWAY,
        minutes: [[EXPECTED_EARLY_AWAY_GOALS]],
        sum: [[EXPECTED_AWAY_GOALS_TOTAL]],
        halves: EXPECTED_CSKA_GOALS_BY_HALF,
      };
      const expected = expectedRows[lesson];
      const correct = !truncated && columns.length === expected[0].length && sameRows(rows, expected);
      const successMessages: Record<LessonId, string> = {
        away: "Отлично: соперник и голы ЦСКА показаны для всех выездов.",
        minutes: "Верно: результат показывает число голов в заданном интервале.",
        sum: "Верно: показана сумма голов ЦСКА во всех выездных матчах.",
        halves: "Верно: есть отдельный итог для каждого тайма. Сравни числа голов, прежде чем выбрать вывод для штаба.",
      };
      return {
        ok: true,
        columns,
        rows,
        truncated,
        correct,
        kind: correct ? "correct" : rows.length === 0 ? "empty_result" : "wrong_result",
        message: correct ? successMessages[lesson] : explainWrongResult(lesson, rows.length === 0, sql, columns, rows),
      };
    } finally {
      statement.free();
    }
  } finally {
    db.close();
  }
}

self.onmessage = async (event: MessageEvent<{ sql: string; lesson: LessonId }>) => {
  const { sql, lesson } = event.data;
  try {
    self.postMessage(await execute(sql, lesson));
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : String(caught);
    self.postMessage(error("error", explainSqlError(message, lesson)));
  }
};
