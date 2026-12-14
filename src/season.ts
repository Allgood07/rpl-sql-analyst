// The v1 seed algorithm is part of the save format. Add a new version rather than changing v1.
export const CLUBS = [
  ["ЦСКА", "ЦСК", "#963333", "shield"], ["Рубин", "РУБ", "#65394d", "round"],
  ["Динамо", "ДИН", "#24509a", "square"], ["Спартак", "СПА", "#a52a3a", "diamond"],
  ["Зенит", "ЗЕН", "#17658b", "pill"], ["Ростов", "РОС", "#735411", "shield"],
  ["Локомотив", "ЛОК", "#24634c", "square"], ["Краснодар", "КРА", "#25483a", "diamond"],
  ["Ахмат", "АХМ", "#296329", "round"], ["Оренбург", "ОРЕ", "#4c5384", "pill"],
  ["Крылья Советов", "КС", "#146778", "shield"], ["Пари НН", "ПНН", "#3a5883", "diamond"],
  ["Урал", "УРЛ", "#9a3f16", "square"], ["Сочи", "СОЧ", "#30526a", "round"],
  ["Балтика", "БАЛ", "#364582", "shield"], ["Факел", "ФАК", "#694b8a", "pill"],
] as const;

export type Club = typeof CLUBS[number][0];
export type Seed = `v1-${string}`;
export type Fixture = { id: number; round: number; home: Club; away: Club };
export type MatchRow = [id: number, round: number, home: string, away: string, homeGoals: number, awayGoals: number];
export type GoalRow = [id: number, match: number, round: number, team: string, venue: "home" | "away", opponent: string, minute: number];
export type SqlSlice = { matches: MatchRow[]; goals: GoalRow[] };
export type SeasonPosition = { seed: Seed; club: Club; played: number };
export const FIRST_PLAYED = 3;
export const ROUND_COUNT = CLUBS.length - 1;

export function parseSeed(value: string): Seed | null {
  const seed = value.trim().toLowerCase();
  return /^v1-[a-z0-9]{1,16}$/.test(seed) ? seed as Seed : null;
}

function hash(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
}

function generator(key: string) {
  let state = hash(key);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), state | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function newSeed(): Seed {
  return `v1-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;
}

export function comparisonSeed(seed: Seed): Seed {
  const candidate = `v1-${hash(`compare:${seed}`).toString(36)}` as const;
  return candidate === seed ? `v1-x${candidate.slice(3)}` : candidate;
}

export function schedule(seed: Seed): Fixture[] {
  const teams: Club[] = CLUBS.map(([club]) => club);
  const random = generator(`${seed}:schedule`);
  for (let i = teams.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [teams[i], teams[j]] = [teams[j], teams[i]];
  }
  const fixtures: Fixture[] = [];
  for (let round = 1; round <= ROUND_COUNT; round++) {
    for (let i = 0; i < teams.length / 2; i++) {
      const pair = [teams[i], teams[teams.length - 1 - i]] as const;
      const swap = i === 0 ? round % 2 === 0 : i % 2 === 1;
      fixtures.push({ id: fixtures.length + 1, round, home: pair[swap ? 1 : 0], away: pair[swap ? 0 : 1] });
    }
    teams.splice(1, 0, teams.pop()!);
  }
  return fixtures;
}

function goalsFor(seed: Seed, fixture: Fixture): GoalRow[] {
  const random = generator(`${seed}:match:${fixture.id}`);
  const goals: OmitGoalId[] = [];
  // Five independent chances per side; a draw or a scoreless match is possible.
  for (const venue of ["home", "away"] as const) {
    for (let chance = 0; chance < 5; chance++) {
      if (random() >= (venue === "home" ? 0.33 : 0.28)) continue;
      goals.push([fixture.id, fixture.round, fixture[venue], venue, fixture[venue === "home" ? "away" : "home"], 1 + Math.floor(random() * 90)]);
    }
  }
  return goals.sort((a, b) => a[5] - b[5]).map((row, index) => [fixture.id * 16 + index, ...row]);
}
type OmitGoalId = [number, number, string, "home" | "away", string, number];

// This is the only season data passed to SQLite. Future results don't even get generated here.
export function playedSlice(seed: Seed, through: number): SqlSlice {
  const slice: SqlSlice = { matches: [], goals: [] };
  for (const fixture of schedule(seed)) {
    if (fixture.round > through) break;
    const goals = goalsFor(seed, fixture);
    const homeGoals = goals.filter(goal => goal[4] === "home").length;
    slice.matches.push([fixture.id, fixture.round, fixture.home, fixture.away, homeGoals, goals.length - homeGoals]);
    slice.goals.push(...goals);
  }
  return slice;
}

export function clubFixture(season: SeasonPosition, round: number) {
  return schedule(season.seed).find(m => m.round === round && (m.home === season.club || m.away === season.club));
}

export function opponentOf(match: Fixture, club: Club): Club {
  return match.home === club ? match.away : match.home;
}

// A stale event handler cannot advance the same save a second time.
export function advanceRound(season: SeasonPosition, expectedPlayed: number): number | null {
  return season.played === expectedPlayed && season.played < ROUND_COUNT ? expectedPlayed + 1 : null;
}
