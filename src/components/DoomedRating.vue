<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef, watch } from "vue";
import { open } from "@tauri-apps/plugin-shell";
import { ExternalLink, Layers } from "@lucide/vue";
import { DOOMED_TIERS, doomedMapUrl, getDoomedRating, UNINDEXED } from "../lib/doomedIndex";
import { getErrorMessage } from "../lib/errors";

defineOptions({ inheritAttrs: false });
const props = defineProps<{ slug: string; title: string }>();
const rating = computed(() => getDoomedRating(props.slug));
const otherMaps = computed(() => rating.value?.maps.filter(map => map.page !== rating.value?.highestRatedMap.page) ?? []);
const showMaps = ref(false);
const mapError = ref("");
const dialog = useTemplateRef<HTMLDialogElement>("ratingsDialog");
const headingId = useId();
const previewId = useId();
const preview = useTemplateRef<HTMLDivElement>("preview");
const anchor = ref<HTMLElement>();
const hovering = ref(false);
const focusing = ref(false);
const previewPosition = ref<{ left: string; top: string }>();
const previewOpen = computed(() => otherMaps.value.length > 0 && (hovering.value || focusing.value) && !showMaps.value);
const ratingLabel = computed(() => {
  const value = rating.value;
  if (!value) return "No matching map in the DOOMED Index";
  const count = value.maps.length === 1 ? "Only one map is rated" : `${value.maps.length} maps are rated`;
  return `View DOOMED Index ratings for ${props.title}. ${value.highestRatedMap.map} is rated ${value.tier}. ${count}.`;
});
const tone = computed(() => {
  const value = rating.value;
  if (!value) return "border-zinc-600 text-zinc-300";
  const rank = DOOMED_TIERS.indexOf(value.tier);
  if (rank >= 6) return "border-red-500/70 text-red-200";
  if (rank >= 3) return "border-amber-500/70 text-amber-200";
  return "border-lime-600/70 text-lime-200";
});

function updatePreviewPosition() {
  const trigger = anchor.value?.getBoundingClientRect();
  const panel = preview.value;
  if (!trigger || !panel) return;
  panel.style.width = `${trigger.width}px`;
  const height = panel.getBoundingClientRect().height;
  const gap = 8;
  const above = trigger.top - height - gap;
  const below = trigger.bottom + gap;
  const top = below + height <= window.innerHeight - gap || above < gap ? below : above;
  previewPosition.value = {
    left: `${trigger.left}px`,
    top: `${Math.max(gap, Math.min(top, window.innerHeight - height - gap))}px`,
  };
}

function hidePreview() {
  hovering.value = false;
  focusing.value = false;
}

function dismissPreview(event: KeyboardEvent) {
  if (event.key === "Escape") hidePreview();
}

watch(previewOpen, (visible, _wasVisible, onCleanup) => {
  if (!visible) return;
  updatePreviewPosition();
  window.addEventListener("resize", updatePreviewPosition);
  window.addEventListener("scroll", updatePreviewPosition, true);
  window.addEventListener("keydown", dismissPreview);
  onCleanup(() => {
    window.removeEventListener("resize", updatePreviewPosition);
    window.removeEventListener("scroll", updatePreviewPosition, true);
    window.removeEventListener("keydown", dismissPreview);
    previewPosition.value = undefined;
  });
}, { flush: "post" });

function onHover(event: MouseEvent) {
  anchor.value = event.currentTarget as HTMLElement;
  hovering.value = true;
}

function onFocus(event: FocusEvent) {
  const target = event.currentTarget as HTMLElement;
  anchor.value = target;
  focusing.value = target.matches(":focus-visible");
}

async function openRating() {
  if (!rating.value || showMaps.value) return;
  hidePreview();
  mapError.value = "";
  showMaps.value = true;
  await nextTick();
  dialog.value?.showModal();
}

