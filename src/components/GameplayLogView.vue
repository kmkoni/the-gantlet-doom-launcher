<script setup lang="ts">
import { ref, watch } from "vue";
import { confirm, save } from "@tauri-apps/plugin-dialog";
import { readFile, writeFile } from "@tauri-apps/plugin-fs";
import { ScrollText, Clock, FolderOpen, RotateCcw } from "@lucide/vue";
import { useGameplayLog, getLevelsVisited } from "../composables/useGameplayLog";
import type { GameplayLog } from "../composables/useGameplayLog";
import type { SessionSave } from "../lib/gameplayLogSchema";
import type { WadEntry } from "../lib/schema";
import { formatMs, getDateKey, formatDateHeader } from "../lib/format";
import { ENGINE_NAMES } from "../lib/doomEngines";
import { SKILL_FULL_NAMES } from "../lib/statsSchema";
import { getErrorMessage } from "../lib/errors";

interface SessionEntry {
  log: GameplayLog;
  wad: WadEntry;
  details: string;
}

interface DateGroup {
  date: string;
  dateKey: string;
  sessions: SessionEntry[];
}

const props = defineProps<{
  wads: WadEntry[];
  launchBusy: boolean;
}>();
const emit = defineEmits<{
  relaunch: [wad: WadEntry, log: GameplayLog];
  playDemo: [wad: WadEntry, log: GameplayLog];
  loadSave: [wad: WadEntry, log: GameplayLog, save: SessionSave];
}>();

const { loadAllGameplayLogs, clearGameplayLogs, logsRevision, recordedDemoPath } = useGameplayLog();

const dateGroups = ref<DateGroup[]>([]);
const loading = ref(true);
const clearingLog = ref(false);
const clearError = ref("");
const savingDemo = ref(false);
const demoSaveError = ref<{ sessionKey: string; message: string }>();

async function clearLog() {
  if (clearingLog.value || props.launchBusy || savingDemo.value) return;
  clearingLog.value = true;
  clearError.value = "";
  try {
    const confirmed = await confirm(
      "Permanently delete all gameplay log entries? Saved games and recorded demos will stay on disk.",
      { title: "Clear gameplay log", kind: "warning", okLabel: "Clear Log" },
    );
    if (confirmed && !props.launchBusy) {
      loading.value = true;
      await clearGameplayLogs();
      demoSaveError.value = undefined;
    }
  } catch (error) {
    console.error("Could not clear the gameplay log:", error);
    clearError.value = getErrorMessage(error);
  } finally {
    clearingLog.value = false;
  }
}

async function saveDemo(session: SessionEntry) {
  if (savingDemo.value) return;
  savingDemo.value = true;
  demoSaveError.value = undefined;
  try {
    const source = await recordedDemoPath(session.wad.slug, session.log);
    const destination = await save({
      title: "Save demo",
      defaultPath: `${session.wad.slug}-${new Date(session.log.startedAt).toISOString().replace(/:/g, "-")}.lmp`,
      filters: [{ name: "Doom demo", extensions: ["lmp"] }],
    });
    if (destination && destination !== source) {
      await writeFile(destination, await readFile(source));
    }
  } catch (error) {
    demoSaveError.value = { sessionKey: getSessionKey(session.log), message: getErrorMessage(error) };
  } finally {
    savingDemo.value = false;
  }
}

function getSessionKey(log: GameplayLog): string {
  return `${log.wadSlug}-${log.startedAt}`;
}

watch(logsRevision, async (_revision, _previous, onCleanup) => {
  let stale = false;
  onCleanup(() => { stale = true; });

  // Collect all sessions with metadata
  const entries: { dateKey: string; date: string; session: SessionEntry }[] = [];

  for (const wad of props.wads) {
    const logs = await loadAllGameplayLogs(wad.slug);
    for (const log of logs) {
      const dateKey = getDateKey(log.startedAt);
      entries.push({
        dateKey,
        date: log.startedAt,
        session: {
          log,
          wad,
          details: [
            log.launch && ENGINE_NAMES[log.launch.engine],
            log.skillName ?? (log.skill && SKILL_FULL_NAMES[log.skill]),
            getLevelsVisited(log)[0],
          ].filter(Boolean).join(" · "),
        },
      });
    }
  }

  // Sort by date, newest first
  entries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // Group by date
  const groupedByDate: Record<string, SessionEntry[]> = {};
  const dateOrder: string[] = [];

  for (const entry of entries) {
    if (!groupedByDate[entry.dateKey]) {
      groupedByDate[entry.dateKey] = [];
      dateOrder.push(entry.dateKey);
    }
    groupedByDate[entry.dateKey].push(entry.session);
  }

  // Convert to final structure
  const result: DateGroup[] = dateOrder.map(dateKey => ({
    date: formatDateHeader(dateKey),
    dateKey,
    sessions: groupedByDate[dateKey],
  }));

  if (!stale) {
    dateGroups.value = result;
    loading.value = false;
  }
}, { immediate: true });
</script>

