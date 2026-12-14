import { CLUBS, type Club } from "./season";
import { esc } from "./sql-ui";

const CLUB_KEY = "rpl-analyst-favorite-club-v1";
export function readClub() {
  const saved = localStorage.getItem(CLUB_KEY);
  return CLUBS.find(([name]) => name === saved)?.[0] ?? null;
}

export function rememberClub(club: Club) {
  localStorage.setItem(CLUB_KEY, club);
}

export function badge(club: Club) {
  const [, mark, color, shape] = CLUBS.find(([name]) => name === club)!;
  return `<span class="club-badge shape-${shape}" style="--club-color:${color}" aria-hidden="true">${mark}</span>`;
}

export function clubPicker(selected: Club | null, save: (club: Club) => void, cancel: () => void) {
  const element = document.createElement("section");
  element.className = "panel portal";
  element.innerHTML = `<div class="eyebrow">RPL ANALYST · ВЕРСИЯ 1.1</div><h1>Выбери любимый клуб</h1><p class="lead">Одна команда для Академии и Карьеры. Значки созданы для игры; матчи вымышлены.</p>
    <form class="career-form"><fieldset><legend>Клуб</legend><div class="club-picker">${CLUBS.map(([club]) => `<label class="club-option"><input type="radio" name="club" value="${esc(club)}" required ${club === selected ? "checked" : ""}>${badge(club)}<span>${esc(club)}</span></label>`).join("")}</div></fieldset>
    <div class="career-actions"><button type="submit" class="button">Продолжить</button><button type="button" class="button secondary" id="random-club">Выбрать за меня</button>${selected ? '<button type="button" class="link-button" id="keep-club">Отмена</button>' : ""}</div></form>`;
  const radios = [...element.querySelectorAll<HTMLInputElement>('input[name="club"]')];
  element.querySelector("#random-club")?.addEventListener("click", () => {
    const choice = radios[crypto.getRandomValues(new Uint32Array(1))[0] % radios.length];
    choice.checked = true;
    choice.focus();
  });
  element.querySelector("#keep-club")?.addEventListener("click", cancel);
  element.querySelector("form")?.addEventListener("submit", event => {
    event.preventDefault();
    const club = CLUBS.find(([name]) => name === radios.find(input => input.checked)?.value)?.[0];
    if (club) save(club);
  });
  return element;
}
