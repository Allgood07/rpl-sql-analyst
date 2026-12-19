import {
  assignment,
  coachReaction,
  COURSE_LENGTH,
  gradeAssignment,
  startRound,
} from "./course-data";
import { clubEmblem } from "./club-emblem";
import { footballSource, setShelf, openTable } from "./data-shelf";
import { newSeed, playedSlice, type Club, type Seed } from "./season";
import { runSql, type QueryResult } from "./sql-client";
import { esc, editor, renderQueryTable } from "./sql-ui";

type Run = { sql: string; result: QueryResult };
type Lesson = {
  draft: string;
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
export function openCourse(root: HTMLElement, club: Club) {
  const key = `rpl-course-v2:${club}`;
  let previous = localStorage.getItem(key);
  const initial = fresh();
  const store: Save = previous
    ? JSON.parse(previous)
    : { active: initial.seed, courses: [initial] };
  let course = store.courses.find((c) => c.seed === store.active)!;
  let busy = false,
    revision = 0,
    help = false,
    returnToTask = false;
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
    if (save()) {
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
      body = `${finished ? `<section class="saved-banner"><div><h2>Академия пройдена: 10 из 10</h2><p>Штаб получил десять записок. Ты освоил выборку, подсчёт, суммы и группировку. Все запросы и результаты матчей доступны ниже.</p><p>За время курса: побед — ${wins}, ничьих — ${draws}, поражений — ${played.length - wins - draws}.</p><a class="button" href="#career">Перейти в Карьеру</a></div></section>` : ""}<section class="panel"><h2>${finished ? "Итоги и сохранённые работы" : "План на сезон"}</h2><p>По 2–3 поручения на навык. Данные и условия зависят от сезона. Разбери пример на другой команде, напиши свой SQL и отправь вывод тренеру.</p>${!finished ? btn(n ? "Продолжить обучение" : "Начать первую миссию", "lesson-" + n) : ""}<ol class="course-list">${course.lessons
        .map((x, j) => {
          const a = assignment(course.seed, club, j);
          return `<li><b>${esc(a.title)}</b> · ${a.topic} · тур ${a.round}${j <= n ? btn(x.saved ? "Открыть разбор" : "К заданию", "lesson-" + j, true) : " · закрыто"}</li>`;
        })
        .join(
          "",
        )}</ol></section><section class="panel"><h2>Мои учебные сезоны</h2><label>Сезон <select id="course-seed">${store.courses.map((c) => `<option ${c === course ? "selected" : ""}>${esc(c.seed)}</option>`).join("")}</select></label> ${btn("Новый учебный сезон", "new", true)}<p>Прежние работы остаются доступны. <a href="#academy-classic">Классические уроки и архив 1.3</a></p></section>`;
    } else if (page === "example") {
      body = `${coach}<section class="panel"><h2>Сначала вместе: «${esc(t.peer)}»</h2><p>${esc(t.examplePrompt)}</p><p>${esc(t.hint)}</p><p>Названия столбцов и исходные строки доступны справа в «Таблицы базы». home — хозяева, away — гости, goals — голы.</p></section>${editor(l.example ?? t.exampleSql, "Запустить пример", table(l.exampleRun), `${tableName}.sql`, tableName)}<div class="career-actions">${btn("Вернуть исходный пример", "restore", true)}${btn(returnToTask ? "Вернуться к моему запросу" : "Теперь моя очередь", "task")} ${back}</div>`;
    } else if (page === "task") {
      body = `${coach}<div class="career-actions">${btn(`Показать таблицу ${tableName}`, "data", true)} ${btn("Снова посмотреть пример", "example", true)} ${btn(help ? "Скрыть подсказку" : "Подсказка", "hint", true)}</div>${help ? `<p class="feedback info">${esc(t.hint)}</p>` : ""}${editor(l.draft, "Запустить запрос", table(l.run), `${tableName}.sql`, tableName)}<div class="career-actions">${l.run?.result.correct && l.run.sql === l.draft ? btn("Выбрать записку", "note") : ""}${back}</div>`;
    } else if (page === "note") {
      body = `${coach}<section class="panel"><h2>Записка тренеру</h2>${renderQueryTable(l.run!.result, "Результат твоего запроса")}<fieldset class="choice-list"><legend>Какой вывод следует из твоих данных?</legend>${t.choices.map((x) => `<label class="choice"><input type="radio" name="course-note" value="${x.id}" ${l.wrong === x.id ? "checked" : ""}>${esc(x.text)}</label>`).join("")}</fieldset>${l.wrong !== undefined ? '<p role="alert">Проверь, что именно измеряли строки. Запрос и результат сохранены.</p>' : ""}${btn("К моему запросу", "task", true)}</section>`;
    } else if (page === "reward" && l.saved) {
      const match = playedSlice(course.seed, t.round + 1).matches.find(
        (m) => m[1] === t.round + 1 && (m[2] === club || m[3] === club),
      )!;
      body = `<section class="saved-banner"><div><b>Разбор сохранён</b><h2>Тренер принял записку</h2><p>${esc(l.saved.note)}</p><p>Тренер: «${coachReaction[i]}»</p></div></section><section class="panel"><h2>После свистка · тур ${match[1]}</h2><b>${match[4] === match[5] ? "Ничья" : (match[2] === club) === match[4] > match[5] ? "Победа твоего клуба" : "Поражение твоего клуба"}</b><p class="scoreline">${esc(match[2])} ${match[4]} : ${match[5]} ${esc(match[3])}</p><p>Это счёт симуляции, а не оценка запроса. Награда за анализ — принятая работа и ${i === 9 ? "диплом Академии" : "следующее поручение штаба"}.</p>${i === 9 ? btn("Финиш · посмотреть итог курса", "finish") : btn("Следующее поручение", "lesson-" + (i + 1))}</section><details class="panel"><summary>Мой SQL и доказательство</summary><pre>${esc(result!.sql)}</pre>${renderQueryTable(result!.result)}</details>${back}`;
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
        r.correct = gradeAssignment(t, r);
        if (r.ok)
          r.message = r.correct
            ? "Данные отвечают вопросу. Теперь объясни результат тренеру."
            : `Запрос выполнен. Проверь условия и форму результата: нужно столбцов — ${t.columns}.`;
        l.run = { sql, result: r };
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
          if (busy) return;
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
            returnToTask = false;
            help = false;
            go(course.lessons[course.index].saved ? "reward" : "example");
          } else if (a === "restore") {
            delete l.example;
            delete l.exampleRun;
            if (save()) draw();
          } else if (a === "hint") {
            help = !help;
            draw();
          } else if (a === "example") {
            returnToTask = true;
            go("example");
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
            if (save()) draw();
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
  if (!previous) save();
  draw();
}
