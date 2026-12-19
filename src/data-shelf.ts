import {
  MATCH_COLUMNS,
  GOAL_EVENT_COLUMNS,
  MATCHES,
  GOAL_EVENTS,
  halfForMinute,
} from "./lesson";
import type { SqlSlice } from "./season";
import { esc, rowsTable } from "./sql-ui";

type Table = {
  name: string;
  columns: readonly string[];
  rows: (string | number)[][];
};
type Source = { label: string; tables: Table[] };
export function footballSource(label: string, data: SqlSlice): Source {
  return {
    label,
    tables: [
      { name: "matches", columns: MATCH_COLUMNS, rows: data.matches },
      { name: "goal_events", columns: GOAL_EVENT_COLUMNS, rows: data.goals },
      {
        name: "goal_halves",
        columns: [...GOAL_EVENT_COLUMNS, "half"],
        rows: data.goals.map((r) => [...r, halfForMinute(r[6])]),
      },
    ],
  };
}
export const demoSource = footballSource("Учебная база · классический сезон", {
  matches: MATCHES,
  goals: GOAL_EVENTS,
});
let sources: Source[] = [demoSource],
  source = 0,
  table = "matches",
  page = 0,
  opened = false;
const shelf = document.createElement("aside");
shelf.className = "data-shelf";
shelf.setAttribute("aria-label", "Справочник таблиц");
document.body.append(shelf);
export function setShelf(...next: Source[]) {
  sources = next.length ? next : [demoSource];
  source = Math.min(source, sources.length - 1);
  paint();
}
export function openTable(name: string) {
  source = 0;
  table = name;
  page = 0;
  opened = true;
  paint();
  shelf
    .querySelector<HTMLSelectElement>("#shelf-table")
    ?.focus({ preventScroll: true });
}
function paint() {
  const s = sources[source];
  const t = s.tables.find((x) => x.name === table) ?? s.tables[0];
  table = t.name;
  page = Math.min(page, Math.max(0, Math.ceil(t.rows.length / 20) - 1));
  if (!opened) {
    shelf.innerHTML =
      '<button class="button shelf-toggle" aria-expanded="false" aria-controls="shelf-data">Таблицы базы</button><div id="shelf-data" hidden></div>';
    return;
  }
  shelf.innerHTML = `<button class="button shelf-toggle" aria-expanded="${opened}" aria-controls="shelf-data">${opened ? "Свернуть таблицы" : "Таблицы базы"}</button><div class="panel shelf-data" id="shelf-data" ${opened ? "" : "hidden"}><h2>Исходные таблицы</h2>${sources.length === 1 ? `<p>${esc(s.label)}</p>` : `<label>База <select id="shelf-source">${sources.map((x, i) => `<option value="${i}" ${i === source ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select></label>`}<label>Таблица <select id="shelf-table">${s.tables.map((x) => `<option ${x === t ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label><h3><code>${esc(t.name)}</code></h3>${rowsTable([...t.columns], t.rows.slice(page * 20, page * 20 + 20))}<p>${t.rows.length ? `${page * 20 + 1}–${Math.min((page + 1) * 20, t.rows.length)} из ${t.rows.length} строк` : "0 строк"}</p><div class="career-actions"><button data-page="-1" ${page === 0 ? "disabled" : ""}>Предыдущие строки</button><button data-page="1" ${(page + 1) * 20 >= t.rows.length ? "disabled" : ""}>Следующие строки</button></div></div>`;
}
shelf.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button");
  if (!b) return;
  if (b.classList.contains("shelf-toggle")) {
    opened = !opened;
    paint();
    shelf.querySelector<HTMLButtonElement>(".shelf-toggle")?.focus();
  } else if (b.dataset.page) {
    page += Number(b.dataset.page);
    paint();
    const next =
      shelf.querySelector<HTMLButtonElement>(
        `[data-page="${b.dataset.page}"]:enabled`,
      ) ?? shelf.querySelector<HTMLButtonElement>("[data-page]:enabled");
    next?.focus({ preventScroll: true });
  }
});
shelf.addEventListener("change", (e) => {
  const t = e.target as HTMLSelectElement;
  if (t.id === "shelf-source") source = Number(t.value);
  else table = t.value;
  page = 0;
  paint();
  shelf.querySelector<HTMLSelectElement>("#" + t.id)?.focus();
});
shelf.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && opened) {
    opened = false;
    paint();
    shelf.querySelector<HTMLButtonElement>("button")?.focus();
  }
});
paint();
