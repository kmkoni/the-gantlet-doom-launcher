<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch, useTemplateRef } from "vue";
import { confirm, open } from "@tauri-apps/plugin-dialog";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { stat } from "@tauri-apps/plugin-fs";
import Sidebar, { type View } from "./components/Sidebar.vue";
import MainView from "./components/MainView.vue";
import ExploreView from "./components/ExploreView.vue";
import IdgamesView from "./components/IdgamesView.vue";
import CacowardsView from "./components/CacowardsView.vue";
import DoomedIndexView from "./components/DoomedIndexView.vue";
import GameplayLogView from "./components/GameplayLogView.vue";
import SettingsView from "./components/SettingsView.vue";
import AboutView from "./components/AboutView.vue";
import DoomTitle from "./components/DoomTitle.vue";
import CustomModView from "./components/CustomModView.vue";
import { useWads } from "./composables/useWads";
import { useGZDoom } from "./composables/useGZDoom";
import { useGameplayLog } from "./composables/useGameplayLog";
import { useDownload } from "./composables/useDownload";
import { useCustomWads } from "./composables/useCustomWads";
import { useLibrary } from "./composables/useLibrary";
import { useSettings } from "./composables/useSettings";
import { useLevelNames } from "./composables/useLevelNames";
import { useStats } from "./composables/useStats";
import { IWADS, type Iwad, type WadEntry } from "./lib/schema";
import { SKILL_FROM_NUMBER, type SkillLevel } from "./lib/statsSchema";
import type { GameplayLog, SessionLaunch } from "./lib/gameplayLogSchema";
import { getDoomedRating } from "./lib/doomedIndex";
import { IWAD_LABELS, IWAD_METADATA } from "./lib/constants";
import { getErrorMessage } from "./lib/errors";
import { basenameOf } from "./lib/platform";
import { ENGINE_NAMES, engineLaunchArgs, launchEngineChoices, type EngineChoice } from "./lib/doomEngines";
import { loadDoomArtwork, type DoomArtwork } from "./lib/doomArtwork";

function synthIwadEntry(iwad: Iwad): WadEntry {
  const meta = IWAD_METADATA[iwad];
  return {
    slug: `iwad-${iwad}`,
    title: IWAD_LABELS[iwad],
    authors: meta.authors.map(name => ({ name })),
    year: meta.year,
    description: meta.description,
    iwad,
    type: "iwad",
    sourcePort: "vanilla",
    requires: [],
    downloads: [],
    thumbnail: meta.thumbnail,
    screenshots: [],
    youtubeVideos: [],
    awards: [],
    tags: [],
    difficulty: "unknown",
    urls: [],
    notes: "",
    extraArgs: [],
    _schemaVersion: 1,
    _source: "manual",
  };
}

type ModType = WadEntry["type"];

declare const window: Window & typeof globalThis & { __TAURI_INTERNALS__?: unknown };


const { wads } = useWads();
const { detectIwads, availableIwads, iwadPath, launch, isRunning } = useGZDoom();
const { recordedDemoPath } = useGameplayLog();
const lib = useLibrary();

const artwork = ref<DoomArtwork>({});
const artworkStyle = computed(() => Object.fromEntries(
  Object.entries(artwork.value)
    .filter(([role, url]) => role !== "uac" && typeof url === "string")
    .map(([role, url]) => [`--doom-${role}`, `url("${url}")`]),
));
const artworkIwads: Iwad[] = ["doom2", "doom", "plutonia", "tnt"];
watch(availableIwads, async (_iwads, _previous, onCleanup) => {
  const paths = artworkIwads.map(iwadPath).filter(path => path !== undefined);
  let superseded = false;
  onCleanup(() => { superseded = true; });
  const loaded = await loadDoomArtwork(paths);
  if (!superseded) artwork.value = loaded;
});

const { loadState: loadDownloadState, downloadWithDeps, downloadWad, deleteWad, isDownloaded, getDownloadInfo, registerOwnedExpansions } = useDownload();

