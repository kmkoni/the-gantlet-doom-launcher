import { readDir, readTextFile, writeTextFile, mkdir, exists, stat, remove } from "@tauri-apps/plugin-fs";
import { join } from "@tauri-apps/api/path";
import { ref } from "vue";
import { isExistsError, isNotFoundError } from "../lib/errors";
import { useLibrary } from "./useLibrary";
import {
  PATTERNS,
  GameplayLogSchema,
  type GameplayLog,
  type SessionLaunch,
  type GameEvent,
  type LevelEnterEvent,
  type DeathEvent,
  type PickupEvent,
  type SecretEvent,
  type MessageEvent,
} from "../lib/gameplayLogSchema";
import type { SkillLevel } from "../lib/statsSchema";

// Re-export for convenience
export type { GameplayLog, GameEvent } from "../lib/gameplayLogSchema";
export { getDeathCount, getLevelsVisited } from "../lib/gameplayLogSchema";
const logsRevision = ref(0);

// Sanitize ISO timestamp for use as filename (replace colons)
function sanitizeTimestamp(isoString: string): string {
  return isoString.replace(/:/g, "-");
}

async function findRecordedDemo(directory: string): Promise<string | undefined> {
  const files = await readDir(directory);
  // DSDA-Doom adds a numeric suffix when a session contains several attempts.
  const candidates = await Promise.all(files
    .filter(file => file.isFile && /^demo(?:-\d+)?\.lmp$/.test(file.name))
    .map(async file => ({ name: file.name, info: await stat(await join(directory, file.name)) })));
  return candidates
    .filter(({ info }) => info.size > 0)
    .sort((a, b) => (b.info.mtime?.getTime() ?? 0) - (a.info.mtime?.getTime() ?? 0) || b.name.localeCompare(a.name))
    [0]?.name;
}

