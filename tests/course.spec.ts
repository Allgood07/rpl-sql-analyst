import { test, expect } from "@playwright/test";
import { chooseClub } from "./choose-club";

test("Десять заданий за Сочи: пример, данные, четыре записки, матч, финиш и второй сезон", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const b = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/#academy");
  await chooseClub(page, "Сочи");
  await expect(page.locator(".course-list li")).toHaveCount(10);
  const seed = await page.locator("#course-seed").inputValue();
  await b("Начать первую миссию").click();
  for (let i = 0; i < 10; i++) {
    const f = page.getByRole("textbox", { name: "Твой SQL-запрос" });
    const p = await page.locator("blockquote").innerText();
    await b("Запустить пример").click();
    await expect(page.getByRole("status")).toContainText("Пример выполнен");
    await b("Теперь моя очередь").click();
    if (i === 0 || i === 9) {
      await b("Таблицы базы").click();
      const side = page.getByRole("complementary", {
        name: "Справочник таблиц",
      });
      for (const name of ["goal_events", "goal_halves", "matches"]) {
        await side
          .getByRole("combobox", { name: "Таблица", exact: true })
          .selectOption(name);
        await expect(
          side.getByRole("heading", { name, exact: true }),
        ).toBeVisible();
        await expect(side.getByRole("table")).toBeVisible();
      }
      await b("Свернуть таблицы").click();
    }
    const home = p.includes("дома"),
      col = home ? "home" : "away",
      other = home ? "away" : "home",
      measure =
        p.includes("пропущенные") || p.includes("пропустила") ? other : col;
    let sql = "";
    if (i < 3)
      sql = `SELECT ${p.includes("номер тура") ? "round_no" : other + "_team"}, ${measure}_goals FROM matches WHERE ${col}_team='Сочи' ORDER BY 1 DESC`;
    else if (i < 6) {
      const interval = p.match(/с (\d+)-й по (\d+)-ю/)!.slice(1);
      sql = `SELECT COUNT(event_id) FROM goal_events WHERE scoring_team='Сочи' AND minute BETWEEN ${interval[0]} AND ${interval[1]} ${p.includes("во всех матчах") ? "" : `AND venue='${col}'`}`;
    } else if (i < 8)
      sql = `SELECT SUM(${measure}_goals) FROM matches WHERE ${col}_team='Сочи'`;
    else {
      const group = p.includes("home/away") ? "venue" : "half";
      sql = `SELECT ${group}, COUNT(*) FROM goal_halves WHERE scoring_team='Сочи' GROUP BY 1 ORDER BY 1 DESC`;
    }
    await f.fill(sql);
    if (i === 0) {
      await b("Подсказка").click();
      await expect(b("Скрыть подсказку")).toBeFocused();
      await b("К календарю").click();
      await b("Продолжить мой запрос").click();
      await expect(f).toHaveValue(sql);
      await b("Снова посмотреть пример").click();
      await page.reload();
      await expect(b("Вернуться к моему запросу")).toBeVisible();
      await page.goBack();
      await expect(f).toHaveValue(sql);
      await page.goForward();
      await b("Вернуться к моему запросу").click();
      await expect(f).toHaveValue(sql);
    }
    await b("Запустить запрос").click();
    await b("Выбрать записку").click();
    const choices = page.getByRole("radio");
    await expect(choices).toHaveCount(4);
    const rows = await page
      .locator("#app tbody tr")
      .evaluateAll((rs) =>
        rs.map((r) => Array.from(r.querySelectorAll("td"), (c) => c.innerText)),
      );
    let correct: string;
    if (i < 3) {
      correct = `Из ${rows.length} матчей`;
      if (rows[0]?.[0] === "Запрос вернул 0 строк.") correct = "Из 0 матчей";
    } else if (i < 6)
      correct = `Голы команды в указанном интервале: ${rows[0][0]}.`;
    else if (i < 8)
      correct =
        rows[0][0] === "NULL"
          ? "Матчей на этой стороне"
          : `Сумма голов ${home ? "дома" : "в гостях"}: ${rows[0][0]}.`;
    else {
      const m = new Map(rows.map((r) => [r[0], Number(r[1])]));
      const venue = p.includes("home/away"),
        a = m.get(venue ? "home" : "1") ?? 0,
        z = m.get(venue ? "away" : "2") ?? 0;
      correct =
        a === z
          ? "В обеих группах"
          : a > z
            ? venue
              ? "Дома"
              : "В первом тайме"
            : venue
              ? "В гостях"
              : "Во втором тайме";
    }
    const right = page.getByRole(
      "radio",
      correct.endsWith(".")
        ? { name: correct, exact: true }
        : { name: new RegExp("^" + correct) },
    );
    if (i === 0) {
      for (const c of await choices.all()) {
        if (
          (await c.getAttribute("value")) !==
          (await right.getAttribute("value"))
        ) {
          await c.check();
          break;
        }
      }
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(
        page.locator("input[name=course-note]:checked"),
      ).toBeFocused();
    }
    await right.click();
    await expect(page.locator(".scoreline")).toContainText(/\d+ : \d+/);
    if (i === 9) {
      await b("Финиш · посмотреть итог курса").click();
    } else await b("Следующее поручение").click();
  }
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Академия пройдена: 10 из 10" }),
  ).toBeVisible();
  await b("Новый учебный сезон").click();
  const next = await page.locator("#course-seed").inputValue();
  expect(next).not.toBe(seed);
  await page.locator("#course-seed").selectOption(seed);
  await expect(b("Открыть разбор")).toHaveCount(10);
  await b("Открыть разбор").last().click();
  const archivedQuestion = await page.locator("blockquote").innerText();
  await b("Посмотреть учебный пример").click();
  await b("Запустить пример").click();
  await expect(page.getByRole("status")).toContainText("Пример выполнен");
  await b("Вернуться к разбору").click();
  await expect(page.locator("blockquote")).toHaveText(archivedQuestion);
  await expect(page.getByText("Тренер принял записку")).toBeVisible();
});

