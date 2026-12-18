import { describe, expect, it } from "vitest";
import { cacowardEditions, cacowardSections, editionUrl } from "./cacowards";
import { WadEntrySchema, type WadEntry } from "./schema";

function wad(slug: string, type: WadEntry["type"], awards: WadEntry["awards"]): WadEntry {
  return WadEntrySchema.parse({
    slug,
    title: slug,
    authors: [{ name: "Test author" }],
    year: 2024,
    description: "Test catalog entry",
    iwad: "doom2",
    type,
    sourcePort: "vanilla",
    requires: [],
    downloads: [],
    thumbnail: "",
    screenshots: [],
    youtubeVideos: [],
    awards,
    tags: [],
    difficulty: "unknown",
    urls: [],
    notes: "",
    _schemaVersion: 1,
    _source: "manual",
  });
}

describe("Cacowards index", () => {
  it("links to the legacy and modern Doomworld editions", () => {
    expect(editionUrl(2004)).toBe("https://www.doomworld.com/11years/");
    expect(editionUrl(2017)).toBe("https://www.doomworld.com/24years/");
    expect(editionUrl(2018)).toBe("https://www.doomworld.com/cacowards/2018/");
  });

  it("indexes a WAD once per award year regardless of its release year", () => {
    const entry = wad("test-map", "megawad", [
      { year: 2024, type: "mention" },
      { year: 2025, type: "runner-up" },
      { year: 2025, type: "cacoward" },
    ]);
    const editions = cacowardEditions([entry, wad("unawarded", "megawad", [])]);
    expect(editions).toEqual([
      { year: 2025, wads: [entry] },
      { year: 2024, wads: [entry] },
    ]);
    expect(cacowardSections([entry], 2025)).toEqual([{ title: "Cacoward winners", wads: [entry] }]);
    expect(cacowardSections([entry], 2024)).toEqual([{ title: "Honorable mentions", wads: [entry] }]);
  });

  it("groups gameplay and multiplayer winners in their own sections", () => {
    const gameplay = wad("gameplay-mod", "gameplay-mod", [{ year: 2024, type: "cacoward" }]);
    const multiplayer = wad("deathmatch", "deathmatch", [{ year: 2024, type: "cacoward" }]);
    const runner = wad("runner", "episode", [{ year: 2024, type: "runner-up" }]);
    expect(cacowardSections([gameplay, multiplayer, runner], 2024)).toEqual([
      { title: "Runners-up", wads: [runner] },
      { title: "Gameplay awards", wads: [gameplay] },
      { title: "Multiplayer awards", wads: [multiplayer] },
    ]);
  });
});