<template>
  <div>
    <div v-if="dateGroups.length || clearingLog" class="mb-4 flex justify-end">
      <button
        type="button"
        class="doom-action bg-zinc-700 px-3 py-2 text-xs enabled:hover:bg-zinc-600 disabled:opacity-40"
        :disabled="loading || clearingLog || launchBusy || savingDemo"
        @click="clearLog"
      >{{ clearingLog ? "Clearing…" : "Clear Log" }}</button>
    </div>
    <p v-if="clearError" class="mb-4 text-sm text-red-200" role="alert">{{ clearError }}</p>

    <div v-if="loading" class="flex items-center justify-center py-20">
      <p class="text-zinc-400">Loading...</p>
    </div>

    <div v-else-if="dateGroups.length === 0" class="flex flex-col items-center justify-center py-20 text-center">
      <ScrollText :size="48" :stroke-width="1.5" class="text-zinc-600 mb-4" />
      <p class="text-zinc-500">No gameplay logs recorded yet</p>
      <p class="text-zinc-600 text-sm mt-2">Play a WAD to capture console output</p>
    </div>

    <div v-else class="space-y-8">
      <!-- Date Group -->
      <div v-for="dateGroup in dateGroups" :key="dateGroup.dateKey">
        <!-- Date Header -->
        <div class="flex items-center gap-2 mb-3">
          <div class="h-1.5 w-1.5 rounded-full bg-violet-600"></div>
          <h2 class="text-xs font-medium text-zinc-400 uppercase tracking-wider">{{ dateGroup.date }}</h2>
        </div>

        <!-- Sessions -->
        <div class="space-y-3 pl-3 border-l border-zinc-800">
          <div
            v-for="session in dateGroup.sessions"
            :key="getSessionKey(session.log)"
            class="bg-zinc-900/50 rounded-lg overflow-hidden"
          >
            <div class="flex items-stretch">
              <div class="flex min-w-0 flex-1 items-center gap-3 p-4">
                <div class="flex-1 min-w-0">
                  <span class="text-zinc-200 font-medium">{{ session.wad.title }}</span>
                  <p v-if="session.details" class="mt-0.5 text-xs text-zinc-400">{{ session.details }}</p>
                </div>

                <div class="flex items-center gap-1.5 font-mono text-xs tabular-nums text-zinc-400" title="Duration">
                  <Clock :size="12" class="text-zinc-500/70" />
                  <span>{{ formatMs(session.log.durationMs) }}</span>
                </div>
              </div>
              <button
                type="button"
                class="my-2 mr-2 grid w-10 shrink-0 place-items-center rounded border border-zinc-700 text-amber-200 transition-colors hover:bg-zinc-700 disabled:opacity-40"
                :title="session.log.launch ? 'Relaunch with recorded settings' : 'Relaunch using the recorded skill and starting map'"
                :aria-label="`Relaunch ${session.wad.title} session`"
                :disabled="launchBusy || clearingLog"
                @click="emit('relaunch', session.wad, session.log)"
              >
                <RotateCcw :size="17" aria-hidden="true" />
              </button>
            </div>
            <p v-if="session.log.launch?.mods.length" class="border-t border-zinc-800 px-4 py-2 text-xs text-zinc-400">
              Gameplay mods · {{ session.log.launch.mods.map(slug => wads.find(wad => wad.slug === slug)?.title ?? slug).join(", ") }}
            </p>
            <div v-if="session.log.launch && session.log.saves?.length" class="border-t border-zinc-800 px-4 py-2 text-xs">
              <p class="mb-1 text-zinc-400">Saved games</p>
              <ul class="space-y-1">
                <li v-for="save in session.log.saves" :key="`${save.savedAt}-${save.filename}`">
                  <button
                    type="button"
                    class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-zinc-300 enabled:hover:bg-zinc-800 enabled:hover:text-amber-200 disabled:opacity-40"
                    :aria-label="`Load ${save.label} in ${ENGINE_NAMES[session.log.launch.engine]}`"
                    :disabled="launchBusy || clearingLog"
                    @click="emit('loadSave', session.wad, session.log, save)"
                  >
                    <FolderOpen :size="15" class="shrink-0" aria-hidden="true" />
                    <span class="min-w-0 flex-1 truncate" :title="save.label">{{ save.label }}</span>
                    <span class="shrink-0 font-mono text-zinc-500">{{ formatMs(Math.max(0, save.savedAt - Date.parse(session.log.startedAt))) }}</span>
                    <span class="shrink-0 text-amber-200">Load</span>
                  </button>
                </li>
              </ul>
            </div>
            <div
              v-if="session.log.demo"
              class="flex flex-wrap items-center gap-2 border-t border-zinc-800 px-4 py-2 text-xs"
            >
              <span class="mr-auto text-zinc-300">Recorded demo</span>
              <button
                v-if="session.log.launch"
                type="button"
                class="doom-action px-3 py-1.5 enabled:hover:text-amber-200 disabled:opacity-40"
                :aria-label="`Play demo for ${session.wad.title}`"
                :disabled="launchBusy || clearingLog"
                @click="emit('playDemo', session.wad, session.log)"
              >Play</button>
              <button
                type="button"
                class="doom-action px-3 py-1.5 enabled:hover:text-amber-200 disabled:opacity-40"
                :aria-label="`Save demo for ${session.wad.title}`"
                :disabled="savingDemo || clearingLog"
                @click="saveDemo(session)"
              >Save</button>
              <p v-if="demoSaveError?.sessionKey === getSessionKey(session.log)" class="w-full text-red-200" role="alert">
                {{ demoSaveError.message }}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