const iwadEntries = computed<WadEntry[]>(() => availableIwads.value.map(synthIwadEntry));
const logEntries = computed(() => [...wads.value, ...IWADS.map(synthIwadEntry)]);
// Official expansions without download URLs appear once their WAD is available locally.
const obtainable = (w: WadEntry) => w.downloads.length > 0 || isDownloaded(w.slug);
const playableEntries = computed<WadEntry[]>(() =>
  [...iwadEntries.value, ...wads.value.filter(w =>
    (w.type !== "gameplay-mod" || w.idgamesPath || w.idgamesId !== undefined) && w.type !== "resource-pack" && obtainable(w))]
);
const exploreEntries = computed<WadEntry[]>(() => wads.value.filter(w => w.type !== "resource-pack" && obtainable(w)));
const doomedEntries = computed(() => [
  ...IWADS.filter(iwad => getDoomedRating(`iwad-${iwad}`)).map(synthIwadEntry),
  ...playableEntries.value.filter(wad => wad.type !== "iwad" && getDoomedRating(wad.slug)),
]);
const { hasSlug: isCustomSlug, removeCustomWad, loadState: loadCustomWads } = useCustomWads();
const { settings, isFirstRun, initSettings, toggleActiveMod, pruneActiveMods } = useSettings();
const { loadAllLevelNames } = useLevelNames();
const { captureStats, loadAllPlaySummaries, refreshPlaySummary } = useStats();

const activeView = ref<View>("main");
const errorMsg = ref("");
const exploreInitialQuery = ref("");
const contentArea = useTemplateRef<HTMLElement>("contentArea");
const engineDialog = useTemplateRef<HTMLDialogElement>("engineDialog");
const pendingLaunch = ref<{
  title: string;
  choices: EngineChoice[];
  additionalWads: string[];
  canRecordDemo: boolean;
  recordDemo: boolean;
  dsdaPistolStart: boolean;
  start: (choice: EngineChoice, additionalWads: string[], recordDemo: boolean) => Promise<void>;
} | null>(null);
const preparingLaunch = ref(false);
const pickingLaunchWads = ref(false);
const launchPickerError = ref("");

watch(activeView, () => contentArea.value?.scrollTo(0, 0), { flush: "post" });
watch(errorMsg, message => {
  if (message) contentArea.value?.scrollTo(0, 0);
}, { flush: "post" });
watch(pendingLaunch, pending => {
  if (pending) engineDialog.value?.showModal();
  else engineDialog.value?.close();
}, { flush: "post" });

function navigate(view: View, query = "") {
  if (view === activeView.value) contentArea.value?.scrollTo(0, 0);
  activeView.value = view;
  exploreInitialQuery.value = query;
}

function chooseEngine(choice: EngineChoice) {
  const pending = pendingLaunch.value;
  if (!pending || pickingLaunchWads.value) return;
  pendingLaunch.value = null;
  void pending.start(choice, pending.additionalWads, pending.recordDemo);
}

async function pickLaunchWads() {
  const pending = pendingLaunch.value;
  if (!pending || pickingLaunchWads.value) return;
  pickingLaunchWads.value = true;
  launchPickerError.value = "";
  try {
    const picked = await open({
      title: "Add WADs for this launch",
      multiple: true,
      filters: [{ name: "Doom WADs", extensions: ["wad"] }],
    });
    if (!picked || pendingLaunch.value !== pending) return;
    const paths = Array.isArray(picked) ? picked : [picked];
    const wadPaths = paths.filter(path => /\.wad$/i.test(path));
    pending.additionalWads = [...new Set([...pending.additionalWads, ...wadPaths])];
    if (wadPaths.length !== paths.length) launchPickerError.value = "Choose files with a .wad extension.";
  } catch (error) {
    if (pendingLaunch.value === pending) launchPickerError.value = getErrorMessage(error);
  } finally {
    pickingLaunchWads.value = false;
  }
}

// Custom-mod importer: full-screen view, not a modal. We remember which view
// the user came from so Cancel / submit returns there.
const customDefaultType = ref<ModType>("megawad");
const customReturnView = ref<View>("main");
const editingCustomWad = ref<WadEntry | null>(null);
function openCustomImporter(defaultType: ModType) {
  editingCustomWad.value = null;
  customDefaultType.value = defaultType;
  customReturnView.value = activeView.value;
  activeView.value = "addCustom";
}
function openCustomEditor(wad: WadEntry) {
  editingCustomWad.value = wad;
  customDefaultType.value = wad.type;
  customReturnView.value = activeView.value;
  activeView.value = "addCustom";
}
function closeCustomImporter() {
  activeView.value = customReturnView.value;
  editingCustomWad.value = null;
}

