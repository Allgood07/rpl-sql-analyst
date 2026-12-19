import type { CareerCheck } from "./career-rules";
import type { QueryResult } from "./sql-client";
import type { SqlSlice } from "./season";

export const TITLES = { away: "Кто опасен на выезде?", scout: "Разведка перед матчем" };
export type CareerTaskKind = keyof typeof TITLES;

export function taskQuestion(check: CareerCheck) {
  if (check.kind === "away") return "Какие команды забивают больше всего в гостях? По сыгранным турам покажи две колонки: гостевая команда и сумма её голов на выезде. Отсортируй от большего к меньшему. Покажи тройку: при равенстве на границе можно взять любую подходящую команду или включить всех с тем же итогом.";
  return `В каких сыгранных встречах команда «${check.opponent}» забивала после перерыва (минуты 46–90)? Покажи ID матча, тур, хозяев и гостей в этом порядке. Один матч — одна строка, даже если было несколько голов. Если таких встреч не было, пустая таблица — ответ.`;
}

// Deliberately separate mini-dataset, not a sample of the player's season.
export const PRACTICE: SqlSlice = {
  matches: [[1,1,"Волна","Маяк",0,2], [2,1,"Бриз","Стрела",0,1], [3,2,"Стрела","Маяк",0,2], [4,2,"Волна","Бриз",0,0]],
  goals: [[1,1,1,"Маяк","away","Волна",15], [2,1,1,"Маяк","away","Волна",29], [3,2,1,"Стрела","away","Бриз",56], [4,3,2,"Маяк","away","Стрела",23], [5,3,2,"Маяк","away","Стрела",75]],
};

export const EXAMPLES = {
  away: {
    question: "На тренировочных данных найдём две команды с наибольшей суммой гостевых голов.",
    sql: "SELECT away_team, SUM(away_goals) AS total\nFROM matches\nGROUP BY away_team\nORDER BY total DESC\nLIMIT 2;",
    explanation: "GROUP BY собирает матчи каждой гостевой команды. SUM складывает голы внутри группы. ORDER BY сортирует итог, DESC означает «по убыванию». LIMIT оставляет верхние строки; при равных итогах порядок команд не гарантирован.",
    result: "Каждая строка — сумма для одной гостевой команды. Две строки остались после сортировки и ограничения списка.",
    hints: ["Выездные матчи — это строки, где команда записана в поле гостей. Голы гостей лежат в отдельном столбце.", "Сначала собери матчи каждой гостевой команды в группу, затем сложи голы и отсортируй итог по убыванию."],
  },
  scout: {
    question: "На тренировочных данных найдём встречи, где «Маяк» забивал в первом тайме.",
    sql: "SELECT DISTINCT m.match_id, m.round_no, m.home_team, m.away_team\nFROM matches AS m\nJOIN goal_events AS g ON m.match_id = g.match_id\nWHERE g.scoring_team = 'Маяк'\n  AND g.minute BETWEEN 1 AND 45;",
    explanation: "match_id — номер матча и общий ключ двух таблиц. JOIN связывает каждое событие с его матчем. m и g — короткие имена таблиц. После WHERE одному матчу могут соответствовать несколько голов; DISTINCT оставляет одинаковые строки матча только один раз.",
    result: "У одной встречи «Маяка» два гола до перерыва, но в итоговой таблице эта встреча одна: DISTINCT оставил уникальные строки матчей.",
    hints: ["У матча и его событий совпадает match_id. Поле scoring_team — автор гола, независимо от того, дома он играл или в гостях.", "После перерыва здесь означают минуты 46–90. Проверь, не дублирует ли один матч несколько подходящих голов."],
  },
};

export function noteChoices(check: CareerCheck, result: QueryResult) {
  const extra=[{text:'Результат гарантирует такой же исход следующей встречи.',correct:false},{text:'Этот запрос показывает место клуба по очкам в лиге.',correct:false}];
  const rows = result.rows ?? [];
  if (check.kind === "scout") {
    return [
      { text: `В сыгранных турах команда «${check.opponent}» забивала после перерыва хотя бы в одной встрече.`, correct: rows.length > 0 },
      { text: `В сыгранных турах у команды «${check.opponent}» не нашлось ни одной встречи с голом после перерыва.`, correct: rows.length === 0 }, ...extra,
    ];
  }
  const top = rows.filter(row => Number(row[1]) === Number(rows[0]?.[1]));
  return [
    { text: "В показанном списке одна команда забила в гостях строго больше остальных.", correct: top.length === 1 },
    { text: "В показанном списке несколько команд делят максимум по голам в гостях.", correct: top.length > 1 }, ...extra,
  ];
}
