<script setup lang="ts">
import { computed, ref, onMounted, watch, useTemplateRef } from "vue";
import { confirm } from "@tauri-apps/plugin-dialog";
import Sidebar, { type View } from "./components/Sidebar.vue";
import MainView from "./components/MainView.vue";
import ExploreView from "./components/ExploreView.vue";
import CacowardsView from "./components/CacowardsView.vue";
import DoomedIndexView from "./components/DoomedIndexView.vue";
import GameplayLogView from "./components/GameplayLogView.vue";
import SettingsView from "./components/SettingsView.vue";
import AboutView from "./components/AboutView.vue";
import DoomTitle from "./components/DoomTitle.vue";
import CustomModView from "./components/CustomModView.vue";
import { useWads } from "./composables/useWads";
import { useGZDoom } from "./composables/useGZDoom";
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
import { shortenPath } from "./lib/platform";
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
// Entries with no download URL (official expansions sourced from GOG
// installers) only appear once their file is owned/imported.
const obtainable = (w: WadEntry) => w.downloads.length > 0 || isDownloaded(w.slug);
const playableEntries = computed<WadEntry[]>(() =>
  [...iwadEntries.value, ...wads.value.filter(w => w.type !== "gameplay-mod" && w.type !== "resource-pack" && obtainable(w))]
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
  start: (choice: EngineChoice) => Promise<void>;
} | null>(null);
const preparingLaunch = ref(false);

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
  pendingLaunch.value = null;
  if (pending) void pending.start(choice);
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

onMounted(async () => {
  if (!window.__TAURI_INTERNALS__) {
    errorMsg.value = "Open in Tauri app, not browser";
    return;
  }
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
    await refreshPlaySummary(lastPlayedSlug.value);
    await captureStats(lastPlayedSlug.value);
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
  options?: { skill: SkillLevel; title: string; replay?: SessionLaunch },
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
    const shortPath = shortenPath(settings.value.libraryPath);
    errorMsg.value = `${wad.iwad.toUpperCase()}.WAD not found in ${shortPath}. This IWAD is required to run the mod.`;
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
  try {
    engineLaunchArgs("dsda-doom", "", [], null, combinedExtra);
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

  async function start(choice: EngineChoice) {
    preparingLaunch.value = true;
    try {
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
      const sessionLaunch: SessionLaunch = {
        engine: choice.engine,
        iwad: wad.iwad,
        sourcePort: wad.sourcePort,
        wadType: wad.type,
        extraArgs: combinedExtra,
        mods: launchedMods,
        dependencies: wad.type === "iwad" ? [] : dependencies.map(dep => dep.slug),
      };
      lastPlayedSlug.value = wad.slug;
      await launch(
        choice, wadPath, wad.iwad, depPaths, modPaths, wad.slug, skill,
        combinedExtra, wad.sourcePort, sessionLaunch,
      );
    } catch (e) {
      console.error(`[Play] Error launching ${wad.slug}:`, e);
      errorMsg.value = getErrorMessage(e);
    } finally {
      preparingLaunch.value = false;
    }
  }

  if (recordedEngine) await start(recordedEngine);
  else if (choices.length === 1) await start(choices[0]);
  else pendingLaunch.value = { title: options?.title ?? wad.title, choices, start };
}

function launchDoomedMap(wad: WadEntry, map: string) {
  return handlePlay(wad, ["-skill", "4", "+map", map, "+sv_compat_pistolstart", "1"], {
    skill: "UV",
    title: `${wad.title} · ${map}`,
  });
}

function relaunchSession(wad: WadEntry, log: GameplayLog) {
  const replay = log.launch;
  const options = { skill: log.skill, title: wad.title, replay };
  const args = [...(replay?.extraArgs ?? [])];
  const explicitStart = args.some(arg => /^(?:\+map|\+load|-warp|-loadgame|-playdemo|-timedemo)$/i.test(arg));
  const firstLevel = log.events.find(event => event.type === "level_enter");
  if (!explicitStart && firstLevel && /^(MAP\d+[A-Z]?|E\d+M\d+)$/i.test(firstLevel.mapId)) {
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
      />
      <SettingsView v-else-if="activeView === 'settings'" />
      <AboutView v-else-if="activeView === 'about'" :title-words="artwork.title" />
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
        <div class="mt-5 grid gap-2">
          <button
            v-for="(choice, index) in pendingLaunch.choices"
            :key="choice.engine"
            class="doom-action flex items-center justify-between gap-3 bg-zinc-700 px-4 py-3 text-left hover:bg-zinc-600"
            :autofocus="index === 0"
            @click="chooseEngine(choice)"
          >
            {{ ENGINE_NAMES[choice.engine] }}
            <span v-if="index === 0" class="text-xs text-amber-200">Recommended</span>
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