async function openMap(page: string) {
  mapError.value = "";
  try {
    await open(doomedMapUrl(page));
  } catch (error) {
    mapError.value = getErrorMessage(error);
  }
}
</script>

<template>
  <component
    :is="rating ? 'button' : 'span'"
    v-bind="$attrs"
    :type="rating ? 'button' : undefined"
    class="inline-flex shrink-0 items-center rounded-sm border bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
    :class="[tone, { 'hover:bg-zinc-800 focus-visible:outline focus-visible:outline-amber-200': rating }]"
    :title="otherMaps.length ? undefined : ratingLabel"
    :aria-label="rating ? ratingLabel : undefined"
    :aria-describedby="previewOpen ? previewId : undefined"
    :aria-haspopup="rating ? 'dialog' : undefined"
    @mouseenter="onHover"
    @mouseleave="hovering = false"
    @focus="onFocus"
    @blur="focusing = false"
    @click="openRating"
  >
    <span v-if="rating" class="inline-flex items-center gap-1 whitespace-nowrap">
      <span class="font-mono tracking-normal text-zinc-100">{{ rating.highestRatedMap.map }}</span>
      <span aria-hidden="true" class="text-zinc-400">·</span>
      {{ rating.tier }}
    </span>
    <template v-else>{{ UNINDEXED }}</template>
    <span v-if="otherMaps.length" class="ml-1.5 inline-flex items-center gap-1 border-l border-zinc-600 pl-1.5 text-zinc-300" aria-hidden="true">
      <Layers :size="11" />
      +{{ otherMaps.length }} {{ otherMaps.length === 1 ? "map" : "maps" }}
    </span>
  </component>

  <Teleport v-if="previewOpen" to="body">
    <div
      :id="previewId"
      ref="preview"
      role="tooltip"
      class="pointer-events-none fixed z-[100] rounded-sm border border-zinc-600 bg-zinc-950 p-2.5 text-xs text-zinc-100 shadow-xl"
      :style="previewPosition"
    >
      <p class="mb-1.5 font-semibold text-zinc-300">Other rated maps</p>
      <ul class="grid gap-y-0.5">
        <li v-for="map in otherMaps" :key="map.page" class="flex justify-between gap-2">
          <span class="font-mono">{{ map.map }}</span>
          <span class="text-amber-200">{{ map.tier }}</span>
        </li>
      </ul>
    </div>
  </Teleport>

  <Teleport v-if="showMaps && rating" to="body">
    <dialog
      ref="ratingsDialog"
      class="doom-panel doom-launch-dialog"
      :aria-labelledby="headingId"
      @close="showMaps = false"
    >
      <h2 :id="headingId" class="doom-wordmark text-base">{{ title }}</h2>
      <p class="mt-2 text-sm text-zinc-300">DOOMED Index map ratings</p>
      <ul class="mt-4 max-h-[50vh] divide-y divide-zinc-700 overflow-y-auto">
        <li v-for="map in rating.maps" :key="map.page">
          <button
            type="button"
            class="flex w-full items-center justify-between gap-4 px-2 py-2 text-left text-sm hover:bg-zinc-700 focus-visible:outline focus-visible:outline-amber-200"
            :aria-label="`Open ${map.map} on the DOOMED Index, ${map.tier}`"
            @click="openMap(map.page)"
          >
            <span class="font-mono">{{ map.map }}</span>
            <span class="inline-flex items-center gap-2 text-amber-200">
              {{ map.tier }} <ExternalLink :size="13" aria-hidden="true" />
            </span>
          </button>
        </li>
      </ul>
      <p v-if="mapError" role="alert" class="mt-3 text-sm text-red-200">{{ mapError }}</p>
      <button type="button" class="doom-action mt-4 bg-zinc-700 px-3 py-2 text-sm hover:bg-zinc-600" autofocus @click="dialog?.close()">
        Close
      </button>
    </dialog>
  </Teleport>
</template>
