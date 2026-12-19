import { join } from "@tauri-apps/api/path";
import { copyFile, lstat, mkdir, readDir, readFile } from "@tauri-apps/plugin-fs";
import type { Engine } from "./doomEngines";
import { isNotFoundError } from "./errors";
import { SessionSaveFilenameSchema, type SessionSave } from "./gameplayLogSchema";
import { parseSaveFile } from "./saveParser";

function dsdaSlot(filename: string) {
  return /^dsda-doom-savegame(\d+)\.dsg$/i.exec(filename)?.[1];
}

export function sessionSaveLoadArgs(engine: Engine, filename: string) {
  if (!SessionSaveFilenameSchema.safeParse(filename).success ||
      (engine === "dsda-doom") !== (dsdaSlot(filename) !== undefined)) {
    throw new Error("This save is incompatible with the recorded engine.");
  }
  return ["-loadgame", dsdaSlot(filename) ?? filename];
}

export function sessionArchivePath(directory: string, save: SessionSave) {
  return join(directory, "saves", String(save.savedAt), save.filename);
}

export function hasLegacySlotLabel(save: SessionSave) {
  const slot = dsdaSlot(save.filename);
  return slot !== undefined && save.label === `Slot ${Number(slot) + 1}`;
}

export async function listSessionSaveFiles(directory: string, engine: Engine) {
  const entries = await readDir(directory);
  const files = await Promise.all(entries.filter(entry =>
    entry.isFile && !entry.isSymlink &&
    SessionSaveFilenameSchema.safeParse(entry.name).success &&
    (engine === "dsda-doom") === (dsdaSlot(entry.name) !== undefined),
  ).map(async entry => {
    const path = await join(directory, entry.name);
    const info = await lstat(path).catch(() => null);
    if (!info?.isFile || info.isSymlink || !info.mtime || !info.size) return;
    return { filename: entry.name, path, savedAt: info.mtime.getTime(), size: info.size };
  }));
  return files.filter(file => file !== undefined);
}

export async function describeSessionSave(path: string, filename: string) {
  if (dsdaSlot(filename) === undefined) return (await parseSaveFile(path))?.title ?? filename;
  // DSDA-Doom stores the save description in the first 24 bytes.
  try {
    const data = await readFile(path);
    const title = new TextDecoder().decode(data.subarray(0, 24)).split("\0")[0].trim();
    if (title) return title;
  } catch (error) {
    console.warn("Could not read the DSDA-Doom save title:", error);
  }
  return filename;
}

export async function trackSessionSaves(
  directory: string,
  archive: string,
  engine: Engine,
  startedAt: Date,
  stagedFilename?: string,
) {
  const stagedAt = stagedFilename
    ? (await lstat(await join(directory, stagedFilename))).mtime?.getTime()
    : undefined;
  const saves = new Map<string, SessionSave>();
  let pending: Promise<void> | undefined;
  let reportedError = false;

  async function scan(endedAt?: Date) {
    try {
      const candidates = await listSessionSaveFiles(directory, engine);
      for (const file of candidates) {
        const key = `${file.savedAt}/${file.filename}`;
        if (file.savedAt < startedAt.getTime() || file.savedAt > (endedAt?.getTime() ?? Date.now()) ||
            (!endedAt && Date.now() - file.savedAt < 250) ||
            (file.filename === stagedFilename && file.savedAt === stagedAt) || saves.has(key)) continue;
        const destination = await join(archive, "saves", String(file.savedAt));
        await mkdir(destination, { recursive: true });
        const copy = await join(destination, file.filename);
        await copyFile(file.path, copy);
        const after = await lstat(file.path).catch(() => null);
        if (after?.mtime?.getTime() !== file.savedAt || after?.size !== file.size) continue;
        const label = await describeSessionSave(copy, file.filename);
        saves.set(key, { filename: file.filename, savedAt: file.savedAt, label, archived: true });
      }
    } catch (error) {
      if (!reportedError && !isNotFoundError(error)) {
        reportedError = true;
        console.warn("Could not archive a gameplay save:", error);
      }
    }
  }

  const timer = setInterval(() => {
    if (!pending) pending = scan().finally(() => { pending = undefined; });
  }, 1000);
  return async (endedAt: Date) => {
    clearInterval(timer);
    await pending;
    await scan(endedAt);
    return [...saves.values()].sort((a, b) => a.savedAt - b.savedAt);
  };
}
