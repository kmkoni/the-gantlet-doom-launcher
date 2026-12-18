<script setup lang="ts">
import { computed } from "vue";
import type { WadEntry } from "../lib/schema";
import { useDownload } from "../composables/useDownload";
import { useSettings } from "../composables/useSettings";
import { formatBytes } from "../lib/format";

const { isDownloaded: checkDownloaded, isDownloading: checkDownloading, isInstalling: checkInstalling, getDownloadProgress } = useDownload();

const props = defineProps<{
  wad: WadEntry;
  disabled?: boolean;
  context?: string;
}>();

const emit = defineEmits<{ play: [wad: WadEntry] }>();

const { settings } = useSettings();
const isMod = computed(() => props.wad.type === "gameplay-mod");
const isActive = computed(() => settings.value.activeMods.includes(props.wad.slug));
const isDownloaded = computed(() => props.wad.type === "iwad" || checkDownloaded(props.wad.slug));
const isInstalling = computed(() => checkInstalling(props.wad.slug));
const isDownloading = computed(() => checkDownloading(props.wad.slug) || isInstalling.value);
const downloadProgress = computed(() => getDownloadProgress(props.wad.slug));

const progressPercent = computed(() => {
  if (isInstalling.value) return 100;
  const dp = downloadProgress.value;
  if (!dp || dp.total === 0) return 0;
  return Math.round((dp.progress / dp.total) * 100);
});

const progressText = computed(() => {
  if (isInstalling.value) return "Installing...";
  const dp = downloadProgress.value;
  if (!dp) return "Downloading...";
  if (dp.total === 0) return `${formatBytes(dp.progress)}`;
  return `${formatBytes(dp.progress)} / ${formatBytes(dp.total)} (${progressPercent.value}%)`;
});

const actionLabel = computed(() => {
  if (isDownloading.value) return progressText.value;
  if (isMod.value) {
    if (!isDownloaded.value) return "Download mod";
    return isActive.value ? "Disable mod" : "Enable mod";
  }
  return isDownloaded.value ? "▶ Play" : "Download & Play";
});
</script>

<template>
  <button
    class="doom-action relative w-full overflow-hidden px-3 py-2 text-sm text-white transition-colors"
    :class="isDownloading ? 'bg-zinc-700 cursor-wait' : isMod && !isActive ? 'bg-zinc-700 hover:bg-zinc-600' : 'bg-red-800 hover:bg-red-700'"
    :disabled="isDownloading || disabled"
    :aria-label="context ? `${actionLabel} ${context}` : undefined"
    @click="emit('play', wad)"
  >
    <!-- Progress bar background -->
    <div
      v-if="isDownloading && (downloadProgress || isInstalling)"
      class="absolute inset-0 bg-blue-600 transition-all duration-300"
      :style="{ width: `${progressPercent}%` }"
    />
    <span class="relative z-10">
      {{ actionLabel }}
    </span>
  </button>
</template>
