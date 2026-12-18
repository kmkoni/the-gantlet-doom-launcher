<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { Compass } from "@lucide/vue";
import FilterBar from "./FilterBar.vue";
import ExploreCard from "./ExploreCard.vue";
import type { Iwad, WadEntry } from "../lib/schema";
import { useWadSummaries } from "../composables/useWadSummaries";
import { TYPE_LABELS, IWAD_LABELS } from "../lib/constants";
import { compareDoomedRatings, DOOMED_TIERS, getDoomedRating, UNINDEXED } from "../lib/doomedIndex";

const { wads, initialQuery, fixedOrder } = defineProps<{
  wads: WadEntry[];
  initialQuery?: string;
  fixedOrder?: boolean;
}>();

const emit = defineEmits<{
  play: [wad: WadEntry];
  delete: [wad: WadEntry];
  edit: [wad: WadEntry];
}>();

const { getVibe } = useWadSummaries();

// Filter/sort state
const searchQuery = ref(initialQuery ?? "");
const sortBy = ref("year-desc");
const activeFilters = ref<Record<string, string>>({});

// Update search when navigating from Play with a query
watch(() => initialQuery, (newQuery) => {
  if (newQuery) searchQuery.value = newQuery;
}, { immediate: true });

// Sort options - Year (newest) is default, Alpha is last
const sortOptions = [
  { value: "year-desc", label: "Newest" },
  { value: "year-asc", label: "Oldest" },
  { value: "diff-asc", label: "Easiest" },
  { value: "diff-desc", label: "Hardest" },
  { value: "alpha", label: "A-Z" },
];

// Filter definitions
const filterDefs = computed(() => {
  // Get unique IWADs from data
  const iwads = [...new Set(wads.map(w => w.iwad))].sort();
  const types = [...new Set(wads.map(w => w.type))].sort();
  const tiers = new Set(wads.map(w => getDoomedRating(w.slug)?.tier ?? UNINDEXED));

  return [
    {
      key: "iwad",
      label: "IWAD",
      options: iwads.map(i => ({ value: i, label: formatIwad(i) })),
    },
    {
      key: "type",
      label: "Type",
      options: types.map(t => ({ value: t, label: formatType(t) })),
    },
    {
      key: "difficulty",
      label: "Difficulty",
      options: ([...DOOMED_TIERS, UNINDEXED] as const)
        .filter(tier => tiers.has(tier))
        .map(tier => ({ value: tier, label: tier })),
    },
  ];
});

function formatIwad(iwad: Iwad): string {
  return IWAD_LABELS[iwad];
}

function formatType(type: string): string {
  return TYPE_LABELS[type as keyof typeof TYPE_LABELS] ?? type;
}

// Filtered and sorted WADs
const filteredWads = computed(() => {
  let result = wads;

  // Search filter
  if (searchQuery.value) {
    const q = searchQuery.value.toLowerCase();
    result = result.filter(w => {
      const searchableText = [
        w.title,
        w.slug,
        w.authors.map(a => a.name).join(" "),
        w.downloads.map(d => d.filename).join(" "),
        getVibe(w.slug) ?? "",
      ].join(" ").toLowerCase();
      return searchableText.includes(q);
    });
  }

  // IWAD filter
  if (activeFilters.value.iwad) {
    result = result.filter(w => w.iwad === activeFilters.value.iwad);
  }

  // Type filter
  if (activeFilters.value.type) {
    result = result.filter(w => w.type === activeFilters.value.type);
  }

  // Difficulty filter
  if (activeFilters.value.difficulty) {
    result = result.filter(w => (getDoomedRating(w.slug)?.tier ?? UNINDEXED) === activeFilters.value.difficulty);
  }

  // Sort
  return result.toSorted((a, b) => {
    switch (sortBy.value) {
      case "year-desc":
        return b.year - a.year;
      case "year-asc":
        return a.year - b.year;
      case "diff-asc":
      case "diff-desc":
        return compareDoomedRatings(a.slug, b.slug, sortBy.value === "diff-desc");
      case "alpha":
        return a.title.localeCompare(b.title);
      default:
        return 0;
    }
  });
});
</script>

<template>
  <div>
    <FilterBar
      :sort-options="fixedOrder ? [] : sortOptions"
      default-sort="year-desc"
      :filters="filterDefs"
      :item-count="wads.length"
      :filtered-count="filteredWads.length"
      :initial-search="initialQuery"
      @update:search="searchQuery = $event"
      @update:sort="sortBy = $event"
      @update:filters="activeFilters = $event"
    />

    <div v-if="filteredWads.length === 0" class="flex flex-col items-center justify-center py-20 text-center">
      <Compass :size="48" :stroke-width="1.5" class="text-zinc-600 mb-4" />
      <p class="text-zinc-500">No WADs match your filters</p>
      <p class="text-zinc-600 text-sm mt-2">Try adjusting your search or filters</p>
    </div>

    <slot v-else :results="filteredWads">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <ExploreCard
          v-for="wad in filteredWads"
          :key="wad.slug"
          :wad="wad"
          @play="emit('play', $event)"
          @delete="emit('delete', $event)"
          @edit="emit('edit', $event)"
        />
      </div>
    </slot>
  </div>
</template>