function finishCustomImport(wad: WadEntry) {
  if (wad.type === "gameplay-mod") {
    editingCustomWad.value = null;
    navigate("explore", wad.title);
  } else {
    closeCustomImporter();
  }
}

// Track last played WAD to refresh its save info when game closes
const lastPlayedSlug = ref<string | null>(null);

// Init is strictly sequential: every step below assumes settings (and thus
// the library path) are loaded. The wads watch is gated on this flag so it
// only handles post-init changes (custom WAD add/remove) — never a partially
// initialized state.
const appInitialized = ref(false);

async function loadWadData(entries: WadEntry[]) {
  if (entries.length === 0) return;
  const slugs = entries.map(w => w.slug);
  await loadAllLevelNames(slugs);
  await loadAllPlaySummaries(slugs);
}

let unlistenAppMenu: UnlistenFn | undefined;
let unmounted = false;
onUnmounted(() => {
  unmounted = true;
  unlistenAppMenu?.();
});

onMounted(async () => {
  if (!window.__TAURI_INTERNALS__) {
    errorMsg.value = "Open in Tauri app, not browser";
    return;
  }
  void listen<"about" | "settings">("app-menu-navigate", ({ payload }) => {
    pendingLaunch.value = null;
    navigate(payload);
  }).then(unlisten => {
    if (unmounted) unlisten();
    else unlistenAppMenu = unlisten;
  }).catch(error => console.error("Could not listen for App menu events:", error));

  try {
    await initSettings();
    await loadDownloadState();
    await registerOwnedExpansions();
    await loadCustomWads();
    await pruneActiveMods(s => wads.value.some(w => w.slug === s) && isDownloaded(s));
    await detectIwads();
    await loadWadData(wads.value);
    appInitialized.value = true;

    // On first run, open Settings so user can verify configuration
    if (isFirstRun.value) {
      activeView.value = "settings";
    }
  } catch (e) {
    console.error("[App] Startup error:", e);
    errorMsg.value = getErrorMessage(e);
  }
});

// Refresh save info and level names when the WAD list changes after init.
watch(wads, async (newWads) => {
  if (!appInitialized.value) return;
  await loadWadData(newWads);
});

// Refresh save info and capture stats when game closes
watch(isRunning, async (running, wasRunning) => {
  if (wasRunning && !running && lastPlayedSlug.value) {
    const slug = lastPlayedSlug.value;
    lastPlayedSlug.value = null;
    await refreshPlaySummary(slug);
    await captureStats(slug);
  }
});

function activeModsForLaunch(launchedSlug: string): WadEntry[] {
  // Require a known WadEntry: a stale download record alone isn't enough,
  // otherwise an orphaned activeMods slug (no catalog/custom entry, but a
  // leftover file in the downloads registry) silently injects -file into
  // every launch with no way to toggle it off from the UI.
  const knownWads = new Map(wads.value.map(w => [w.slug, w]));
  return settings.value.activeMods.flatMap(slug => {
    const mod = knownWads.get(slug);
    return mod && slug !== launchedSlug && isDownloaded(slug) ? [mod] : [];
  });
}

function requiresZDoom(wad: WadEntry): boolean {
  if (wad.sourcePort === "gzdoom" && !isCustomSlug(wad.slug)) return true;
  const info = getDownloadInfo(wad.slug);
  const file = info?.externalPath || info?.wadFilename || info?.filename || wad.downloads[0]?.filename || "";
  return /\.(?:i?pk3|pk7)$/i.test(file);
}

