<script setup lang="ts">
import { computed, ref } from "vue";
import { open } from "@tauri-apps/plugin-shell";
import { Crosshair, ExternalLink } from "@lucide/vue";
import DownloadPlayButton from "./DownloadPlayButton.vue";
import FilterBar from "./FilterBar.vue";
import { useLevelNames } from "../composables/useLevelNames";
import { IWAD_LABELS } from "../lib/constants";
import { DOOMED_TIERS, doomedMapUrl, getDoomedRating } from "../lib/doomedIndex";
import { getErrorMessage } from "../lib/errors";
import type { Iwad, WadEntry } from "../lib/schema";

const props = defineProps<{ wads: WadEntry[]; availableIwads: Iwad[]; launchBusy: boolean }>();
const emit = defineEmits<{ play: [wad: WadEntry, map: string] }>();

const { getLevelDisplayName } = useLevelNames();
const query = ref("");
const sort = ref("hardest");
const activeFilters = ref<Record<string, string>>({});
const linkError = ref("");
const sortOptions = [
  { value: "hardest", label: "Hardest first" },
  { value: "easiest", label: "Easiest first" },
];

const maps = computed(() => props.wads
  .toSorted((a, b) => a.title.localeCompare(b.title))
  .flatMap(wad => (getDoomedRating(wad.slug)?.maps ?? []).map(map => ({
    ...map,
    wad,
    name: getLevelDisplayName(wad.slug, map.map),
  }))));

const filters = computed(() => {
  const tiers = new Set(maps.value.map(map => map.tier));
  return [{
    key: "tier",
    label: "Tier",
    options: DOOMED_TIERS.toReversed().filter(tier => tiers.has(tier)).map(tier => ({
      value: tier, label: tier,
    })),
  }];
});

const filteredMaps = computed(() => {
  const terms = query.value.toLowerCase().trim().split(/\s+/);
  return maps.value.filter(map => {
    const searchable = `${map.wad.title} ${map.name}`.toLowerCase();
    const tier = activeFilters.value.tier;
    return (!tier || map.tier === tier) && terms.every(term => searchable.includes(term));
  });
});

const groups = computed(() => {
  const tiers = sort.value === "hardest" ? DOOMED_TIERS.toReversed() : DOOMED_TIERS;
  return tiers.map(tier => ({
    tier,
    maps: filteredMaps.value.filter(map => map.tier === tier),
  })).filter(group => group.maps.length);
});

async function openSource(url: string) {
  linkError.value = "";
  try {
    await open(url);
  } catch (error) {
    linkError.value = getErrorMessage(error);
  }
}
</script>

<template>
  <div>
    <header class="doom-panel mb-5 flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
      <div>
        <h1 class="doom-wordmark flex items-center gap-2 text-xl">
          <Crosshair :size="22" class="text-amber-300" aria-hidden="true" />
          DOOMED Index
        </h1>
        <p class="mt-2 text-sm text-zinc-300">Launch a ranked map on Ultra-Violence with a pistol start.</p>
      </div>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 text-sm text-zinc-300 hover:text-amber-200"
        @click="openSource('https://doomedindex.com/doomed')"
      >
        Full DOOMED Index <ExternalLink :size="13" aria-hidden="true" />
      </button>
    </header>

    <p v-if="linkError" role="alert" class="mb-4 rounded bg-red-900/50 p-3 text-sm text-red-200">{{ linkError }}</p>
    <FilterBar
      :sort-options="sortOptions"
      default-sort="hardest"
      :filters="filters"
      :item-count="maps.length"
      :filtered-count="filteredMaps.length"
      search-placeholder="Search WAD or map..."
      @update:search="query = $event"
      @update:sort="sort = $event"
      @update:filters="activeFilters = $event"
    />

    <p v-if="!groups.length" class="py-12 text-center text-zinc-300">No ranked maps match your filters.</p>
    <div v-else class="space-y-7">
      <section v-for="group in groups" :key="group.tier" :aria-labelledby="`doomed-tier-${group.tier}`">
        <header class="doom-panel mb-2 flex items-center justify-between gap-3 px-4 py-2.5">
          <h2 :id="`doomed-tier-${group.tier}`" class="doom-wordmark text-base">{{ group.tier }}</h2>
          <span class="text-xs tabular-nums text-zinc-300">{{ group.maps.length }} {{ group.maps.length === 1 ? "map" : "maps" }}</span>
        </header>
        <ul class="doom-panel divide-y divide-zinc-700/80">
          <li
            v-for="map in group.maps"
            :key="map.page"
            class="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
          >
            <div class="min-w-0 flex-1 basis-40">
              <h3 class="text-sm font-semibold text-zinc-100">{{ map.wad.title }}</h3>
              <p class="mt-0.5 text-xs text-zinc-300">
                <span class="font-mono text-amber-200">{{ map.name }}</span>
                <span v-if="!availableIwads.includes(map.wad.iwad)" class="ml-2 text-zinc-400">
                  Requires {{ IWAD_LABELS[map.wad.iwad] }} IWAD
                </span>
              </p>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="rounded-sm border border-zinc-600 p-2 text-zinc-300 hover:bg-zinc-700 hover:text-amber-200"
                :aria-label="`View ${map.wad.title} ${map.map} on the DOOMED Index`"
                title="View on the DOOMED Index"
                @click="openSource(doomedMapUrl(map.page))"
              >
                <ExternalLink :size="15" aria-hidden="true" />
              </button>
              <DownloadPlayButton
                :wad="map.wad"
                :disabled="launchBusy"
                :context="`${map.wad.title} ${map.map}`"
                @play="emit('play', map.wad, map.map)"
              />
            </div>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