export function useGameplayLog() {
  const { sessionsRoot, sessionsDir } = useLibrary();

  async function prepareDemoRecording(directory: string, startedAt: Date) {
    const demoDir = await join(directory, sanitizeTimestamp(startedAt.toISOString()));
    await mkdir(demoDir, { recursive: true });
    return { directory: demoDir, path: await join(demoDir, "demo.lmp") };
  }

  async function recordedDemoPath(slug: string, log: GameplayLog) {
    if (!log.demo) throw new Error("This session has no demo.");
    const path = await join(sessionsDir(slug), sanitizeTimestamp(new Date(log.startedAt).toISOString()), log.demo);
    const file = await stat(path).catch(() => null);
    if (!file?.isFile || file.size === 0) throw new Error("The demo file is missing or empty.");
    return path;
  }

  /**
   * Parse a single log line into a GameEvent
   */
  function parseLogLine(text: string, time_ms: number): GameEvent {
    // Try level enter: "MAP16 - Leave Your Sol Behind"
    const levelMatch = text.match(PATTERNS.LEVEL_ENTER);
    if (levelMatch) {
      return {
        type: "level_enter",
        time_ms,
        text,
        mapId: levelMatch[1].toUpperCase(),
        mapName: levelMatch[2].trim(),
      } satisfies LevelEnterEvent;
    }

    // Try death: "Player was splayed by an imp."
    const deathMatch = text.match(PATTERNS.DEATH);
    if (deathMatch) {
      return {
        type: "death",
        time_ms,
        text,
        cause: deathMatch[1],
      } satisfies DeathEvent;
    }

    // Try pickup: "Picked up a stimpack."
    const pickupMatch = text.match(PATTERNS.PICKUP);
    if (pickupMatch) {
      return {
        type: "pickup",
        time_ms,
        text,
        item: pickupMatch[1],
      } satisfies PickupEvent;
    }

    // Try secret: "A secret is revealed!"
    if (PATTERNS.SECRET.test(text)) {
      return {
        type: "secret",
        time_ms,
        text,
      } satisfies SecretEvent;
    }

    // Default: generic message
    return {
      type: "message",
      time_ms,
      text,
    } satisfies MessageEvent;
  }

  /**
   * Parse raw log output from GZDoom into events array
   * Input: array of [time_ms, text] tuples from Rust backend
   */
  function parseRawLog(lines: Array<[number, string]>): GameEvent[] {
    return lines
      .filter(([, text]) => text.trim().length > 0) // Skip empty lines
      .map(([time_ms, text]) => parseLogLine(text, time_ms));
  }

  /**
   * Save a gameplay log to disk
   */
  async function saveGameplayLog(
    slug: string,
    sessionsDirPath: string,
    skill: SkillLevel,
    rawLines: Array<[number, string]>,
    startedAt: Date,
    endedAt: Date,
    launch?: SessionLaunch,
    demoDir?: string,
  ): Promise<string> {
    // Ensure directory exists ("already exists" is the only acceptable failure)
    try {
      await mkdir(sessionsDirPath, { recursive: true });
    } catch (e) {
      if (!isExistsError(e)) {
        console.error(`Error creating sessions dir for ${slug}:`, e);
        throw e;
      }
    }

    // Parse events
    const events = parseRawLog(rawLines);

    // Build raw log string
    const rawLog = rawLines.map(([, text]) => text).join("\n");
    const demo = demoDir && launch ? await findRecordedDemo(demoDir).catch(error => {
      console.error("Failed to find the recorded demo:", error);
      return undefined;
    }) : undefined;

    // Build the log object
    const log: GameplayLog = {
      schemaVersion: 1,
      wadSlug: slug,
      skill,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      durationMs: endedAt.getTime() - startedAt.getTime(),
      events,
      rawLog,
      launch,
      demo,
    };

    // Write to file
    const filename = `${sanitizeTimestamp(startedAt.toISOString())}.json`;
    const filepath = `${sessionsDirPath}/${filename}`;

    await writeTextFile(filepath, JSON.stringify(log, null, 2));
    logsRevision.value++;
    console.log(`[GameplayLog] Saved session to ${filename} (${events.length} events)`);

    return filepath;
  }

  /**
   * Load all gameplay logs for a WAD
   */
  async function loadAllGameplayLogs(slug: string): Promise<GameplayLog[]> {
    const sessionsDirPath = sessionsDir(slug);

    try {
      if (!(await exists(sessionsDirPath))) {
        return [];
      }
    } catch {
      return [];
    }

    let files: string[];
    try {
      const entries = await readDir(sessionsDirPath);
      files = entries
        .filter((e) => e.name?.endsWith(".json"))
        .map((e) => e.name!)
        .sort(); // Chronological order by filename
    } catch {
      return [];
    }

    const logs: GameplayLog[] = [];

    for (const filename of files) {
      try {
        const content = await readTextFile(`${sessionsDirPath}/${filename}`);
        const parsed = GameplayLogSchema.safeParse(JSON.parse(content));
        if (parsed.success) {
          logs.push(parsed.data);
        } else {
          console.warn(`Invalid gameplay log ${filename}:`, parsed.error.issues);
        }
      } catch (e) {
        console.error(`Error reading gameplay log ${filename}:`, e);
      }
    }

    return logs;
  }

  async function clearGameplayLogs(): Promise<void> {
    const root = sessionsRoot();
    const readDirectory = (directory: string) => readDir(directory).catch(error => {
      if (isNotFoundError(error)) return [];
      throw error;
    });

    try {
      for (const wad of await readDirectory(root)) {
        if (!wad.isDirectory || wad.isSymlink) continue;
        const directory = await join(root, wad.name);
        for (const entry of await readDirectory(directory)) {
          if (!entry.isFile || entry.isSymlink || !entry.name.endsWith(".json")) continue;
          await remove(await join(directory, entry.name)).catch(error => {
            if (!isNotFoundError(error)) throw error;
          });
        }
      }
    } finally {
      logsRevision.value++;
    }
  }

  return {
    parseLogLine,
    parseRawLog,
    saveGameplayLog,
    prepareDemoRecording,
    recordedDemoPath,
    loadAllGameplayLogs,
    clearGameplayLogs,
    logsRevision,
  };
}