async function handlePlay(
  wad: WadEntry,
  extraArgs?: string[],
  options?: { skill: SkillLevel; title: string; replay?: SessionLaunch; demo?: GameplayLog },
) {
  errorMsg.value = "";
  // Resource packs are pure dependencies (managed via requires + downloadWithDeps).
  // They're filtered out of every user-facing grid, so this is a defensive no-op.
  if (wad.type === "resource-pack") {
    console.warn(`[Play] Unexpected resource-pack launch: ${wad.slug}`);
    return;
  }
  // Gameplay mods contribute files to a map launch. Their catalog cards
  // download the mod first, then let players toggle it in place.
  if (wad.type === "gameplay-mod") {
    try {
      if (isDownloaded(wad.slug)) await toggleActiveMod(wad.slug);
      else await downloadWad(wad);
    } catch (e) {
      console.error(`[Mods] Could not update ${wad.slug}:`, e);
      errorMsg.value = getErrorMessage(e);
    }
    return;
  }
  if (!Object.values(settings.value.engines).some(Boolean)) {
    errorMsg.value = "Add a Doom engine in Settings to play.";
    activeView.value = "settings";
    return;
  }
  if (isRunning.value) {
    errorMsg.value = "Close the running Doom engine before starting another game.";
    return;
  }
  if (preparingLaunch.value || pendingLaunch.value) return;
  if (!availableIwads.value.includes(wad.iwad)) {
    errorMsg.value = `${wad.iwad.toUpperCase()}.WAD not found. In Settings, select an IWAD folder that contains it.`;
    return;
  }
  const replay = options?.replay;
  const knownWads = new Map(wads.value.map(entry => [entry.slug, entry]));
  const mods = replay
    ? replay.mods.map(slug => knownWads.get(slug)).filter(entry => entry !== undefined)
    : activeModsForLaunch(wad.slug);
  const dependencies = wad.requires.map(({ slug }) => knownWads.get(slug)).filter(entry => entry !== undefined);
  if (replay) {
    const missing = [...replay.mods, ...replay.dependencies].filter(slug => !knownWads.has(slug));
    if (missing.length) {
      errorMsg.value = `This session needs files that are missing from the catalog or library: ${missing.join(", ")}.`;
      return;
    }
  }
  const combinedExtra = [...(wad.extraArgs ?? []), ...(extraArgs ?? [])];
  const skillArg = combinedExtra.findLastIndex(arg => arg.toLowerCase() === "-skill");
  const skill = (skillArg >= 0 ? SKILL_FROM_NUMBER[Number(combinedExtra[skillArg + 1]) - 1] : undefined)
    ?? options?.skill ?? "HMP";
  const incompatibleWad = [wad, ...dependencies, ...mods].find(requiresZDoom);
  let dsdaArgumentError = "";
  let dsdaPistolStart = false;
  try {
    dsdaPistolStart = engineLaunchArgs("dsda-doom", "", [], null, combinedExtra)
      .some(arg => arg.toLowerCase() === "-pistolstart");
  } catch (e) {
    dsdaArgumentError = getErrorMessage(e);
  }
  const choices = launchEngineChoices(
    settings.value.engines,
    !!incompatibleWad || !!dsdaArgumentError,
    !isCustomSlug(wad.slug),
  );
  const recordedEngine = replay && choices.find(choice => choice.engine === replay.engine);
  if (replay && !recordedEngine) {
    errorMsg.value = settings.value.engines[replay.engine]
      ? `The recorded session settings no longer work with ${ENGINE_NAMES[replay.engine]}.`
      : `Add ${ENGINE_NAMES[replay.engine]} in Settings to relaunch this session.`;
    return;
  }
  if (!choices.length) {
    const reason = incompatibleWad ? `"${incompatibleWad.title}" requires UZDoom or GZDoom.` : dsdaArgumentError;
    errorMsg.value = `${reason} Add UZDoom or GZDoom in Settings${incompatibleWad && mods.includes(incompatibleWad) ? " or disable the mod in Explore" : ""}.`;
    return;
  }

  async function start(choice: EngineChoice, additionalWads: string[], recordDemo = false) {
    preparingLaunch.value = true;
    try {
      const demo = options?.demo
        ? { mode: "play" as const, path: await recordedDemoPath(wad.slug, options.demo) }
        : recordDemo ? { mode: "record" as const } : undefined;
      const launchArgs = recordDemo && choice.engine === "dsda-doom" && dsdaPistolStart
        ? combinedExtra.filter((arg, index, args) =>
          arg.toLowerCase() !== "-pistolstart"
          && !(arg.toLowerCase() === "+sv_compat_pistolstart" && args[index + 1] === "1")
          && !(arg === "1" && args[index - 1]?.toLowerCase() === "+sv_compat_pistolstart"))
        : combinedExtra;
      await Promise.all(additionalWads.map(async path => {
        const file = await stat(path).catch(() => null);
        if (!file?.isFile) throw new Error(`Could not read the additional WAD at "${path}".`);
      }));
      const modPaths: string[] = [];
      const launchedMods: string[] = [];
      const { wadPath, depPaths } = wad.type === "iwad"
        ? { wadPath: "", depPaths: [] }
        : await downloadWithDeps(wad, wads.value);
      for (const mod of mods) {
        const info = getDownloadInfo(mod.slug);
        if (replay) modPaths.push(await downloadWad(mod));
        else if (info) modPaths.push(info.externalPath || lib.wadFile(info.wadFilename ?? info.filename));
        else continue;
        launchedMods.push(mod.slug);
      }
      const loadedPaths = new Set([iwadPath(wad.iwad), wadPath, ...depPaths, ...modPaths]);
      const extraWadPaths = additionalWads.filter(path => !loadedPaths.has(path));
      const sessionLaunch: SessionLaunch = {
        engine: choice.engine,
        iwad: wad.iwad,
        sourcePort: wad.sourcePort,
        wadType: wad.type,
        extraArgs: launchArgs,
        mods: launchedMods,
        dependencies: wad.type === "iwad" ? [] : dependencies.map(dep => dep.slug),
        additionalWads: extraWadPaths.length ? extraWadPaths : undefined,
      };
      lastPlayedSlug.value = demo?.mode === "play" ? null : wad.slug;
      await launch(
        choice, wadPath, wad.iwad, depPaths, [...modPaths, ...extraWadPaths], wad.slug, skill,
        launchArgs, wad.sourcePort, sessionLaunch, demo,
      );
    } catch (e) {
      console.error(`[Play] Error launching ${wad.slug}:`, e);
      errorMsg.value = getErrorMessage(e);
    } finally {
      preparingLaunch.value = false;
    }
  }

  if (recordedEngine) await start(recordedEngine, replay?.additionalWads ?? []);
  else {
    launchPickerError.value = "";
    const canRecordDemo = !combinedExtra.some(arg =>
      /^(?:-record|-recordfrom|-recordfromto|-playdemo|-timedemo|-fastdemo|-loadgame|\+load)$/i.test(arg));
    pendingLaunch.value = {
      title: options?.title ?? wad.title,
      choices,
      additionalWads: [],
      canRecordDemo,
      recordDemo: false,
      dsdaPistolStart,
      start,
    };
  }
}

