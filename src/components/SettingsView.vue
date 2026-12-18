<script setup lang="ts">
import { ref, watch, onMounted, computed } from "vue";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { open as openShell } from "@tauri-apps/plugin-shell";
import { invoke } from "@tauri-apps/api/core";
import { mkdir } from "@tauri-apps/plugin-fs";
import { join } from "@tauri-apps/api/path";
import { Check, X } from "@lucide/vue";
import { useSettings } from "../composables/useSettings";
import { useGogImport } from "../composables/useGogImport";
import { useGZDoom } from "../composables/useGZDoom";
import { useLibrary } from "../composables/useLibrary";
import { useDownload } from "../composables/useDownload";
import { useWads } from "../composables/useWads";
import type { Iwad } from "../lib/schema";
import { shortenPath, getOs } from "../lib/platform";
import { ENGINES, ENGINE_NAMES, engineForPath, type Engine } from "../lib/doomEngines";
import { getErrorMessage } from "../lib/errors";

const { settings, migratedIwads, setEnginePath, setLibraryPath } = useSettings();
const { checkInnoextract, importFromGOG, innoextractInstallHint } = useGogImport();
const { availableIwads, detectIwads } = useGZDoom();
const { wads } = useWads();
const { iwadsDir } = useLibrary();
const { registerOwnedExpansions } = useDownload();

// IWADs required by games in the catalog
const requiredIwads = computed<Iwad[]>(() => {
  const iwadSet = new Set<Iwad>();
  for (const wad of wads.value) {
    iwadSet.add(wad.iwad);
  }
  // Sort by importance: doom2, doom, then others alphabetically
  const priority: Iwad[] = ["doom2", "doom", "plutonia", "tnt", "heretic", "hexen", "freedoom1", "freedoom2"];
  return priority.filter(iwad => iwadSet.has(iwad));
});

const hasAnyIwad = computed(() => requiredIwads.value.some(iwad => availableIwads.value.includes(iwad)));

// Group migrated IWADs by source path for display
const migratedIwadsBySource = computed(() => {
  const groups = new Map<string, string[]>();
  for (const iwad of migratedIwads.value) {
    const existing = groups.get(iwad.from) || [];
    existing.push(iwad.name);
    groups.set(iwad.from, existing);
  }
  return Array.from(groups.entries()).map(([from, names]) => ({
    from: shortenPath(from),
    names: names.join(", "),
  }));
});

const errorMsg = ref("");
const engineVersions = ref<Partial<Record<Engine, string>>>({});
const hasInnoextract = ref(false);
const gogImporting = ref(false);
const gogImportResult = ref<{ success: boolean; message: string } | null>(null);
const refreshingIwads = ref(false);

watch(() => settings.value.engines, (paths, previous) => {
  for (const engine of ENGINES) {
    const enginePath = paths[engine];
    if (enginePath === previous?.[engine]) continue;
    delete engineVersions.value[engine];
    if (!enginePath) continue;
    void invoke<string>("get_engine_version", { enginePath }).then(version => {
      if (settings.value.engines[engine] === enginePath) engineVersions.value[engine] = version;
    }).catch(e => console.warn("Could not read Doom engine version:", e));
  }
}, { immediate: true });

// Check innoextract availability
async function checkInnoextractAvailability() {
  hasInnoextract.value = await checkInnoextract();
}
onMounted(checkInnoextractAvailability);

// Handle GOG import button click
async function handleGOGButtonClick() {
  // If innoextract not found, re-check
  if (!hasInnoextract.value) {
    hasInnoextract.value = await checkInnoextract();
    if (!hasInnoextract.value) {
      gogImportResult.value = {
        success: false,
        message: `innoextract not found. Install with: ${innoextractInstallHint()}`,
      };
    }
    return;
  }

  // Proceed with import
  await browseAndImportGOG();
}

