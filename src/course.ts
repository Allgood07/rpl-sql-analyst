import {
  assignment,
  coachReaction,
  controlAssignment,
  wrongCourseResult,
  COURSE_LENGTH,
  gradeAssignment,
  startRound,
} from "./course-data";
import { clubEmblem } from "./club-emblem";
import { footballSource, setShelf, openTable } from "./data-shelf";
import { newSeed, playedSlice, type Club, type Seed } from "./season";
import { runSql, type QueryResult } from "./sql-client";
import { esc, editor, renderQueryTable } from "./sql-ui";

type Run = { sql: string; result: QueryResult; checkedControl?: boolean };
type Lesson = {
  draft: string;
  visitedTask?: boolean;
  resume?: "task" | "note" | "example";
  run?: Run;
  example?: string;
  exampleRun?: Run;
  wrong?: number;
  saved?: { run: Run; note: string };
};
type Course = {
  seed: Seed;
  lessons: Lesson[];
  index: number;
  page: "calendar" | "example" | "task" | "note" | "reward" | "finish";
};
type Save = { active: Seed; courses: Course[] };
function fresh(): Course {
  return {
    seed: newSeed(),
    index: 0,
    page: "calendar",
    lessons: Array.from({ length: COURSE_LENGTH }, () => ({ draft: "" })),
  };
}
const btn = (label: string, key: string, alt = false) =>
  `<button class="button${alt ? " secondary small" : ""}" data-course="${key}">${label}</button>`;
const table = (r?: Run) =>
  r
    ? `${renderQueryTable(r.result)}<p role="status" class="feedback ${r.result.ok ? "info" : "error"}">${esc(r.result.message)}</p>`
    : "";
