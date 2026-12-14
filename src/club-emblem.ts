import { CLUBS, type Club } from "./season";
import { esc } from "./sql-ui";

// Optional local pack, deliberately excluded from Git. Vite only emits files that
// exist when the game is built; a clean checkout won't request missing images.
const localEmblems = import.meta.glob<string>("./local-club-emblems/*.png", {
  eager: true, import: "default", query: "?url&no-inline",
});
const emblemFiles: Record<Club, string> = {
  "ЦСКА": "cska.png",
  "Рубин": "rubin.png",
  "Динамо": "dynamo.png",
  "Спартак": "spartak.png",
  "Зенит": "zenit.png",
  "Ростов": "rostov.png",
  "Локомотив": "lokomotiv.png",
  "Краснодар": "krasnodar.png",
  "Ахмат": "akhmat.png",
  "Оренбург": "orenburg.png",
  "Крылья Советов": "krylia.png",
  "Пари НН": "pari-nn.png",
  "Урал": "ural.png",
  "Сочи": "sochi.png",
  "Балтика": "baltika.png",
  "Факел": "fakel.png",
};

export function clubEmblem(club: Club) {
  const [, mark, color, shape] = CLUBS.find(([name]) => name === club)!;
  const src = localEmblems[`./local-club-emblems/${emblemFiles[club]}`];
  return `<span class="club-emblem" data-club="${esc(club)}" data-emblem="game" aria-hidden="true"><span class="club-badge shape-${shape}" style="--club-color:${color}">${mark}</span>${src ? `<img class="club-emblem-image" src="${esc(src)}" alt="" width="38" height="38" decoding="async">` : ""}</span>`;
}

// Image events do not bubble. Capture them before rendering either game mode.
export function watchClubEmblems() {
  function update(event: Event) {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.matches(".club-emblem-image")) return;
    const emblem = image.parentElement;
    if (emblem?.matches(".club-emblem")) {
      emblem.dataset.emblem = event.type === "load" && image.naturalWidth > 0 ? "image" : "game";
    }
  }
  document.addEventListener("load", update, true);
  document.addEventListener("error", update, true);
}