function launchDoomedMap(wad: WadEntry, map: string) {
  return handlePlay(wad, ["-skill", "4", "+map", map, "+sv_compat_pistolstart", "1"], {
    skill: "UV",
    title: `${wad.title} · ${map}`,
  });
}

function relaunchSession(wad: WadEntry, log: GameplayLog, playDemo = false) {
  const replay = log.launch;
  const options = { skill: log.skill, title: wad.title, replay, demo: playDemo ? log : undefined };
  const savedArgs = replay?.extraArgs ?? [];
  const args = playDemo ? demoPlaybackArgs(savedArgs) : [...savedArgs];
  const explicitStart = args.some(arg => /^(?:\+map|\+load|-warp|-loadgame|-playdemo|-timedemo)$/i.test(arg));
  const firstLevel = log.events.find(event => event.type === "level_enter");
  if (!playDemo && !explicitStart && firstLevel && /^(MAP\d+[A-Z]?|E\d+M\d+)$/i.test(firstLevel.mapId)) {
    args.push("+map", firstLevel.mapId);
  }
  if (!explicitStart && !args.some(arg => arg.toLowerCase() === "-skill")) {
    const skill = Object.entries(SKILL_FROM_NUMBER).find(([, level]) => level === log.skill);
    if (skill) args.unshift("-skill", String(Number(skill[0]) + 1));
  }
  if (replay) {
    const sessionWad: WadEntry = {
      ...wad,
      iwad: replay.iwad,
      sourcePort: replay.sourcePort,
      type: replay.wadType,
      requires: replay.dependencies.map(slug => ({ slug, name: slug, required: true })),
      extraArgs: [],
    };
    return handlePlay(sessionWad, args, options);
  }
  return handlePlay(wad, args, options);
}

