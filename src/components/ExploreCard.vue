<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from "vue";
import { Pencil, Trash2 } from "@lucide/vue";
import type { WadEntry } from "../lib/schema";
import { useDownload } from "../composables/useDownload";
import { useWadSummaries } from "../composables/useWadSummaries";
import DownloadPlayButton from "./DownloadPlayButton.vue";
import DoomedRating from "./DoomedRating.vue";
import WadLinks from "./WadLinks.vue";
import { resolveArtworkUrl } from "../lib/constants";

// Slideshow interval in milliseconds
const SLIDESHOW_INTERVAL_MS = 2000;

const { getVibe } = useWadSummaries();

const props = defineProps<{
  wad: WadEntry;
  awardCategory?: string;
}>();

const emit = defineEmits<{ play: [wad: WadEntry]; edit: [wad: WadEntry]; delete: [wad: WadEntry] }>();
const { isDownloaded } = useDownload();
const awardRow = computed(() => !!props.awardCategory);
const showModActions = computed(() => props.wad.type === "gameplay-mod" && isDownloaded(props.wad.slug));

const vibe = computed(() => getVibe(props.wad.slug));

// All available images: thumbnail first, then screenshots (filtered of unrecovered doomwiki URLs)
const allImages = computed(() => {
  const images: string[] = [];
  if (props.wad.thumbnail) images.push(resolveArtworkUrl(props.wad.thumbnail));
  for (const s of props.wad.screenshots) {
    if (s.url && !s.url.includes("doomwiki.org")) {
      images.push(resolveArtworkUrl(s.url));
    }
  }
  return images;
});

// Track failed images to gracefully fall back
const failedImages = ref<Set<string>>(new Set());

watch(() => props.wad.slug, () => {
  failedImages.value.clear();
});

const availableImages = computed(() => {
  return allImages.value.filter(img => !failedImages.value.has(img));
});

// Slideshow state
const currentImageIndex = ref(0);
let slideshowInterval: ReturnType<typeof setInterval> | null = null;

const currentImage = computed(() => {
  if (availableImages.value.length === 0) return null;
  return availableImages.value[currentImageIndex.value % availableImages.value.length];
});

function handleImageError() {
  const failedUrl = currentImage.value;
  if (failedUrl) {
    failedImages.value.add(failedUrl);
  }
  if (availableImages.value.length <= 1) {
    stopSlideshow();
  } else {
    currentImageIndex.value = 0;
  }
}

function startSlideshow() {
  if (availableImages.value.length <= 1) return;
  if (slideshowInterval) clearInterval(slideshowInterval);
  slideshowInterval = setInterval(() => {
    if (availableImages.value.length <= 1) {
      stopSlideshow();
      return;
    }
    currentImageIndex.value = (currentImageIndex.value + 1) % availableImages.value.length;
  }, SLIDESHOW_INTERVAL_MS);
}

function stopSlideshow() {
  if (slideshowInterval) {
    clearInterval(slideshowInterval);
    slideshowInterval = null;
  }
  currentImageIndex.value = 0;
}

onUnmounted(() => {
  stopSlideshow();
});

// Author display (truncated if too long)
const authorDisplay = computed(() => {
  const names = props.wad.authors.map(a => a.name);
  if (names.length === 1) return names[0];
  if (names.length === 2) return names.join(" & ");
  return `${names[0]} +${names.length - 1}`;
});
</script>

<template>
  <div
    class="doom-panel flex h-full flex-col overflow-hidden bg-zinc-900"
    :class="{ 'sm:flex-row': awardRow }"
  >
    <!-- Image area with overlay -->
    <div
      class="relative aspect-video overflow-hidden"
      :class="awardRow ? 'sm:w-32 sm:shrink-0 sm:aspect-auto' : undefined"
      @mouseenter="startSlideshow"
      @mouseleave="stopSlideshow"
    >
      <!-- Screenshot/thumbnail with slideshow -->
      <img
        v-if="currentImage"
        :src="currentImage"
        :alt="wad.title"
        :loading="awardRow ? 'lazy' : undefined"
        class="absolute inset-0 w-full h-full object-cover transition-opacity duration-300"
        @error="handleImageError"
      />

      <!-- Fallback for no image -->
      <div
        v-else
        class="doom-card-placeholder absolute inset-0 flex items-center justify-center px-4 text-center"
      >
        <span v-if="!awardRow" class="text-2xl text-red-200 font-bold leading-tight line-clamp-3 opacity-80">{{ wad.title }}</span>
      </div>

      <!-- Gradient overlay for text readability -->
      <div v-if="!awardRow" class="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />

      <!-- Difficulty badge (top right) -->
      <DoomedRating v-if="!awardRow" :slug="wad.slug" :title="wad.title" class="absolute top-2 right-2 z-10" />

      <!-- Title overlay (bottom) -->
      <div v-if="!awardRow" class="absolute bottom-0 left-0 right-0 p-3">
        <h3 class="text-lg font-bold text-white drop-shadow-lg leading-tight">
          {{ wad.title }}
        </h3>
        <p class="text-xs text-zinc-300 mt-0.5">
          {{ authorDisplay }} · {{ wad.year }}
        </p>
      </div>
    </div>

    <!-- Content area -->
    <div class="flex min-w-0 flex-1 flex-col p-3" :class="awardRow ? 'lg:flex-row lg:items-center lg:gap-5' : undefined">
      <div :class="{ 'min-w-0 flex-1': awardRow }">
        <div v-if="awardRow" class="mb-1.5">
          <div class="flex items-start gap-2">
            <h3 class="min-w-0 text-base font-bold leading-tight text-white">{{ wad.title }}</h3>
            <DoomedRating :slug="wad.slug" :title="wad.title" />
          </div>
          <p class="mt-0.5 text-xs text-zinc-300">{{ authorDisplay }} · {{ wad.year }} · {{ awardCategory }}</p>
        </div>
        <p
          v-if="vibe"
          class="text-sm text-zinc-400 italic leading-relaxed"
          :class="awardRow ? 'line-clamp-2' : 'line-clamp-3'"
        >
          "{{ vibe }}"
        </p>
        <p
          v-else
          class="text-sm italic"
          :class="awardRow ? 'line-clamp-2 text-zinc-400' : 'line-clamp-3 text-zinc-500'"
        >
          {{ wad.description.slice(0, 120) }}{{ wad.description.length > 120 ? '...' : '' }}
        </p>
      </div>

      <!-- Bottom-anchored: reference links + play button (aligned across cards) -->
      <div class="mt-auto space-y-3 pt-3" :class="awardRow ? 'lg:mt-0 lg:w-44 lg:shrink-0 lg:pt-0' : undefined">
        <WadLinks :wad="wad" :class="awardRow ? '!flex-wrap' : undefined" />
        <div class="flex gap-2">
          <DownloadPlayButton class="flex-1" :wad="wad" @play="emit('play', wad)" />
          <button
            v-if="showModActions && wad._source === 'custom'"
            type="button"
            class="rounded bg-zinc-700 px-2 hover:bg-zinc-600"
            :aria-label="`Edit ${wad.title}`"
            @click="emit('edit', wad)"
          ><Pencil :size="16" aria-hidden="true" /></button>
          <button
            v-if="showModActions"
            type="button"
            class="rounded bg-zinc-700 px-2 hover:bg-red-900"
            :aria-label="`Remove ${wad.title}`"
            @click="emit('delete', wad)"
          ><Trash2 :size="16" aria-hidden="true" /></button>
        </div>
      </div>
    </div>
  </div>
</template>
