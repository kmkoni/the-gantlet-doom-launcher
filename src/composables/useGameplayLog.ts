import { copyFile, lstat, readDir, readTextFile, writeTextFile, mkdir, exists, stat, remove } from "@tauri-apps/plugin-fs";
import { join } from "@tauri-apps/api/path";
import { ref } from "vue";
import { isExistsError, isNotFoundError } from "../lib/errors";
import { useLibrary } from "./useLibrary";
import {
  PATTERNS,
  GameplayLogSchema,
  dsdaReportedSkill,
  launchArgumentSkill,
  zdoomReportedSkill,
  type GameplayLog,
  type SessionLaunch,
  type SessionSave,
  type GameEvent,
  type LevelEnterEvent,
  type DeathEvent,
  type PickupEvent,
  type SecretEvent,
  type MessageEvent,
} from "../lib/gameplayLogSchema";
import { SKILL_FROM_NUMBER, type SkillLevel } from "../lib/statsSchema";
import { parseSaveFile } from "../lib/saveParser";
import { engineSaveDirectory } from "../lib/doomEngines";
import { describeSessionSave, hasLegacySlotLabel, listSessionSaveFiles, sessionArchivePath, sessionSaveLoadArgs } from "../lib/sessionSaves";

// Re-export for convenience
export type { GameplayLog, GameEvent } from "../lib/gameplayLogSchema";
export { getDeathCount, getLevelsVisited } from "../lib/gameplayLogSchema";
const logsRevision = ref(0);

// Sanitize ISO timestamp for use as filename (replace colons)
function sanitizeTimestamp(isoString: string): string {
  return isoString.replace(/:/g, "-");
}

