import { ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { appConfigDir, appDataDir, homeDir, join } from "@tauri-apps/api/path";
import { exists, readTextFile, writeTextFile, mkdir, readDir, readFile, writeFile } from "@tauri-apps/plugin-fs";
import { isNotFoundError } from "../lib/errors";
import { getOs } from "../lib/platform";
import { ENGINES, engineForPath, readEnginePaths, type Engine, type EnginePaths } from "../lib/doomEngines";

const OLD_APP_NAME = "gzdoom";

interface Settings {
  engines: EnginePaths;
  libraryPath: string;        // Never null after init
  iwadsPath: string | null;   // Optional folder searched before the library's iwads directory
  activeMods: string[];       // slugs of gameplay mods layered into every launch
}

async function getEngineLocations(): Promise<string[]> {
  const h = await getHome();
  const os = getOs();

  if (os === "mac") {
    return [
      "/Applications/UZDoom.app/Contents/MacOS/uzdoom",
      "/Applications/GZDoom.app/Contents/MacOS/gzdoom",
      "/opt/homebrew/bin/uzdoom",
      "/opt/homebrew/bin/gzdoom",
      "/usr/local/bin/uzdoom",
      "/usr/local/bin/gzdoom",
      await join(h, "Applications", "UZDoom.app", "Contents", "MacOS", "uzdoom"),
      await join(h, "Applications", "GZDoom.app", "Contents", "MacOS", "gzdoom"),
      "/Applications/DSDA-Doom.app/Contents/MacOS/dsda-doom",
      await join(h, "Applications", "DSDA-Doom.app", "Contents", "MacOS", "dsda-doom"),
      "/Applications/dsda-launcher.app/Contents/Resources/dsda-doom",
      await join(h, "Applications", "dsda-launcher.app", "Contents", "Resources", "dsda-doom"),
      "/opt/homebrew/opt/dsda-doom/bin/dsda-doom",
      "/usr/local/opt/dsda-doom/bin/dsda-doom",
      "/opt/homebrew/bin/dsda-doom",
      "/usr/local/bin/dsda-doom",
    ];
  }

  if (os === "linux") {
    return [
      "/usr/bin/uzdoom",
      "/usr/bin/gzdoom",
      "/usr/local/bin/uzdoom",
      "/usr/local/bin/gzdoom",
      "/snap/bin/gzdoom",
      await join(h, ".local", "bin", "uzdoom"),
      await join(h, ".local", "bin", "gzdoom"),
      "/usr/bin/dsda-doom",
      "/usr/local/bin/dsda-doom",
      await join(h, ".local", "bin", "dsda-doom"),
    ];
  }

  return [
    "C:\\Program Files\\GZDoom\\gzdoom.exe",
    "C:\\Program Files\\UZDoom\\uzdoom.exe",
    "C:\\Program Files (x86)\\GZDoom\\gzdoom.exe",
    "C:\\Program Files (x86)\\UZDoom\\uzdoom.exe",
    await join(h, "scoop", "apps", "gzdoom", "current", "gzdoom.exe"),
    await join(h, "scoop", "apps", "uzdoom", "current", "uzdoom.exe"),
    "C:\\Program Files\\DSDA-Doom\\dsda-doom.exe",
    "C:\\Program Files (x86)\\DSDA-Doom\\dsda-doom.exe",
    await join(h, "scoop", "apps", "dsda-doom", "current", "dsda-doom.exe"),
  ];
}

const KNOWN_IWADS = [
  "doom.wad", "doom2.wad", "plutonia.wad", "tnt.wad",
  "heretic.wad", "hexen.wad", "freedoom1.wad", "freedoom2.wad",
  "nerve.wad", "masterlevels.wad"
];

interface MigratedIwad {
  name: string;
  from: string;  // source directory path
}

const settings = ref<Settings>({ engines: {}, libraryPath: "", iwadsPath: null, activeMods: [] });
const migratedIwads = ref<MigratedIwad[]>([]);
const initialized = ref(false);
const isFirstRun = ref(false);
let home: string | null = null;
let settingsWrite = Promise.resolve();

async function getHome(): Promise<string> {
  if (!home) home = await homeDir();
  return home;
}

async function getSettingsPath(): Promise<string> {
  const configDir = await appConfigDir();
  return join(configDir, "launcher-settings.json");
}

async function getOldSettingsPath(): Promise<string> {
  const h = await getHome();
  return join(h, "Library", "Application Support", OLD_APP_NAME, "launcher-settings.json");
}

async function detectEngines(existing: EnginePaths): Promise<EnginePaths> {
  const paths = { ...existing };
  for (const path of await getEngineLocations()) {
    const engine = engineForPath(path);
    if (!engine || paths[engine]) continue;
    try {
      if (await exists(path)) paths[engine] = path;
    } catch {
      // Permission denied or not found - continue
    }
    if (ENGINES.every(id => paths[id])) break;
  }
  return paths;
}

// Find IWAD files in a directory (returns empty array on error)
async function findIwadsInDir(dir: string): Promise<string[]> {
  try {
    const entries = await readDir(dir);
    return entries
      .map(e => e.name)
      .filter((name): name is string =>
        !!name && KNOWN_IWADS.includes(name.toLowerCase())
      );
  } catch {
    return [];
  }
}

// Copy a single file (readFile + writeFile)
async function copyFile(src: string, dest: string): Promise<void> {
  const data = await readFile(src);
  await writeFile(dest, data);
}

// Populate iwads/ folder from known locations (data folder root, GZDoom folder)
async function populateIwadsFolder(libraryPath: string): Promise<MigratedIwad[]> {
  const h = await getHome();
  const os = getOs();
  const iwadsDir = await join(libraryPath, "iwads");

  // Skip if iwads/ already has content
  const existing = await findIwadsInDir(iwadsDir);
  if (existing.length > 0) return [];

  // Source locations (priority order)
  const sources = [libraryPath];
  if (os === "mac") {
    sources.push(await join(h, "Library", "Application Support", "gzdoom"));
  } else if (os === "linux") {
    sources.push(await join(h, ".config", "gzdoom"));
    sources.push(await join(h, ".local", "share", "gzdoom"));
  } else {
    sources.push(await join(h, "Saved Games", "GZDoom"));
    sources.push(await join(h, "Documents", "My Games", "GZDoom"));
  }

  await mkdir(iwadsDir, { recursive: true });

  const copied: MigratedIwad[] = [];
  const copiedNames: string[] = [];
  for (const srcDir of sources) {
    const iwads = await findIwadsInDir(srcDir);
    for (const name of iwads) {
      if (copiedNames.map(n => n.toLowerCase()).includes(name.toLowerCase())) continue;
      const srcPath = await join(srcDir, name);
      const destPath = await join(iwadsDir, name);
      await copyFile(srcPath, destPath);
      copied.push({ name, from: srcDir });
      copiedNames.push(name);
    }
  }

  return copied;
}

export function useSettings() {
  async function initSettings(): Promise<void> {
    if (initialized.value) return;

    const newConfigDir = await appConfigDir();
    const newDefaultLibrary = await appDataDir();  // New users get app data folder

    const newPath = await getSettingsPath();
    const oldPath = getOs() === "mac" ? await getOldSettingsPath() : null;
    let needsMigration = false;
    let settingsExist = false;
    let hasEngineList = false;

    function applySavedSettings(content: string) {
      const parsed = JSON.parse(content);
      hasEngineList = !!parsed.engines && typeof parsed.engines === "object" && !Array.isArray(parsed.engines);
      settings.value.engines = readEnginePaths(parsed.engines, parsed.gzdoomPath);
      if (typeof parsed.libraryPath === "string") settings.value.libraryPath = parsed.libraryPath;
      if (typeof parsed.iwadsPath === "string" && parsed.iwadsPath) settings.value.iwadsPath = parsed.iwadsPath;
      if (Array.isArray(parsed.activeMods)) settings.value.activeMods = parsed.activeMods;
    }

    // 1. Try new location first
    try {
      if (await exists(newPath)) {
        settingsExist = true;
        applySavedSettings(await readTextFile(newPath));
      }
    } catch (e) {
      if (!isNotFoundError(e)) console.error("Failed to read new settings:", e);
    }

    // 2. Try old location (only if new didn't exist)
    if (!settingsExist && oldPath) {
      try {
        if (await exists(oldPath)) {
          settingsExist = true;
          applySavedSettings(await readTextFile(oldPath));
          needsMigration = true;
        }
      } catch (e) {
        if (!isNotFoundError(e)) console.error("Failed to read old settings:", e);
      }
    }

    isFirstRun.value = !settingsExist;
    let needsSave = needsMigration;

    for (const key of ["libraryPath", "iwadsPath"] as const) {
      const path = settings.value[key];
      if (!path) continue;
      const migrated = await invoke<string>("resolve_migrated_data_path", { path });
      if (migrated !== path) {
        settings.value[key] = migrated;
        needsSave = true;
      }
    }

    // 3. Fill defaults for missing values
    if (!settings.value.libraryPath) {
      settings.value.libraryPath = newDefaultLibrary;
      needsSave = true;
    }
    if (!hasEngineList) {
      settings.value.engines = await detectEngines(settings.value.engines);
      needsSave = true;
    }

    // 4. Save to new location (always save on first run to ensure settings persist)
    if (needsSave || !settingsExist) {
      try {
        if (!(await exists(newConfigDir))) {
          await mkdir(newConfigDir, { recursive: true });
        }
        await saveSettings();
        console.log("[initSettings] Saved settings to", newPath);
      } catch (e) {
        console.error("[initSettings] Failed to save settings:", e);
      }
    }

    // 5. Migrate IWADs to iwads/ subfolder
    try {
      const copied = await populateIwadsFolder(settings.value.libraryPath);
      migratedIwads.value = copied;
    } catch (e) {
      console.error("Failed to migrate IWADs:", e);
    }

    initialized.value = true;
  }

  async function saveSettings(update: Partial<Settings> = {}): Promise<void> {
    const write = settingsWrite.catch(() => {}).then(async () => {
      const snapshot = JSON.stringify({ ...settings.value, ...update }, null, 2);
      await writeTextFile(await getSettingsPath(), snapshot);
      Object.assign(settings.value, update);
    });
    settingsWrite = write;
    await write;
  }

  async function setEnginePath(engine: Engine, path?: string): Promise<void> {
    const paths = { ...settings.value.engines };
    if (path) paths[engine] = path;
    else delete paths[engine];
    settings.value.engines = paths;
    await saveSettings();
  }

  async function setLibraryPath(path: string): Promise<void> {
    settings.value.libraryPath = path;
    await saveSettings();
  }

  function setIwadsPath(path: string | null): Promise<void> {
    return saveSettings({ iwadsPath: path });
  }

  async function toggleActiveMod(slug: string): Promise<void> {
    const idx = settings.value.activeMods.indexOf(slug);
    if (idx === -1) settings.value.activeMods.push(slug);
    else settings.value.activeMods.splice(idx, 1);
    await saveSettings();
  }

  // Caller-supplied predicate: a slug is kept only if it's still a known,
  // launchable mod. Callers should require both a matching WadEntry and a
  // present download — checking download alone leaves orphaned slugs behind.
  async function pruneActiveMods(isKeepable: (slug: string) => boolean): Promise<void> {
    const before = settings.value.activeMods.length;
    settings.value.activeMods = settings.value.activeMods.filter(isKeepable);
    if (settings.value.activeMods.length !== before) await saveSettings();
  }

  return {
    settings,
    isFirstRun,
    migratedIwads,
    initSettings,
    setEnginePath,
    setLibraryPath,
    setIwadsPath,
    toggleActiveMod,
    pruneActiveMods,
  };
}
