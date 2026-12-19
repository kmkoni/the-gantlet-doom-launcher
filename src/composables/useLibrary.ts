/**
 * Central library directory layout.
 * Central paths into the data folder and the configured IWAD directories.
 */

import { useSettings } from "./useSettings";
import { getOs } from "../lib/platform";
import { readDir } from "@tauri-apps/plugin-fs";
import { isNotFoundError } from "../lib/errors";

const SEP = getOs() === "win" ? "\\" : "/";

export function useLibrary() {
  const { settings } = useSettings();

  function base(): string {
    return settings.value.libraryPath;
  }

  /** Join segments under the library root with OS-appropriate separator. */
  function p(...parts: string[]): string {
    return [base(), ...parts].join(SEP);
  }

  const managedIwadsDir = () => p("iwads");
  const iwadsDir = () => settings.value.iwadsPath ?? managedIwadsDir();

  async function readIwadFiles(): Promise<Map<string, string>> {
    const files = new Map<string, string>();
    for (const folder of new Set([iwadsDir(), managedIwadsDir()])) {
      try {
        for (const entry of await readDir(folder)) {
          const name = entry.name.toLowerCase();
          if ((!entry.isFile && !entry.isSymlink) || !name.endsWith(".wad") || files.has(name)) continue;
          const separator = folder.endsWith("/") || folder.endsWith(SEP) ? "" : SEP;
          files.set(name, `${folder}${separator}${entry.name}`);
        }
      } catch (error) {
        if (!isNotFoundError(error)) console.warn("Could not read IWAD folder:", folder, error);
      }
    }
    return files;
  }

  return {
    /** Root library path. */
    base,
    iwadsDir,
    managedIwadsDir,
    readIwadFiles,
    /** saves/{slug}/ — GZDoom .zds save files */
    savesDir: (slug: string) => p("saves", slug),
    /** stats/{slug}/ — Captured play session JSONs */
    statsDir: (slug: string) => p("stats", slug),
    /** sessions/ — Gameplay history and recorded demos */
    sessionsRoot: () => p("sessions"),
    /** sessions/{slug}/ — Gameplay logs and recorded demos for a WAD */
    sessionsDir: (slug: string) => p("sessions", slug),
    /** level-names/{slug}.json — Cached level name mappings */
    levelNamesPath: (slug: string) => p("level-names", `${slug}.json`),
    /** level-names/ directory */
    levelNamesDir: () => p("level-names"),
    /** Path to a downloaded WAD/ZIP file in library root */
    wadFile: (filename: string) => p(filename),
  };
}
