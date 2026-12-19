import {
  CLUBS,
  playedSlice,
  type Club,
  type Seed,
  type SqlSlice,
} from "./season";
import { sameRows } from "./academy-rules";
import type { Cell } from "./career-rules";
import type { QueryResult } from "./sql-client";

const topics = [
  "Выборка",
  "Выборка",
  "Выборка",
  "Подсчёт",
  "Подсчёт",
  "Подсчёт",
  "Сумма",
  "Сумма",
  "Группировка",
  "Группировка",
];
export const COURSE_LENGTH = topics.length;
export const coachReaction = [
  "Размечу соперников в плане подготовки по твоей выборке.",
  "На установке разберём именно эти встречи, а не весь календарь.",
  "По твоему списку туров выберу игры для видеоразбора.",
  "Включу отмеченный интервал в план разбора голов.",
  "Проверим на видео, как команда играет в эти минуты.",
  "Добавлю этот отрезок игры в упражнение на тренировке.",
  "Сверю общий итог с планом на следующий матч.",
  "Использую сумму в отчёте штаба, отдельно от числа встреч.",
  "Сравню группы на установке — не буду судить по одному эпизоду.",
  "Разберём различия между группами с командой перед матчем.",
];
function numericChoices(
  actual: number,
  alternatives: number[],
  text: (value: number) => string,
) {
  return [
    ...new Set(
      [actual, ...alternatives, actual + 1, actual + 2, actual + 3].filter(
        (n) => Number.isInteger(n) && n >= 0,
      ),
    ),
  ]
    .slice(0, 4)
    .map(text);
}
function roll(key: string, n: number) {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) % n;
}
export const startRound = (seed: Seed) => 3 + roll(`${seed}:start`, 3);
export function assignment(
  seed: Seed,
  club: Club,
  index: number,
  validationData?: SqlSlice,
) {
  const round = startRound(seed) + index,
    data = validationData ?? playedSlice(seed, round),
    key = `${seed}:${club}:${index}`,
    topic = topics[index];
  const home = (roll(seed + club + ":side", 2) + index) % 2 === 0,
    place = home ? "дома" : "в гостях",
    team = home ? "home_team" : "away_team";
  const conceded = (roll(seed + club + ":measure", 2) + index) % 2 === 0,
    goals = home !== conceded ? "home_goals" : "away_goals",
    metric = conceded ? "пропущенные" : "забитые";
  const otherSide = home ? "away" : "home",
    otherPlace = home ? "в гостях" : "дома";
  const exampleGoal = goals === "home_goals" ? "away_goals" : "home_goals";
  const peers = CLUBS.map((x) => x[0]).filter(
    (c) => c !== club && data.matches.some((m) => m[home ? 3 : 2] === c),
  );
  const contrasting = peers.filter((c) => {
    const ms = data.matches.filter((m) => m[home ? 3 : 2] === c);
    return (
      ms.reduce((s, m) => s + m[exampleGoal === "away_goals" ? 5 : 4], 0) !==
      ms.length
    );
  });
  const pool =
      index >= 6 && index < 8 && contrasting.length ? contrasting : peers,
    peer = pool[roll(key + ":example", pool.length)];
  const duration = [15, 30, 45][roll(key + ":span", 3)],
    late = (roll(seed + club + ":interval", 2) + index) % 2 === 0,
    lo = late ? 91 - duration : 1,
    hi = late ? 90 : duration;
  const venueGroup = (roll(seed + club + ":group", 2) + index) % 2 === 0;
  const matches = data.matches.filter((m) => m[home ? 2 : 3] === club),
    events = data.goals.filter((g) => g[3] === club);
  let title: string,
    prompt: string,
    examplePrompt: string,
    hint: string,
    exampleSql: string,
    rows: Cell[][],
    columns: number,
    options: string[];
  if (index < 3) {
    const byRound = index === 2;
    title = `${conceded ? "Оборона" : "Атака"} ${place} · ${byRound ? "по турам" : "по соперникам"}`;
    prompt = `Для команды «${club}» ${place} покажи ${byRound ? "номер тура" : "название соперника"} и ${metric} голы в каждом матче. Именно в таком порядке.`;
    examplePrompt = `Покажи ${byRound ? "тур" : "соперника"} и ${metric} голы «${peer}» ${otherPlace}.`;
    exampleSql = `SELECT ${byRound ? "round_no" : team}, ${exampleGoal}\nFROM matches\nWHERE ${otherSide}_team = '${peer}';`;
    hint = `FROM указывает таблицу матчей. WHERE оставляет нужную команду на выбранной стороне поля. SELECT выводит два запрошенных столбца.`;
    rows = matches.map((m) => [
      byRound ? m[1] : m[home ? 3 : 2],
      m[goals === "home_goals" ? 4 : 5],
    ]);
    columns = 2;
    const scored = rows.filter((r) => Number(r[1]) > 0).length;
    options = [
      `Из ${rows.length} матчей ${place} показатель «${metric} голы» был больше нуля в ${scored}.`,
      `Показатель был равен нулю во всех ${rows.length + 1} матчах выборки.`,
      `В выборке ${place} на одну строку больше: ${rows.length + 1} матчей.`,
      `В ${scored + 1} матчах выборки показатель был больше нуля.`,
    ];
  } else if (index < 6) {
    const withVenue = index !== 3,
      side = home ? "home" : "away";
    title = `Голы с ${lo}-й по ${hi}-ю минуту`;
    prompt = `Сколько голов забила команда «${club}» ${withVenue ? place : "во всех матчах"} с ${lo}-й по ${hi}-ю минуту включительно? Верни одно число.`;
    examplePrompt = `Сколько голов забил клуб «${peer}» ${withVenue ? place : "во всех матчах"} с ${late ? 1 : 91 - duration}-й по ${late ? duration : 90}-ю минуту?`;
    exampleSql = `SELECT COUNT(*) AS goals\nFROM goal_events\nWHERE scoring_team = '${peer}'${withVenue ? ` AND venue = '${side}'` : ""}\n  AND minute BETWEEN ${late ? 1 : 91 - duration} AND ${late ? duration : 90};`;
    hint =
      "Одна строка goal_events — один гол. BETWEEN включает обе границы; COUNT(*) считает оставшиеся события.";
    const n = events.filter(
      (g) => (!withVenue || g[4] === side) && g[6] >= lo && g[6] <= hi,
    ).length;
    rows = [[n]];
    columns = 1;
    options = numericChoices(
      n,
      [
        events.length,
        events.filter((g) => g[6] >= lo && g[6] <= hi).length,
        new Set(events.map((g) => g[1])).size,
        n - 1,
      ],
      (v) => `Голы команды в указанном интервале: ${v}.`,
    );
  } else if (index < 8) {
    title = `Суммарные ${metric} голы`;
    prompt = `Сколько всего команда «${club}» ${conceded ? "пропустила" : "забила"} ${place}? Сложи голы по сыгранным матчам. Верни один итог.`;
    examplePrompt = `Сложи ${metric} голы «${peer}» ${otherPlace}.`;
    exampleSql = `SELECT SUM(${exampleGoal}) AS total\nFROM matches\nWHERE ${otherSide}_team = '${peer}';`;
    hint =
      "SUM складывает значения одного столбца; COUNT(*) посчитал бы сами встречи.";
    const n = matches.reduce(
      (s, m) => s + m[goals === "home_goals" ? 4 : 5],
      0,
    );
    rows = [[matches.length ? n : null]];
    columns = 1;
    options = numericChoices(
      n,
      [
        matches.length,
        matches.filter((m) => m[goals === "home_goals" ? 4 : 5] > 0).length,
        matches.reduce((s, m) => s + m[goals === "home_goals" ? 5 : 4], 0),
        n - 1,
      ],
      (v) => `Сумма голов ${place}: ${v}.`,
    );
    if (!matches.length) options[0] = "Матчей на этой стороне пока нет.";
  } else {
    const col = venueGroup ? "venue" : "half",
      table = venueGroup ? "goal_events" : "goal_halves";
    title = venueGroup ? "Голы дома и на выезде" : "Голы по таймам";
    prompt = `Раздели голы команды «${club}» ${venueGroup ? "по месту игры (home/away)" : "по таймам (1/2)"}. Покажи ${col} и количество голов в каждой группе. Отсутствующие группы можно не выводить.`;
    examplePrompt = `Посчитай голы «${peer}» отдельно для каждой группы (${col}).`;
    exampleSql = `SELECT ${col}, COUNT(*) AS goals\nFROM ${table}\nWHERE scoring_team = '${peer}'\nGROUP BY ${col};`;
    hint =
      "WHERE отбирает события команды. GROUP BY разделяет их, COUNT(*) считает внутри каждой группы.";
    const counts = new Map<number | string, number>();
    for (const g of events) {
      const k = venueGroup ? g[4] : g[6] <= 45 ? 1 : 2;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    rows = Array.from(counts);
    columns = 2;
    const a = counts.get(venueGroup ? "home" : 1) ?? 0,
      b = counts.get(venueGroup ? "away" : 2) ?? 0;
    const claims = [
      `${venueGroup ? "Дома" : "В первом тайме"} забито больше.`,
      `${venueGroup ? "В гостях" : "Во втором тайме"} забито больше.`,
      "В обеих группах забито поровну.",
    ];
    const c = a > b ? 0 : b > a ? 1 : 2;
    options = [
      claims[c],
      ...claims.filter((_, i) => i !== c),
      `Суммарно по обеим группам забито ${a + b + 1} гол(ов).`,
    ];
  }
  const choices = options
    .map((text, id) => ({ id, text }))
    .sort(
      (a, b) => roll(key + ":" + a.id, 100000) - roll(key + ":" + b.id, 100000),
    );
  return {
    round,
    data,
    topic,
    lo,
    hi,
    title,
    prompt,
    examplePrompt,
    hint,
    exampleSql,
    peer,
    rows,
    columns,
    choices,
    venueGroup,
  };
}
// Independent training fixtures with consistent match scores, event IDs and venues.
// Every interval contains events on BOTH endpoints at home and away. The visible
// season and the player's saved evidence never use these rows.
export function controlAssignment(
  seed: Seed,
  club: Club,
  index: number,
  visible: ReturnType<typeof assignment>,
) {
  const [a, b, c, d] = CLUBS.map(([name]) => name).filter(
    (name) => name !== club,
  );
  const { lo, hi, round } = visible;
  const make = (extra: number[]) => {
    const data: SqlSlice = { matches: [], goals: [] };
    const match = (
      tour: number,
      home: Club,
      away: Club,
      h: number[],
      v: number[],
    ) => {
      const id = data.matches.length + 1;
      data.matches.push([id, tour, home, away, h.length, v.length]);
      for (const side of ["home", "away"] as const) {
        for (const minute of side === "home" ? h : v)
          data.goals.push([
            data.goals.length + 1,
            id,
            tour,
            side === "home" ? home : away,
            side,
            side === "home" ? away : home,
            minute,
          ]);
      }
    };
    const outside = lo === 1 ? hi + 1 : lo - 1;
    match(
      round - 2,
      club,
      a,
      [lo, hi, outside, 1, 90, ...extra],
      [lo, hi, ...extra],
    );
    match(
      round - 1,
      b,
      club,
      [lo, hi, hi, outside, ...extra],
      [lo, hi, hi, ...extra],
    );
    match(round, club, c, [], [hi]);
    match(round, a, d, [lo], [hi]);
    return assignment(seed, club, index, data);
  };
  const trial = make([]);
  return sameRows(trial.rows, visible.rows) ? make([lo, hi]) : trial;
}

export function wrongCourseResult(
  t: ReturnType<typeof assignment>,
  r: QueryResult,
) {
  if (r.truncated)
    return "Результат слишком большой. Проверь отбор строк перед подсчётом.";
  if (r.columns?.length !== t.columns)
    return `Нужно столбцов: ${t.columns}. В твоём результате: ${r.columns?.length ?? 0}. Сверь список после SELECT с вопросом тренера.`;
  if (t.columns === 1 && r.rows?.length !== 1)
    return `Нужен один итог — одна строка. В твоём результате строк: ${r.rows?.length ?? 0}. Проверь, считаешь ли ты общий итог, а не выводишь отдельные события или группы.`;
  if (t.topic === "Выборка" && r.rows?.length !== t.rows.length)
    return "Число строк не совпало с выборкой тренера. Проверь команду и сторону поля в условии отбора.";
  return `Форма таблицы подходит, но данные не отвечают вопросу. ${t.hint}`;
}

export function gradeAssignment(
  task: ReturnType<typeof assignment>,
  r: QueryResult,
) {
  if (!r.ok || r.truncated || r.columns?.length !== task.columns) return false;
  const actual = r.rows ?? [];
  if (sameRows(actual, task.rows)) return true;
  if (task.topic === "Сумма" && task.rows[0][0] === null)
    return sameRows(actual, [[0]]);
  if (task.topic !== "Группировка") return false;
  const allowed = task.venueGroup ? ["home", "away"] : ["1", "2"];
  return (
    new Set(actual.map((row) => String(row[0]))).size === actual.length &&
    actual.every((row) => allowed.includes(String(row[0]))) &&
    sameRows(
      actual.filter((row) => row[1] !== 0),
      task.rows,
    )
  );
}
