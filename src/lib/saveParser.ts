/**
 * Shared parser for GZDoom .zds save files.
 * Parser for GZDoom .zds save files (ZIP archives with globals.json).
 */

import { readFile } from "@tauri-apps/plugin-fs";
import { unzipSync, strFromU8 } from "fflate";

/** Raw level stats as stored in globals.json */
export interface RawLevelStats {
  levelname: string;
  killcount: number;
  totalkills: number;
  secretcount: number;
  totalsecrets: number;
  itemcount: number;
  totalitems: number;
  leveltime: number;
}

/** Result of parsing a .zds save file */
export interface ParsedSave {
  skill: number | null;
  startLevel: string;
  levels: RawLevelStats[];
  title: string | null;
  /** Level name from info.json Comment field, if available */
  infoComment: string | null;
}

/**
 * Parse a .zds save file and extract skill, levels, and metadata.
 * Returns null if the file can't be parsed (old binary format, corrupt, etc).
 */
export async function parseSaveFile(path: string): Promise<ParsedSave | null> {
  try {
    const data = await readFile(path);
    const unzipped = unzipSync(data, { filter: file => file.name === "globals.json" || file.name === "info.json" });

    const globalsEntry = unzipped["globals.json"];
    if (!globalsEntry) return null;

    const globals = JSON.parse(strFromU8(globalsEntry));
    const rawSkill = globals?.servercvars?.skill;
    const skill = typeof rawSkill === "number" || /^\d+$/.test(String(rawSkill))
      ? Number(rawSkill)
      : null;
    const statsLevels = globals?.statistics?.levels;

    let title: string | null = null;
    let infoComment: string | null = null;
    const infoEntry = unzipped["info.json"];
    if (infoEntry) {
      try {
        const info = JSON.parse(strFromU8(infoEntry));
        title = typeof info.Title === "string" ? info.Title.trim() || null : null;
        infoComment = typeof info.Comment === "string" ? info.Comment : null;
      } catch {
        // The stats can still be read if the save's display metadata is damaged.
      }
    }

    if (!Array.isArray(statsLevels)) {
      return { skill, startLevel: "MAP01", levels: [], title, infoComment };
    }
    const startLevel = String(
      globals?.statistics?.startlevel ?? statsLevels[0]?.levelname ?? "MAP01"
    );

    const levels: RawLevelStats[] = statsLevels.map((level: Record<string, unknown>) => ({
      levelname: String(level.levelname || ""),
      killcount: Number(level.killcount || 0),
      totalkills: Number(level.totalkills || 0),
      secretcount: Number(level.secretcount || 0),
      totalsecrets: Number(level.totalsecrets || 0),
      itemcount: Number(level.itemcount || 0),
      totalitems: Number(level.totalitems || 0),
      leveltime: Number(level.leveltime || 0),
    }));

    return { skill, startLevel, levels, title, infoComment };
  } catch (e) {
    console.warn(`Save file ${path} couldn't be parsed (may be old binary format):`, e);
    return null;
  }
}