// Import from GOG installer
async function browseAndImportGOG() {
  gogImportResult.value = null;
  const selected = await openDialog({
    title: "Select GOG Doom Installer",
    filters: [{ name: "Installer", extensions: ["exe"] }],
    directory: false,
    multiple: false,
  });
  if (!selected) return;

  const installerPath = typeof selected === "string" ? selected : selected[0];
  gogImporting.value = true;
  try {
    const result = await importFromGOG(installerPath);
    await detectIwads();
    const playable = await registerOwnedExpansions();
    if (result.extractedWads.length > 0) {
      const expansionNote = playable.length > 0 ? ` — now playable: ${playable.join(", ")}` : "";
      gogImportResult.value = {
        success: true,
        message: `Extracted: ${result.extractedWads.join(", ")}${expansionNote}`,
      };
    } else {
      gogImportResult.value = {
        success: false,
        message: "No WAD files were extracted",
      };
    }
  } catch (e) {
    gogImportResult.value = {
      success: false,
      message: e instanceof Error ? e.message : String(e),
    };
  } finally {
    gogImporting.value = false;
  }
}

async function browseEngine(engine: Engine) {
  const os = getOs();
  const macFilter = { name: "Mac Application", extensions: ["app"] };
  const winFilter = { name: "Windows Executable", extensions: ["exe"] };
  const anyFilter = { name: "Any", extensions: ["*"] };
  const filters = os === "mac"
    ? [macFilter, winFilter, anyFilter]
    : os === "win"
      ? [winFilter, macFilter, anyFilter]
      : [anyFilter, macFilter, winFilter];
  try {
    const path = await openDialog({
      title: engine === "dsda-doom" ? "Select DSDA-Doom or dsda-launcher.app" : `Select ${ENGINE_NAMES[engine]}`,
      filters,
      directory: false,
      multiple: false,
    });
    if (!path) return;
    const execPath = await invoke<string>("resolve_engine_path", { selected: path });
    if (engineForPath(execPath) !== engine) {
      throw new Error(`Select the ${ENGINE_NAMES[engine]} executable or application for this row.`);
    }
    await setEnginePath(engine, execPath);
    errorMsg.value = "";
  } catch (e) {
    console.error("Failed to select Doom engine:", e);
    errorMsg.value = getErrorMessage(e);
  }
}

async function removeEngine(engine: Engine) {
  try {
    await setEnginePath(engine);
    errorMsg.value = "";
  } catch (e) {
    console.error("Failed to update Doom engines:", e);
    errorMsg.value = getErrorMessage(e);
  }
}

async function browseLibrary() {
  const selected = await openDialog({
    title: "Select Data Folder",
    directory: true,
    multiple: false,
  });
  if (selected) {
    const path = typeof selected === "string" ? selected : selected[0];
    // The folder must be usable before we store it: creating iwads/ here
    // rejects unwritable picks (e.g. system /Library) at dialog time.
    try {
      await mkdir(await join(path, "iwads"), { recursive: true });
    } catch (e) {
      errorMsg.value = `Cannot use "${path}" as Data Folder: ${e instanceof Error ? e.message : String(e)}`;
      return;
    }
    await setLibraryPath(path);
    errorMsg.value = "";
    await detectIwads();
  }
}

async function openIwadsDirectory() {
  try {
    const dir = iwadsDir();
    await mkdir(dir, { recursive: true });
    await openShell(dir);
  } catch (e) {
    errorMsg.value = e instanceof Error ? e.message : String(e);
  }
}

async function refreshIwads() {
  refreshingIwads.value = true;
  try {
    await detectIwads();
  } finally {
    refreshingIwads.value = false;
  }
}

</script>