export function openCourse(root: HTMLElement, club: Club, fromHistory = false) {
  const key = `rpl-course-v2:${club}`;
  let previous = localStorage.getItem(key);
  const initial = fresh();
  const store: Save = previous
    ? JSON.parse(previous)
    : { active: initial.seed, courses: [initial] };
  let course = store.courses.find((c) => c.seed === store.active)!;
  let revision = 0,
    help = false;
  // Only unfinished, previously accepted answers need the newer control check.
  for (const c of store.courses)
    for (const l of c.lessons) {
      if (!l.saved && l.run?.result.correct && !l.run.checkedControl) {
        l.run.result.correct = false;
        l.run.result.message =
          "Проверка заданий обновилась. Запусти свой сохранённый запрос ещё раз.";
      }
    }
  const nav = fromHistory && history.state?.academy;
  if (nav && nav.club === club) {
    const c = store.courses.find((s) => s.seed === nav.seed);
    if (c?.lessons[nav.index]) {
      course = c;
      store.active = c.seed;
      c.index = nav.index;
      c.page = nav.page;
    }
  }
  function normalizePage() {
    const l = course.lessons[course.index];
    if (l.saved && (course.page === "task" || course.page === "note"))
      course.page = "reward";
    if (
      course.page === "note" &&
      (!l.run?.result.correct || l.run.sql !== l.draft)
    )
      course.page = "task";
    if (!l.saved && ["example", "task", "note"].includes(course.page))
      l.resume = course.page as Lesson["resume"];
    if (course.page === "task") l.visitedTask = true;
  }
  const entry = () => ({
    academy: {
      club,
      seed: course.seed,
      index: course.index,
      page: course.page,
    },
  });
  function save() {
    if (localStorage.getItem(key) !== previous) {
      window.alert(
        "Курс изменился в другой вкладке. Скопируй черновик и обнови страницу.",
      );
      return false;
    }
    const next = JSON.stringify(store);
    try {
      localStorage.setItem(key, next);
      previous = next;
      return true;
    } catch {
      window.alert(
        "Не удалось сохранить курс в браузере. Скопируй запрос перед выходом.",
      );
      return false;
    }
  }
  function go(p: Course["page"]) {
    course.page = p;
    normalizePage();
    if (save()) {
      history.pushState(entry(), "");
      draw();
      window.scrollTo(0, 0);
      root.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
    }
  }
  function draw() {
    const i = course.index,
      l = course.lessons[i],
      t = assignment(course.seed, club, i),
      n = course.lessons.filter((x) => x.saved).length,
      page = course.page;
    const visibleRound =
      page === "calendar" || page === "finish"
        ? startRound(course.seed) + n
        : t.round;
    const current = footballSource(
      `Академия · ${club} · после тура ${visibleRound}`,
      playedSlice(course.seed, visibleRound),
    );
    if (page === "reward")
      setShelf(
        current,
        footballSource(
          `После матча · тур ${t.round + 1}`,
          playedSlice(course.seed, t.round + 1),
        ),
      );
    else setShelf(current);
    const hero = `<header class="hero panel"><div><div class="eyebrow">АКАДЕМИЯ · ${n}/${COURSE_LENGTH} РАЗБОРОВ · УЧЕБНЫЙ СЕЗОН</div><h1 tabindex="-1">${page === "calendar" ? `Аналитика ${esc(club)}` : page === "finish" ? "Финиш Академии" : esc(t.title)}</h1><p>Код ${esc(course.seed)} · старт после тура ${startRound(course.seed)} · срез после тура ${visibleRound}</p></div>${clubEmblem(club)}</header>`;
    const back = btn("К календарю", "calendar", true);
    const tableName =
      i < 3 || i === 6 || i === 7
        ? "matches"
        : i >= 8 && !t.venueGroup
          ? "goal_halves"
          : "goal_events";
    const columns = current.tables.find(
      (row) => row.name === tableName,
    )!.columns;
    const schema = `<div class="inline-schema"><b>Столбцы <code>${tableName}</code></b> ${columns.map((c) => `<code>${esc(c)}</code>`).join(" ")}</div>`;
    const feedback = (r?: Run) =>
      table(r) +
      (r && !r.result.ok
        ? btn(`Открыть ${tableName} в «Таблицы базы»`, "data", true)
        : "");
    const coach = `<section class="coach"><b>Тренер · ${esc(club)} · задание ${i + 1} из 10</b><blockquote>${esc(t.prompt)}</blockquote></section>`;
    const result = l.saved?.run ?? l.run;
    let body = "";
    if (page === "calendar" || page === "finish") {
      const finished = n === COURSE_LENGTH;
      const played = playedSlice(
        course.seed,
        startRound(course.seed) + n,
      ).matches.filter(
        (m) =>
          m[1] > startRound(course.seed) && (m[2] === club || m[3] === club),
      );
      const wins = played.filter((m) =>
          m[2] === club ? m[4] > m[5] : m[5] > m[4],
        ).length,
        draws = played.filter((m) => m[4] === m[5]).length;
      body = `${finished ? `<section class="saved-banner"><div><h2>Академия пройдена: 10 из 10</h2><p>Штаб получил десять записок. Ты освоил выборку, подсчёт, суммы и группировку. Все запросы и результаты матчей доступны ниже.</p><p>За время курса: побед — ${wins}, ничьих — ${draws}, поражений — ${played.length - wins - draws}.</p><a class="button" href="#career">Перейти в Карьеру</a></div></section>` : ""}<section class="panel"><h2>${finished ? "Итоги и сохранённые работы" : "План на сезон"}</h2><p>По 2–3 поручения на навык. Данные и условия зависят от сезона. Разбери пример на другой команде, напиши свой SQL и отправь вывод тренеру.</p>${!finished ? btn(course.lessons[n]?.resume === "note" ? "Продолжить записку" : course.lessons[n]?.visitedTask || course.lessons[n]?.draft ? "Продолжить мой запрос" : n || course.lessons[n]?.resume ? "Продолжить обучение" : "Начать первую миссию", "lesson-" + n) : ""}<ol class="course-list">${course.lessons
        .map((x, j) => {
          const a = assignment(course.seed, club, j);
          return `<li><b>${esc(a.title)}</b> · ${a.topic} · тур ${a.round}${j <= n ? btn(x.saved ? "Открыть разбор" : "К заданию", "lesson-" + j, true) : " · закрыто"}</li>`;
        })
        .join(
          "",
        )}</ol></section><section class="panel"><h2>Мои учебные сезоны</h2><label>Сезон <select id="course-seed">${store.courses.map((c) => `<option ${c === course ? "selected" : ""}>${esc(c.seed)}</option>`).join("")}</select></label> ${btn("Новый учебный сезон", "new", true)}<p>Прежние работы остаются доступны. <a href="#academy-classic">Классические уроки и архив 1.3</a></p></section>`;
    } else if (page === "example") {
      body = `${coach}<section class="panel"><h2>Сначала вместе: «${esc(t.peer)}»</h2><p>${esc(t.examplePrompt)}</p><p>${esc(t.hint)}</p><p>Названия столбцов и исходные строки доступны справа в «Таблицы базы». home — хозяева, away — гости, goals — голы.</p></section>${schema}${editor(l.example ?? t.exampleSql, "Запустить пример", feedback(l.exampleRun), `${tableName}.sql`, tableName)}<div class="career-actions">${btn("Вернуть исходный пример", "restore", true)}${l.saved ? btn("Вернуться к разбору", "reward") : btn(l.visitedTask || l.draft ? "Вернуться к моему запросу" : "Теперь моя очередь", "task")} ${back}</div>`;
    } else if (page === "task") {
      body = `${coach}<div class="career-actions">${btn(`Показать таблицу ${tableName}`, "data", true)} ${btn("Снова посмотреть пример", "example", true)} ${btn(help ? "Скрыть подсказку" : "Подсказка", "hint", true)}</div>${help ? `<p class="feedback info">${esc(t.hint)}</p>` : ""}${schema}${editor(l.draft, "Запустить запрос", feedback(l.run), `${tableName}.sql`, tableName)}<div class="career-actions">${l.run?.result.correct && l.run.sql === l.draft ? btn("Выбрать записку", "note") : ""}${back}</div>`;
    } else if (page === "note") {
      body = `${coach}<section class="panel"><h2>Записка тренеру</h2>${renderQueryTable(l.run!.result, "Результат твоего запроса")}<fieldset class="choice-list"><legend>Какой вывод следует из твоих данных?</legend>${t.choices.map((x) => `<label class="choice"><input type="radio" name="course-note" value="${x.id}" ${l.wrong === x.id ? "checked" : ""}>${esc(x.text)}</label>`).join("")}</fieldset>${l.wrong !== undefined ? '<p role="alert">Проверь, что именно измеряли строки. Запрос и результат сохранены.</p>' : ""}${btn("К моему запросу", "task", true)}</section>`;
    } else if (page === "reward" && l.saved) {
      const match = playedSlice(course.seed, t.round + 1).matches.find(
        (m) => m[1] === t.round + 1 && (m[2] === club || m[3] === club),
      )!;
      body = `<section class="saved-banner"><div><b>Разбор сохранён</b><h2>Тренер принял записку</h2><p>${esc(l.saved.note)}</p><p>Тренер: «${coachReaction[i]}»</p></div></section><section class="panel"><h2>После свистка · тур ${match[1]}</h2><b>${match[4] === match[5] ? "Ничья" : (match[2] === club) === match[4] > match[5] ? "Победа твоего клуба" : "Поражение твоего клуба"}</b><p class="scoreline">${esc(match[2])} ${match[4]} : ${match[5]} ${esc(match[3])}</p><p>Это счёт симуляции, а не оценка запроса. Награда за анализ — принятая работа и ${i === 9 ? "диплом Академии" : "следующее поручение штаба"}.</p>${i === 9 ? btn("Финиш · посмотреть итог курса", "finish") : btn("Следующее поручение", "lesson-" + (i + 1))}</section>${coach}${btn("Посмотреть учебный пример", "example", true)}<details class="panel"><summary>Мой SQL и доказательство</summary><pre>${esc(result!.sql)}</pre>${renderQueryTable(result!.result)}</details>${back}`;
    }
    root.innerHTML = hero + `<div class="course-main">${body}</div>`;
    root
      .querySelector<HTMLSelectElement>("#course-seed")
      ?.addEventListener("change", (e) => {
        store.active = (e.target as HTMLSelectElement).value as Seed;
        course = store.courses.find((x) => x.seed === store.active)!;
        go("calendar");
      });
    const field = root.querySelector<HTMLTextAreaElement>("#sql-input");
    field?.addEventListener("input", () => {
      revision++;
      if (page === "example") {
        l.example = field.value;
        delete l.exampleRun;
      } else {
        l.draft = field.value;
        delete l.run;
        delete l.wrong;
      }
      root.querySelector("[data-course=note]")?.remove();
      root.querySelector(".editor + .result")?.remove();
      const feedback = root.querySelector(".editor ~ .feedback");
      if (feedback)
        feedback.textContent = "Запрос изменён. Выполни его заново.";
      save();
    });
    let busy = false; // Bound to this editor; navigation may discard its pending result.
    const exec = async () => {
      if (!field || busy) return;
      busy = true;
      const token = revision,
        sql = field.value,
        origin = field;
      const b = root.querySelector<HTMLButtonElement>("#run-query")!;
      b.disabled = true;
      b.textContent = "Выполняю…";
      const r = await runSql(sql, { slice: t.data });
      let checkedControl = false;
      if (page === "task" && origin.isConnected && revision === token && r.ok) {
        r.correct = gradeAssignment(t, r);
        if (r.correct) {
          const probe = controlAssignment(course.seed, club, i, t);
          const check = await runSql(sql, { slice: probe.data });
          checkedControl = gradeAssignment(probe, check);
          r.correct = checkedControl;
          r.message = checkedControl
            ? "Данные отвечают вопросу. Теперь объясни результат тренеру."
            : !check.ok
              ? `На контрольных матчах запрос не выполнился: ${check.message}`
              : `На твоих матчах результат совпал, но на контрольных — нет. ${t.topic === "Подсчёт" ? "Проверь обе границы интервала, команду и место игры." : t.hint}`;
        } else r.message = wrongCourseResult(t, r);
      }
      busy = false;
      if (!origin.isConnected || revision !== token) {
        if (origin.isConnected) {
          b.disabled = false;
          b.textContent =
            page === "example" ? "Запустить пример" : "Запустить запрос";
        }
        return;
      }
      if (page === "example") {
        if (r.ok)
          r.message = "Пример выполнен. Сравни строки с исходными данными.";
        l.exampleRun = { sql, result: r };
      } else {
        l.run = { sql, result: r, checkedControl };
      }
      if (save()) {
        const oldFocus = document.activeElement;
        draw();
        if (oldFocus === b)
          root
            .querySelector<HTMLButtonElement>("#run-query")
            ?.focus({ preventScroll: true });
        else if (oldFocus === field) {
          const next = root.querySelector<HTMLTextAreaElement>("#sql-input");
          next?.focus({ preventScroll: true });
          next?.setSelectionRange(field.selectionStart, field.selectionEnd);
        }
      }
    };
    root.querySelector("#run-query")?.addEventListener("click", exec);
    field?.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") void exec();
    });
    root.querySelectorAll<HTMLButtonElement>("[data-course]").forEach(
      (b) =>
        (b.onclick = () => {
          const a = b.dataset.course!;
          if (a === "data") {
            openTable(tableName);
            return;
          }
          if (a === "new") {
            let c = fresh();
            const oldPrompt = assignment(course.seed, club, 0).prompt;
            while (
              startRound(c.seed) === startRound(course.seed) ||
              assignment(c.seed, club, 0).prompt === oldPrompt ||
              store.courses.some((s) => s.seed === c.seed)
            )
              c = fresh();
            store.courses.push(c);
            store.active = c.seed;
            course = c;
            go("calendar");
          } else if (a.startsWith("lesson-")) {
            course.index = Number(a.slice(7));
            help = false;
            const target = course.lessons[course.index];
            go(
              target.saved
                ? "reward"
                : target.resume === "note"
                  ? "note"
                  : target.visitedTask || target.draft
                    ? "task"
                    : "example",
            );
          } else if (a === "restore") {
            delete l.example;
            delete l.exampleRun;
            if (save()) {
              draw();
              root
                .querySelector<HTMLButtonElement>("[data-course=restore]")
                ?.focus();
            }
          } else if (a === "hint") {
            help = !help;
            draw();
            root
              .querySelector<HTMLButtonElement>("[data-course=hint]")
              ?.focus({ preventScroll: true });
          } else go(a as Course["page"]);
        }),
    );
    root.querySelectorAll<HTMLInputElement>("[name=course-note]").forEach(
      (input) =>
        (input.onchange = () => {
          if (!l.run?.result.correct || l.run.sql !== l.draft) return;
          const id = Number(input.value);
          if (id !== 0) {
            l.wrong = id;
            if (save()) {
              draw();
              root
                .querySelector<HTMLInputElement>("[name=course-note]:checked")
                ?.focus({ preventScroll: true });
            }
            return;
          }
          l.saved = {
            run: l.run,
            note: t.choices.find((x) => x.id === id)!.text,
          };
          go("reward");
        }),
    );
  }
  normalizePage();
  if (JSON.stringify(store) !== previous) save();
  history.replaceState(entry(), "");
  draw();
}
