import { ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { mkdir } from "@tauri-apps/plugin-fs";
import { IWADS, type Iwad, type WadEntry } from "../lib/schema";
import type { SkillLevel } from "../lib/statsSchema";
import type { SessionLaunch } from "../lib/gameplayLogSchema";
import { useSettings } from "./useSettings";
import { useGameplayLog } from "./useGameplayLog";
import { useLibrary } from "./useLibrary";
import { isExistsError } from "../lib/errors";
import { addDemoRecordingArgs, engineLaunchArgs, type EngineChoice } from "../lib/doomEngines";

// Session tracking for gameplay log
interface SessionInfo {
  slug: string;
  directory: string;
  skill: SkillLevel;
  startedAt: Date;
  launch?: SessionLaunch;
  demoDir?: string;
}

type DemoLaunch = { mode: "record" } | { mode: "play"; path: string };

// Singleton state - shared across all components
const isRunning = ref(false);
const availableIwads = ref<Iwad[]>([]);
const currentSession = ref<SessionInfo | null>(null);
const iwadPaths = new Map<Iwad, string>();

// The Rust side emits "gzdoom-exited" from the thread that wait()s on the
// spawned engine process — no polling needed. Registered once, before the
// first launch.
let exitListener: UnlistenFn | null = null;

async function handleEngineExit() {
  const session = currentSession.value;
  currentSession.value = null;
  const endedAt = new Date();
  let log: Array<[number, string]> | null = null;
  try {
    if (session) log = await invoke<Array<[number, string]> | null>("get_gzdoom_log");
  } catch (e) {
    console.error("Failed to read gameplay log:", e);
  } finally {
    isRunning.value = false;
  }
  if (session && log) {
    try {
      const { saveGameplayLog } = useGameplayLog();
      await saveGameplayLog(
        session.slug, session.directory, session.skill, log, session.startedAt, endedAt,
        session.launch, session.demoDir,
      );
    } catch (e) {
      console.error("Failed to save gameplay log:", e);
    }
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
    skill: SkillLevel = "HMP",
    extraArgs: string[] = [],
    sourcePort?: WadEntry["sourcePort"],
    sessionLaunch?: SessionLaunch,
    demo?: DemoLaunch,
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
    const args = engineLaunchArgs(choice.engine, baseWad, files, saveDir, extraArgs, sourcePort);

    if (isRunning.value) throw new Error("A Doom engine is already running.");

    isRunning.value = true;
    try {
      if (demo?.mode === "play") args.push("-playdemo", demo.path);
      else if (wadSlug) {
        const directory = lib.sessionsDir(wadSlug);
        const startedAt = new Date();
        const recording = demo?.mode === "record"
          ? await useGameplayLog().prepareDemoRecording(directory, startedAt)
          : undefined;
        if (recording) addDemoRecordingArgs(iwad, args, recording.path);
        currentSession.value = {
          slug: wadSlug, directory, skill, startedAt, launch: sessionLaunch, demoDir: recording?.directory,
        };
      }
      // Register the listener before the engine can exit.
      if (!exitListener) {
        exitListener = await listen("gzdoom-exited", handleEngineExit);
      }
      await invoke("launch_gzdoom", { gzdoomPath: choice.path, args });
    } catch (e) {
      currentSession.value = null;
      isRunning.value = false;
      throw e;
    }
  }

  return { isRunning, availableIwads, detectIwads, iwadPath, launch };
}
