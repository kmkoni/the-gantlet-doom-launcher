<script setup lang="ts">
import { ref, watch } from "vue";
import { save } from "@tauri-apps/plugin-dialog";
import { readFile, writeFile } from "@tauri-apps/plugin-fs";
import { ScrollText, Skull, MapPin, KeyRound, Package, Clock, ChevronDown, ChevronRight, RotateCcw } from "@lucide/vue";
import { useGameplayLog, getDeathCount, getLevelsVisited } from "../composables/useGameplayLog";
import type { GameplayLog, GameEvent } from "../composables/useGameplayLog";
import type { WadEntry } from "../lib/schema";
import { formatMs, getDateKey, formatDateHeader } from "../lib/format";
import { ENGINE_NAMES } from "../lib/doomEngines";
import { SKILL_FULL_NAMES } from "../lib/statsSchema";
import { getErrorMessage } from "../lib/errors";

interface SessionEntry {
  log: GameplayLog;
  wad: WadEntry;
  deathCount: number;
  levelsVisited: string[];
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
}>();

const { loadAllGameplayLogs, logsRevision, recordedDemoPath } = useGameplayLog();

const dateGroups = ref<DateGroup[]>([]);
const loading = ref(true);
const expandedSessions = ref<Set<string>>(new Set());
const savingDemo = ref(false);
const demoSaveError = ref<{ sessionKey: string; message: string }>();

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

// Get session key for expansion tracking
function getSessionKey(log: GameplayLog): string {
  return `${log.wadSlug}-${log.startedAt}`;
}

function toggleSession(log: GameplayLog) {
  const key = getSessionKey(log);
  if (expandedSessions.value.has(key)) {
    expandedSessions.value.delete(key);
  } else {
    expandedSessions.value.add(key);
  }
}

function isExpanded(log: GameplayLog): boolean {
  return expandedSessions.value.has(getSessionKey(log));
}

// Get icon and color for event type
function getEventStyle(event: GameEvent): { icon: typeof Skull; color: string } {
  switch (event.type) {
    case "death":
      return { icon: Skull, color: "text-red-400" };
    case "level_enter":
      return { icon: MapPin, color: "text-emerald-400" };
    case "pickup":
      return { icon: Package, color: "text-sky-400" };
    case "secret":
      return { icon: KeyRound, color: "text-amber-400" };
    default:
      return { icon: ScrollText, color: "text-zinc-500" };
  }
}

// Get display text for event
function getEventText(event: GameEvent): string {
  switch (event.type) {
    case "death":
      return `Died: ${event.cause}`;
    case "level_enter":
      return `${event.mapId} - ${event.mapName}`;
    case "pickup":
      return `Picked up ${event.item}`;
    case "secret":
      return "Found a secret!";
    default:
      return event.text;
  }
}

// Filter events to only show interesting ones (not all messages)
function getInterestingEvents(events: GameEvent[]): GameEvent[] {
  return events.filter(e => e.type !== "message");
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
          deathCount: getDeathCount(log),
          levelsVisited: getLevelsVisited(log),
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
              <!-- Session Header (clickable) -->
              <button
                @click="toggleSession(session.log)"
                :aria-expanded="isExpanded(session.log)"
                class="flex min-w-0 flex-1 items-center gap-3 p-4 text-left transition-colors hover:bg-zinc-800/50"
              >
                <!-- Expand/Collapse Icon -->
                <component
                  :is="isExpanded(session.log) ? ChevronDown : ChevronRight"
                  :size="16"
                  class="text-zinc-500 flex-shrink-0"
                />

                <!-- WAD Title -->
                <div class="flex-1 min-w-0">
                  <span class="text-zinc-200 font-medium">{{ session.wad.title }}</span>
                  <p class="mt-0.5 text-xs text-zinc-400">
                    <template v-if="session.log.launch">{{ ENGINE_NAMES[session.log.launch.engine] }} · </template>
                    {{ SKILL_FULL_NAMES[session.log.skill] }}<template v-if="session.levelsVisited[0]"> · {{ session.levelsVisited[0] }}</template>
                  </p>
                </div>

                <!-- Stats Summary -->
                <div class="flex items-center gap-6 text-xs font-mono tabular-nums">
                  <!-- Deaths -->
                  <div class="flex items-center gap-1.5" title="Deaths">
                    <Skull :size="12" class="text-red-400/70" />
                    <span class="text-red-400">{{ session.deathCount }}</span>
                  </div>

                  <!-- Levels -->
                  <div class="flex items-center gap-1.5" title="Levels visited">
                    <MapPin :size="12" class="text-emerald-400/70" />
                    <span class="text-emerald-400">{{ session.levelsVisited.length }}</span>
                  </div>

                  <!-- Duration -->
                  <div class="flex items-center gap-1.5 text-zinc-400" title="Duration">
                    <Clock :size="12" class="text-zinc-500/70" />
                    <span>{{ formatMs(session.log.durationMs) }}</span>
                  </div>
                </div>
              </button>
              <button
                type="button"
                class="my-2 mr-2 grid w-10 shrink-0 place-items-center rounded border border-zinc-700 text-amber-200 transition-colors hover:bg-zinc-700 disabled:opacity-40"
                :title="session.log.launch ? 'Relaunch with recorded settings' : 'Relaunch using the recorded skill and starting map'"
                :aria-label="`Relaunch ${session.wad.title} session`"
                :disabled="launchBusy"
                @click="emit('relaunch', session.wad, session.log)"
              >
                <RotateCcw :size="17" aria-hidden="true" />
              </button>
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
                :disabled="launchBusy"
                @click="emit('playDemo', session.wad, session.log)"
              >Play</button>
              <button
                type="button"
                class="doom-action px-3 py-1.5 enabled:hover:text-amber-200 disabled:opacity-40"
                :aria-label="`Save demo for ${session.wad.title}`"
                :disabled="savingDemo"
                @click="saveDemo(session)"
              >Save</button>
              <p v-if="demoSaveError?.sessionKey === getSessionKey(session.log)" class="w-full text-red-200" role="alert">
                {{ demoSaveError.message }}
              </p>
            </div>

            <!-- Expanded Event Timeline (inline, no scroll) -->
            <template v-if="isExpanded(session.log)">
              <p v-if="session.log.launch?.mods.length" class="border-t border-zinc-800 px-4 py-2 text-xs text-zinc-400">
                Gameplay mods · {{ session.log.launch.mods.map(slug => wads.find(wad => wad.slug === slug)?.title ?? slug).join(", ") }}
              </p>
              <div
                v-for="(event, idx) in getInterestingEvents(session.log.events)"
                :key="idx"
                class="flex items-center gap-3 px-4 py-1.5 text-sm border-t border-zinc-800/50 first:border-t-zinc-800"
              >
                <!-- Time -->
                <span class="font-mono text-[10px] text-zinc-600 w-14 text-right">
                  {{ formatMs(event.time_ms) }}
                </span>

                <!-- Icon -->
                <component
                  :is="getEventStyle(event).icon"
                  :size="12"
                  :class="getEventStyle(event).color"
                />

                <!-- Text -->
                <span :class="event.type === 'death' ? 'text-red-300' : 'text-zinc-500'" class="text-xs">
                  {{ getEventText(event) }}
                </span>
              </div>

              <!-- Show message if no interesting events -->
              <div
                v-if="getInterestingEvents(session.log.events).length === 0"
                class="px-4 py-4 text-center text-zinc-600 text-xs border-t border-zinc-800"
              >
                No notable events recorded
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