function sessionDirectory(directory: string, startedAt: Date) {
  return join(directory, sanitizeTimestamp(startedAt.toISOString()));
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
  const { sessionsRoot, sessionsDir, savesDir } = useLibrary();

  function originalSaveDirectory(slug: string, launch: SessionLaunch) {
    const defaultDir = savesDir(slug);
    // The launcher supplies -savedir first for ZDoom. DSDA-Doom takes the last -save.
    return launch.engine === "dsda-doom" ? engineSaveDirectory(launch.engine, launch.extraArgs) ?? defaultDir : defaultDir;
  }

  async function zdoomSaveSkill(directory: string, startedAt: Date, endedAt: Date) {
    try {
      const saves = await Promise.all((await readDir(directory))
        .filter(entry => entry.isFile && /\.zds$/i.test(entry.name))
        .map(async entry => {
          const path = await join(directory, entry.name);
          const file = await stat(path).catch(() => null);
          return { path, modifiedAt: file?.mtime?.getTime() ?? 0 };
        }));
      const sessionSaves = saves
        .filter(({ modifiedAt }) => modifiedAt >= startedAt.getTime() && modifiedAt <= endedAt.getTime())
        .sort((a, b) => b.modifiedAt - a.modifiedAt);
      for (const { path } of sessionSaves) {
        const save = await parseSaveFile(path);
        const skill = SKILL_FROM_NUMBER[save?.skill ?? -1];
        if (skill) return skill;
      }
    } catch (error) {
      if (!isNotFoundError(error)) console.warn("Failed to read difficulty from saves:", error);
    }
  }

  async function prepareDemoRecording(directory: string, startedAt: Date) {
    const demoDir = await sessionDirectory(directory, startedAt);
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

  async function stageRecordedSave(slug: string, log: GameplayLog, save: SessionSave, startedAt: Date) {
    if (!log.launch || log.wadSlug !== slug) throw new Error("This session has no recorded launch settings.");
    const args = sessionSaveLoadArgs(log.launch.engine, save.filename);
    const source = save.archived
      ? await sessionArchivePath(await sessionDirectory(sessionsDir(slug), new Date(log.startedAt)), save)
      : await join(originalSaveDirectory(slug, log.launch), save.filename);
    const info = await lstat(source).catch(() => null);
    if (!info?.isFile || info.isSymlink || !info.size) throw new Error("The recorded save file is missing or empty.");
    if (!save.archived && info.mtime?.getTime() !== save.savedAt) {
      throw new Error("This save slot has been overwritten since the session was recorded.");
    }
    // DSDA-Doom loads by slot, and either engine may quicksave over its active
    // slot. Give the resumed run its own writable copy.
    const directory = await join(await sessionDirectory(sessionsDir(slug), startedAt), "resume");
    await mkdir(directory, { recursive: true });
    await copyFile(source, await join(directory, save.filename));
    if (!save.archived && (await lstat(source)).mtime?.getTime() !== save.savedAt) {
      throw new Error("This save slot was overwritten during launch.");
    }
    return { directory, args };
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
    launchSkill: SkillLevel | undefined,
    rawLines: Array<[number, string]>,
    startedAt: Date,
    endedAt: Date,
    launch?: SessionLaunch,
    demoDir?: string,
    saves?: SessionSave[],
    saveDirectory?: string,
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
    const zdoomReport = launch && launch.engine !== "dsda-doom" ? zdoomReportedSkill(rawLog) : undefined;
    const reportedSkill = launch?.engine === "dsda-doom"
      ? dsdaReportedSkill(rawLog)
      : launch && !zdoomReport
        ? await zdoomSaveSkill(saveDirectory ?? originalSaveDirectory(slug, launch), startedAt, endedAt) : undefined;
    const demo = demoDir && launch ? await findRecordedDemo(demoDir).catch(error => {
      console.error("Failed to find the recorded demo:", error);
      return undefined;
    }) : undefined;

    // Build the log object
    const log: GameplayLog = {
      schemaVersion: 2,
      wadSlug: slug,
      skill: zdoomReport ? zdoomReport.skill ?? null : reportedSkill ?? launchSkill ?? null,
      skillName: zdoomReport?.skillName,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      durationMs: endedAt.getTime() - startedAt.getTime(),
      events,
      rawLog,
      launch,
      demo,
      saves,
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
    const saveFilesByDirectory = new Map<string, ReturnType<typeof listSessionSaveFiles>>();

    for (const filename of files) {
      try {
        const content = await readTextFile(`${sessionsDirPath}/${filename}`);
        const parsed = GameplayLogSchema.safeParse(JSON.parse(content));
        if (parsed.success) {
          const log = parsed.data;
          if (log.schemaVersion === 1) {
            const reported = !log.launch || log.launch.engine === "dsda-doom"
              ? dsdaReportedSkill(log.rawLog)
              : await zdoomSaveSkill(originalSaveDirectory(slug, log.launch), new Date(log.startedAt), new Date(log.endedAt));
            const explicit = launchArgumentSkill(log.launch?.extraArgs ?? []);
            // Version 1 defaulted to HMP when the launcher had no difficulty information.
            log.skill = reported ?? explicit ?? (log.skill === "HMP" && !log.demo ? null : log.skill);
          }
          if (log.saves && log.launch?.engine === "dsda-doom" && log.wadSlug === slug) {
            const startedAt = new Date(log.startedAt);
            if (Number.isFinite(startedAt.getTime())) {
              await Promise.all(log.saves.filter(save => save.archived && hasLegacySlotLabel(save)).map(async save => {
                const directory = await sessionDirectory(sessionsDirPath, startedAt);
                const path = await sessionArchivePath(directory, save);
                save.label = await describeSessionSave(path, save.filename);
              }));
            }
          } else if (!log.saves && log.launch && log.wadSlug === slug) {
            const directory = originalSaveDirectory(slug, log.launch);
            const key = `${log.launch.engine}:${directory}`;
            let files = saveFilesByDirectory.get(key);
            if (!files) {
              files = listSessionSaveFiles(directory, log.launch.engine).catch(error => {
                if (!isNotFoundError(error)) console.warn("Could not find saves for older sessions:", error);
                return [];
              });
              saveFilesByDirectory.set(key, files);
            }
            const started = Date.parse(log.startedAt);
            const ended = Date.parse(log.endedAt);
            log.saves = await Promise.all((await files)
              .filter(file => file.savedAt >= started && file.savedAt <= ended)
              .sort((a, b) => a.savedAt - b.savedAt)
              .map(async file => ({
                filename: file.filename,
                savedAt: file.savedAt,
                label: await describeSessionSave(file.path, file.filename),
                archived: false,
              })));
          }
          logs.push(log);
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
    stageRecordedSave,
    sessionDirectory,
    loadAllGameplayLogs,
    clearGameplayLogs,
    logsRevision,
  };
}