function demoPlaybackArgs(args: string[]): string[] {
  const playbackArgs: string[] = [];
  for (let index = 0; index < args.length; index++) {
    if (/^(?:-warp|\+map)$/i.test(args[index])) {
      // DSDA-Doom treats a playback warp as a request to skip ahead.
      while (index + 1 < args.length && !/^[+-]/.test(args[index + 1])) index++;
    } else {
      playbackArgs.push(args[index]);
    }
  }
  return playbackArgs;
}

async function handleDelete(wad: WadEntry) {
  try {
    const isCustom = isCustomSlug(wad.slug);
    const info = getDownloadInfo(wad.slug);
    const external = isCustom && !!info?.externalPath;
    const message = !isCustom
      ? `Delete downloaded files for "${wad.title}"?`
      : external
        ? `Remove "${wad.title}" from your library? The original file at ${info?.externalPath} stays untouched.`
        : `Remove "${wad.title}" from your library? The imported copy in the library folder will be deleted.`;
    const ok = await confirm(message, {
      title: isCustom ? "Remove custom mod" : "Delete WAD",
      kind: "warning",
    });
    if (!ok) return;
    await deleteWad(wad.slug);
    if (isCustom) await removeCustomWad(wad.slug);
    await pruneActiveMods(s => wads.value.some(w => w.slug === s) && isDownloaded(s));
  } catch (e) {
    errorMsg.value = getErrorMessage(e);
  }
}

</script>

