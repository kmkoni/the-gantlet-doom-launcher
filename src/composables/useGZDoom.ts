import { ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { appDataDir, join } from "@tauri-apps/api/path";
import { mkdir, writeFile } from "@tauri-apps/plugin-fs";
import { IWADS, type Iwad, type WadEntry } from "../lib/schema";
import type { SkillLevel } from "../lib/statsSchema";
import { launchArgumentSkill, type GameplayLog, type SessionLaunch, type SessionSave } from "../lib/gameplayLogSchema";
import { useSettings } from "./useSettings";
import { useGameplayLog } from "./useGameplayLog";
import { useLibrary } from "./useLibrary";
import { isExistsError } from "../lib/errors";
import { addDemoRecordingArgs, engineLaunchArgs, engineSaveDirectory, type EngineChoice } from "../lib/doomEngines";
import { ZDOOM_GAMEPLAY_LOG_FILENAME, zdoomGameplayLogArchive } from "../lib/zdoomGameplayLog";
import { trackSessionSaves } from "../lib/sessionSaves";

// Session tracking for gameplay log
interface SessionInfo {
  slug: string;
  directory: string;
  skill?: SkillLevel;
  startedAt: Date;
  launch?: SessionLaunch;
  demoDir?: string;
  saveDir?: string;
  finishSaves?: (endedAt: Date) => Promise<SessionSave[]>;
}

type DemoLaunch = { mode: "record" } | { mode: "play"; path: string };
export type SaveLaunch = { log: GameplayLog; save: SessionSave };

// Singleton state - shared across all components
const isRunning = ref(false);
const availableIwads = ref<Iwad[]>([]);
const currentSession = ref<SessionInfo | null>(null);
const iwadPaths = new Map<Iwad, string>();

// The Rust side emits "gzdoom-exited" from the thread that wait()s on the
// spawned engine process — no polling needed. Registered once, before the
// first launch.
let exitListener: UnlistenFn | null = null;

async function addZDoomGameplayLogging(choice: EngineChoice, args: string[]) {
  // Keep the file list compatible with other peers in multiplayer.
  if (choice.engine === "dsda-doom" || args.some(arg => /^-(?:host|join)$/i.test(arg))) return;

  try {
    if (choice.engine === "gzdoom") {
      const version = await invoke<string>("get_engine_version", { enginePath: choice.path }).catch(() => "");
      const major = /\b(\d+)\.\d+/.exec(version)?.[1];
      if (major && Number(major) < 4) return;
    }
    const directory = await appDataDir();
    await mkdir(directory, { recursive: true });
    const path = await join(directory, ZDOOM_GAMEPLAY_LOG_FILENAME);
    await writeFile(path, new Uint8Array(zdoomGameplayLogArchive()));
    args.push("-file", path);
  } catch (error) {
    console.warn("Could not enable ZDoom difficulty logging:", error);
  }
}

async function handleEngineExit() {
  const session = currentSession.value;
  currentSession.value = null;
  const endedAt = new Date();
  let log: Array<[number, string]> | null = null;
  try {
    if (session) log = await invoke<Array<[number, string]> | null>("get_gzdoom_log");
  } catch (e) {
    console.error("Failed to read gameplay log:", e);
  }
  try {
    if (session) {
      const saves = await session.finishSaves?.(endedAt);
      if (!log && !saves?.length) return;
      const { saveGameplayLog } = useGameplayLog();
      await saveGameplayLog(
        session.slug, session.directory, session.skill, log ?? [], session.startedAt, endedAt,
        session.launch, session.demoDir, saves, session.saveDir,
      );
    }
  } catch (e) {
    console.error("Failed to save gameplay log:", e);
  } finally {
    isRunning.value = false;
  }
}

export function useGZDoom() {
  const { settings } = useSettings();
  const lib = useLibrary();

  async function detectIwads() {
    if (!settings.value.libraryPath) {
      console.warn("[detectIwads] No libraryPath set, skipping");
      return;
    }
    const files = await lib.readIwadFiles();
    iwadPaths.clear();
    availableIwads.value = IWADS.filter(iwad => {
      const path = files.get(`${iwad}.wad`);
      if (!path) return false;
      iwadPaths.set(iwad, path);
      return true;
    });
    console.log("[detectIwads] Available IWADs:", availableIwads.value);
  }

  function iwadPath(iwad: Iwad): string | undefined {
    return iwadPaths.get(iwad);
  }

  async function launch(
    choice: EngineChoice,
    wadPath: string,
    iwad: Iwad,
    // Load order matters: dependencies (resource packs) come before the
    // main WAD so it overrides them; mods come after so they override it.
    depFiles: string[] = [],
    modFiles: string[] = [],
    wadSlug?: string,
    extraArgs: string[] = [],
    sourcePort?: WadEntry["sourcePort"],
    sessionLaunch?: SessionLaunch,
    demo?: DemoLaunch,
    resume?: SaveLaunch,
  ) {
    if (isRunning.value) throw new Error("A Doom engine is already running.");
    if (demo?.mode === "record" && choice.engine !== "dsda-doom") {
      throw new Error("Demo recording requires DSDA-Doom.");
    }

    const baseWad = iwadPath(iwad);
    if (!baseWad) throw new Error(`IWAD ${iwad} not detected`);

    // Create per-WAD save directory if slug provided
    const saveDir = wadSlug ? lib.savesDir(wadSlug) : null;
    if (saveDir) {
      try {
        await mkdir(saveDir, { recursive: true });
      } catch (e) {
        if (!isExistsError(e)) throw e;
        // Directory already exists - that's fine
      }
    }

    const files = [...depFiles, ...(wadPath ? [wadPath] : []), ...modFiles];
    if (isRunning.value) throw new Error("A Doom engine is already running.");

    isRunning.value = true;
    try {
      const gameplayLog = useGameplayLog();
      const startedAt = new Date();
      const staged = resume && wadSlug
        ? await gameplayLog.stageRecordedSave(wadSlug, resume.log, resume.save, startedAt) : undefined;
      const args = engineLaunchArgs(choice.engine, baseWad, files, staged?.directory ?? saveDir, extraArgs, sourcePort);
      if (staged) args.push(...staged.args);
      if (demo?.mode === "play") args.push("-playdemo", demo.path);
      else if (wadSlug) {
        await addZDoomGameplayLogging(choice, args);
        const directory = lib.sessionsDir(wadSlug);
        const recording = demo?.mode === "record"
          ? await gameplayLog.prepareDemoRecording(directory, startedAt)
          : undefined;
        if (recording) addDemoRecordingArgs(iwad, args, recording.path);
        let launchDetails = sessionLaunch;
        if (recording && sessionLaunch) {
          // Retain the gameplay defaults selected by recording so saves can be
          // loaded with that compatibility level without starting another demo.
          const recordedArgs = [...sessionLaunch.extraArgs];
          for (const flag of ["-complevel", "-skill"]) {
            const matches = (arg: string) => arg.toLowerCase() === flag || (flag === "-complevel" && /^-cl$/i.test(arg));
            const index = args.findIndex(matches);
            if (index >= 0 && args[index + 1] && !recordedArgs.some(matches)) recordedArgs.push(flag, args[index + 1]);
          }
          launchDetails = { ...sessionLaunch, extraArgs: recordedArgs };
        }
        const actualSaveDir = engineSaveDirectory(choice.engine, args);
        const finishSaves = actualSaveDir && launchDetails
          ? await trackSessionSaves(
            actualSaveDir, await gameplayLog.sessionDirectory(directory, startedAt),
            choice.engine, startedAt, resume?.save.filename,
          )
          : undefined;
        currentSession.value = {
          slug: wadSlug, directory, skill: launchArgumentSkill(args), startedAt,
          launch: launchDetails, demoDir: recording?.directory, saveDir: actualSaveDir, finishSaves,
        };
      }
      // Register the listener before the engine can exit.
      if (!exitListener) {
        exitListener = await listen("gzdoom-exited", handleEngineExit);
      }
      await invoke("launch_gzdoom", { gzdoomPath: choice.path, args });
    } catch (e) {
      const session = currentSession.value;
      currentSession.value = null;
      await session?.finishSaves?.(new Date());
      isRunning.value = false;
      throw e;
    }
  }

  return { isRunning, availableIwads, detectIwads, iwadPath, launch };
}