<template>
  <div class="space-y-6">
    <h1 class="text-2xl font-bold tracking-tight">Settings</h1>

    <div v-if="errorMsg" class="rounded bg-red-900/50 p-3 text-red-200 text-sm">{{ errorMsg }}</div>

    <div class="space-y-4">
      <section class="doom-panel bg-zinc-800 p-4" aria-labelledby="doom-engines">
        <h2 id="doom-engines" class="text-sm font-semibold text-zinc-100">Doom Engines</h2>
        <div class="mt-2 divide-y divide-zinc-700">
          <div v-for="engine in ENGINES" :key="engine" class="flex items-center justify-between gap-4 py-3">
            <div class="min-w-0">
              <div class="font-medium">{{ ENGINE_NAMES[engine] }} <span class="text-xs text-zinc-400">{{ engineVersions[engine] }}</span></div>
              <p class="mt-1 break-all text-sm text-zinc-400">
                {{ settings.engines[engine] ? shortenPath(settings.engines[engine] ?? null) : "Unconfigured" }}
              </p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <button
                v-if="settings.engines[engine]"
                class="px-2 py-2 text-sm text-zinc-300 hover:text-red-300"
                :aria-label="`Remove ${ENGINE_NAMES[engine]}`"
                @click="removeEngine(engine)"
              >Remove</button>
              <button
                class="doom-action bg-zinc-700 px-3 py-2 text-sm hover:bg-zinc-600"
                :aria-label="`Browse for ${ENGINE_NAMES[engine]}`"
                @click="browseEngine(engine)"
              >Browse</button>
            </div>
          </div>
        </div>
      </section>

      <!-- Data Folder -->
      <div class="rounded-lg bg-zinc-800/50 p-4">
        <div class="flex items-center justify-between">
          <div>
            <label class="text-sm font-medium text-zinc-300">Data Folder</label>
            <p class="text-sm text-zinc-500 mt-1">{{ shortenPath(settings.libraryPath) }}</p>
            <p class="text-xs text-zinc-500 mt-1">Place IWADs in the <code class="bg-zinc-700 px-1 rounded">iwads</code> subfolder. Saves and statistics will also be stored here.</p>
            <p v-for="group in migratedIwadsBySource" :key="group.from" class="text-xs text-green-400 mt-1">
              Copied {{ group.names }} from {{ group.from }}
            </p>
          </div>
          <button
            class="rounded bg-zinc-700 px-4 py-2 text-sm text-zinc-300 transition-colors hover:bg-zinc-600"
            @click="browseLibrary"
          >
            Browse
          </button>
        </div>
      </div>

      <!-- Available IWADs -->
      <div class="rounded-lg bg-zinc-800/50 p-4">
        <div class="flex items-center justify-between gap-4">
          <label class="text-sm font-medium text-zinc-300">Available IWADs</label>
          <div class="flex items-center gap-2">
            <button
              class="rounded bg-zinc-700 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-600"
              @click="openIwadsDirectory"
            >
              Open IWAD Folder
            </button>
            <button
              class="rounded bg-zinc-700 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-600 disabled:opacity-50 disabled:cursor-not-allowed"
              :disabled="refreshingIwads"
              @click="refreshIwads"
            >
              {{ refreshingIwads ? "Refreshing..." : "Refresh" }}
            </button>
          </div>
        </div>
        <p class="text-sm text-zinc-400 mt-2 flex flex-wrap gap-x-4 gap-y-1">
          <span v-for="iwad in requiredIwads" :key="iwad" class="whitespace-nowrap inline-flex items-center gap-1">
            <Check v-if="availableIwads.includes(iwad)" class="w-4 h-4 text-green-400" />
            <X v-else class="w-4 h-4 text-red-400" />
            {{ iwad }}.wad
          </span>
        </p>
        <p v-if="!hasAnyIwad" class="text-xs text-red-400 mt-2">
          No IWADs found. Place WAD files in {{ shortenPath(settings.libraryPath) }}/iwads/.
        </p>
      </div>

      <!-- Import from GOG -->
      <div class="rounded-lg bg-zinc-800/50 p-4">
        <div class="flex items-center justify-between">
          <div>
            <label class="text-sm font-medium text-zinc-300">Import IWADs from GOG</label>
            <p class="text-sm text-zinc-500 mt-1">Select installer, e.g. <code class="text-zinc-400">setup_doom_plus_doom_ii_...exe</code></p>
            <p v-if="gogImportResult" class="text-xs mt-1" :class="gogImportResult.success ? 'text-green-400' : 'text-red-400'">
              {{ gogImportResult.message }}
            </p>
          </div>
          <button
            class="rounded bg-zinc-700 px-4 py-2 text-sm text-zinc-300 transition-colors hover:bg-zinc-600 disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="gogImporting"
            @click="handleGOGButtonClick"
          >
            {{ gogImporting ? "Extracting..." : (hasInnoextract ? "Import" : "Check innoextract") }}
          </button>
        </div>
      </div>

    </div>
  </div>
</template>