<template>
  <div class="doom-shell h-screen text-zinc-100" :style="artworkStyle">
    <!-- Sidebar -->
    <Sidebar :active-view="activeView" @navigate="navigate" />

    <header class="doom-masthead">
      <p class="doom-wordmark"><DoomTitle :words="artwork.title" /></p>
      <img v-if="artwork.uac" :src="artwork.uac" alt="" class="doom-uac" />
    </header>

    <!-- Main Content -->
    <main ref="contentArea" class="doom-content overflow-y-auto p-4 sm:p-6 lg:p-8">
      <!-- Error Message -->
      <div v-if="errorMsg" class="mb-6 rounded-lg bg-red-900/50 p-4 text-red-200">
        {{ errorMsg }}
        <button class="ml-4 text-red-400 hover:text-red-300" @click="errorMsg = ''">Dismiss</button>
      </div>

      <!-- Views -->
      <MainView
        v-if="activeView === 'main'"
        :wads="playableEntries"
        @play="(wad: WadEntry, args?: string[]) => handlePlay(wad, args)"
        @delete="handleDelete"
        @navigate="navigate"
        @add-custom="openCustomImporter"
        @edit="openCustomEditor"
      />
      <CustomModView
        v-else-if="activeView === 'addCustom'"
        :default-type="customDefaultType"
        :edit-wad="editingCustomWad"
        @cancel="closeCustomImporter"
        @added="finishCustomImport"
      />
      <ExploreView
        v-else-if="activeView === 'explore'"
        :wads="exploreEntries"
        :initial-query="exploreInitialQuery"
        @play="(wad: WadEntry, args?: string[]) => handlePlay(wad, args)"
        @delete="handleDelete"
        @edit="openCustomEditor"
      />
      <CacowardsView
        v-else-if="activeView === 'cacowards'"
        :wads="exploreEntries"
        @play="handlePlay"
        @delete="handleDelete"
        @edit="openCustomEditor"
      />
      <DoomedIndexView
        v-else-if="activeView === 'doomed-index'"
        :wads="doomedEntries"
        :available-iwads="availableIwads"
        :launch-busy="preparingLaunch || !!pendingLaunch || isRunning"
        @play="launchDoomedMap"
      />
      <GameplayLogView
        v-else-if="activeView === 'logs'"
        :wads="logEntries"
        :launch-busy="preparingLaunch || !!pendingLaunch || isRunning"
        @relaunch="relaunchSession"
        @play-demo="(wad, log) => relaunchSession(wad, log, true)"
      />
      <SettingsView v-else-if="activeView === 'settings'" />
      <AboutView v-else-if="activeView === 'about'" :title-words="artwork.title" />
      <KeepAlive>
        <IdgamesView v-if="activeView === 'idgames'" :ready="appInitialized" @view-collection="navigate('main')" />
      </KeepAlive>
    </main>

    <dialog
      ref="engineDialog"
      class="doom-panel doom-launch-dialog"
      aria-labelledby="launch-heading"
      @cancel.prevent="pendingLaunch = null"
    >
      <template v-if="pendingLaunch">
        <h2 id="launch-heading" class="doom-wordmark text-lg">Choose an engine</h2>
        <p class="mt-2 text-zinc-200">{{ pendingLaunch.title }}</p>
        <div class="mt-4 border-b border-zinc-600 pb-4">
          <button
            class="doom-action bg-zinc-700 px-3 py-2 text-sm enabled:hover:bg-zinc-600 disabled:opacity-60"
            :disabled="pickingLaunchWads"
            @click="pickLaunchWads"
          >Add WAD files…</button>
          <ul v-if="pendingLaunch.additionalWads.length" aria-label="Additional WADs" class="mt-2 max-h-32 space-y-1 overflow-y-auto">
            <li v-for="(path, index) in pendingLaunch.additionalWads" :key="path" class="flex items-center justify-between gap-2 text-sm">
              <span class="min-w-0 truncate text-zinc-200" :title="path">{{ basenameOf(path) }}</span>
              <button
                class="shrink-0 px-1 py-1 text-zinc-300 hover:text-white"
                :aria-label="`Remove ${basenameOf(path)}`"
                @click="pendingLaunch.additionalWads.splice(index, 1)"
              >Remove</button>
            </li>
          </ul>
          <p v-if="launchPickerError" class="mt-2 text-sm text-red-200" role="alert">{{ launchPickerError }}</p>
          <template v-if="pendingLaunch.choices.some(choice => choice.engine === 'dsda-doom')">
            <label class="mt-3 flex items-center gap-2 text-sm text-zinc-200">
              <input
                v-model="pendingLaunch.recordDemo"
                type="checkbox"
                class="accent-amber-400"
                :disabled="!pendingLaunch.canRecordDemo"
                :aria-describedby="pendingLaunch.canRecordDemo ? undefined : 'record-demo-hint'"
              />
              Record a demo with DSDA-Doom
            </label>
            <p v-if="!pendingLaunch.canRecordDemo" id="record-demo-hint" class="mt-1 text-xs text-zinc-400">
              A demo or saved game is already specified in the launch arguments.
            </p>
            <p v-if="pendingLaunch.recordDemo && pendingLaunch.dsdaPistolStart" class="mt-1 text-xs text-zinc-400">
              DSDA-Doom carries inventory between maps while recording.
            </p>
          </template>
        </div>
        <div class="mt-5 grid gap-2">
          <button
            v-for="(choice, index) in pendingLaunch.choices"
            :key="choice.engine"
            class="doom-action flex items-center justify-between gap-3 bg-zinc-700 px-4 py-3 text-left enabled:hover:bg-zinc-600 disabled:opacity-60"
            :autofocus="index === 0"
            :disabled="pickingLaunchWads || (pendingLaunch.recordDemo && choice.engine !== 'dsda-doom')"
            @click="chooseEngine(choice)"
          >
            {{ ENGINE_NAMES[choice.engine] }}
            <span v-if="!pendingLaunch.recordDemo && index === 0 && pendingLaunch.choices.length > 1" class="text-xs text-amber-200">Recommended</span>
          </button>
        </div>
        <button class="mt-4 px-2 py-1 text-sm text-zinc-300 hover:text-white" @click="pendingLaunch = null">Cancel</button>
      </template>
    </dialog>

    <!-- Game Running Indicator -->
    <div
      v-if="isRunning"
      class="fixed bottom-4 right-4 rounded-lg bg-rose-600 px-4 py-2 text-white shadow-lg flex items-center gap-2"
    >
      <span class="h-2 w-2 rounded-full bg-white animate-pulse" />
      Game running...
    </div>

  </div>
</template>
