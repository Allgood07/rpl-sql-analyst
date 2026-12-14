import type { Cell } from "./career-rules";
import type { QueryResult } from "./sql-client";

export function esc(value: unknown): string {
  return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]!);
}
export function cardHeader(title: string, sub: string) { return `<div class="section-heading"><div><h2>${title}</h2><p>${sub}</p></div></div>`; }
export function editor(sql: string, button: string, resultHtml = "", fileName = "matches.sql", tableName = "matches") {
  return `<section class="panel"><div class="section-heading"><div><h2>SQL-редактор</h2><p>Попробуй написать запрос своими словами. Можно запускать сколько угодно раз.</p></div></div><div class="editor"><div class="editor-top"><span><i class="editor-light"><i></i><i></i><i></i></i> &nbsp; ${fileName}</span><span>SQLite</span></div><label class="sr-only" for="sql-input">Твой SQL-запрос</label><textarea id="sql-input" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="Например: SELECT ...\nFROM ${tableName}\nWHERE ...;">\n${esc(sql)}</textarea><div class="editor-actions"><span>Черновик сохраняется автоматически</span><button class="button small" id="run-query">${button}</button></div></div>${resultHtml}</section>`;
}
export function rowsTable(columns: string[], rows: Cell[][]) {
  return `<div class="table-wrap"><table><thead><tr>${columns.map(c=>`<th scope="col">${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.length?rows.map(row=>`<tr>${row.map(v=>`<td>${esc(v===null?'NULL':v)}</td>`).join("")}</tr>`).join(""):`<tr><td colspan="${columns.length}">Запрос вернул 0 строк.</td></tr>`}</tbody></table></div>`;
}
export function renderQueryTable(result: QueryResult, title = "РЕЗУЛЬТАТ SQLITE", showSize = true) {
  const { columns, rows = [], truncated } = result;
  if (!result.ok || !columns) return "";
  return `<div class="result"><div class="result-head"><b>${esc(title)}</b>${showSize ? `<span>${rows.length}${truncated ? '+' : ''} строк · ${columns.length} столбца</span>` : ""}</div>${rowsTable(columns, rows)}</div>`;
}

export function restoreEditorFocus(root: HTMLElement, active: Element | null) {
  if (active?.id !== "run-query" && active?.id !== "sql-input") return;
  const target = root.querySelector<HTMLElement>(`#${active.id}`);
  target?.focus({ preventScroll: true });
  if (active instanceof HTMLTextAreaElement && target instanceof HTMLTextAreaElement) {
    target.setSelectionRange(active.selectionStart, active.selectionEnd);
  }
}