test("Ростов: старый черновик и совпавшие итоги не обходят проверку границ", async ({
  page,
}) => {
  const b = (name: string) => page.getByRole("button", { name, exact: true });
  const seed = "v1-12l3zvy",
    key = "rpl-course-v2:Ростов";
  await page.goto("/");
  await chooseClub(page, "Ростов");
  await page.evaluate(
    ({ key, seed }) => {
      const lessons = Array.from({ length: 10 }, (_, i) =>
        i === 3
          ? {
              draft: "-- старый запрос",
              run: {
                sql: "-- старый запрос",
                result: {
                  correct: true,
                  ok: true,
                  kind: "query",
                  message: "Принимался ранее",
                },
              },
            }
          : { draft: "" },
      );
      localStorage.setItem(
        key,
        JSON.stringify({
          active: seed,
          courses: [{ seed, lessons, page: "note", index: 3 }],
        }),
      );
    },
    { key, seed },
  );
  await page.goto("/#academy");
  const f = page.locator("#sql-input");
  await expect(f).toHaveValue("-- старый запрос");
  await expect(b("Выбрать записку")).toHaveCount(0);
  const p = await page.locator("blockquote").innerText();
  const [, lo, hi] = p.match(/с (\d+)-й по (\d+)-ю/)!;
  const run = async (sql: string) => {
    await f.fill(sql);
    await b("Запустить запрос").click();
  };
  await run("SELECT nonexistent FROM goal_events");
  await b("Открыть goal_events в «Таблицы базы»").click();
  await expect(page.locator("#shelf-table")).toHaveValue("goal_events");
  await page.locator("#shelf-table").selectOption("matches");
  while (await b("Следующие строки").isEnabled())
    await b("Следующие строки").click();
  await expect(b("Предыдущие строки")).toBeFocused();
  await b("Свернуть таблицы").click();
  await expect(page.locator(".inline-schema")).toContainText("minute");
  await run("SELECT minute FROM goal_events LIMIT 2");
  await expect(page.getByRole("status")).toContainText("одна строка");
  await run(
    `SELECT COUNT(*) FROM goal_events WHERE scoring_team='Ростов' AND minute > ${lo} AND minute < ${hi}`,
  );
  await expect(page.getByRole("status")).toContainText("на контрольных");
  await expect(b("Выбрать записку")).toHaveCount(0);
  await run(
    `WITH g AS (SELECT * FROM goal_events WHERE NOT (minute < ${lo} OR minute > ${hi})) SELECT COUNT(event_id) FROM g WHERE scoring_team='Ростов'`,
  );
  await expect(b("Выбрать записку")).toBeVisible();
});
