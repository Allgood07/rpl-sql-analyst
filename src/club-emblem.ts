import { CLUBS, type Club } from "./season";
import { esc } from "./sql-ui";

// Opt in only after recording permission in docs/club-emblems.md.
// Use a local Vite asset import (?url), never a URL to a club site.
const officialEmblems: Partial<Record<Club, string>> = {};

export function clubEmblem(club: Club) {
  const [, mark, color, shape] = CLUBS.find(([name]) => name === club)!;
  const src = officialEmblems[club];
  return `<span class="club-emblem" data-club="${esc(club)}" data-emblem="game" aria-hidden="true"><span class="club-badge shape-${shape}" style="--club-color:${color}">${mark}</span>${src ? `<img class="club-emblem-image" src="${esc(src)}" alt="" width="38" height="38" decoding="async">` : ""}</span>`;
}

// Image events do not bubble. Capture them before rendering either game mode.
export function watchClubEmblems() {
  function update(event: Event) {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.matches(".club-emblem-image")) return;
    const emblem = image.parentElement;
    if (emblem?.matches(".club-emblem")) {
      emblem.dataset.emblem = event.type === "load" && image.naturalWidth > 0 ? "official" : "game";
    }
  }
  document.addEventListener("load", update, true);
  document.addEventListener("error", update, true);
}
