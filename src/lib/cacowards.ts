import type { WadEntry } from "./schema";

export const CACOWARDS_INDEX = "https://www.doomworld.com/cacowards/";

export function editionUrl(year: number): string {
  return year < 2018 ? `https://www.doomworld.com/${year - 1993}years/` : `${CACOWARDS_INDEX}${year}/`;
}

export function cacowardEditions(wads: WadEntry[]) {
  const byYear = new Map<number, WadEntry[]>();
  for (const wad of wads) {
    for (const year of new Set(wad.awards.map(award => award.year))) {
      const edition = byYear.get(year);
      if (edition) edition.push(wad);
      else byYear.set(year, [wad]);
    }
  }
  return Array.from(byYear, ([year, wads]) => ({ year, wads })).sort((a, b) => b.year - a.year);
}

export function cacowardSections(wads: WadEntry[], year: number) {
  const winners: WadEntry[] = [];
  const runnersUp: WadEntry[] = [];
  const mentions: WadEntry[] = [];
  const gameplay: WadEntry[] = [];
  const multiplayer: WadEntry[] = [];
  for (const wad of wads) {
    const awards = wad.awards.filter(award => award.year === year);
    if (awards.some(award => award.type === "cacoward")) {
      if (wad.type === "gameplay-mod") gameplay.push(wad);
      else if (wad.type === "deathmatch") multiplayer.push(wad);
      else winners.push(wad);
    } else if (awards.some(award => award.type === "runner-up")) {
      runnersUp.push(wad);
    } else if (awards.some(award => award.type === "mention")) {
      mentions.push(wad);
    }
  }
  return [
    { title: "Cacoward winners", wads: winners },
    { title: "Runners-up", wads: runnersUp },
    { title: "Honorable mentions", wads: mentions },
    { title: "Gameplay awards", wads: gameplay },
    { title: "Multiplayer awards", wads: multiplayer },
  ].filter(section => section.wads.length > 0);
}
