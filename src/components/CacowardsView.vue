<script setup lang="ts">
import { computed, ref } from "vue";
import { open } from "@tauri-apps/plugin-shell";
import { ExternalLink, Trophy } from "@lucide/vue";
import ExploreView from "./ExploreView.vue";
import ExploreCard from "./ExploreCard.vue";
import { CACOWARDS_INDEX, cacowardEditions, cacowardSections, editionUrl } from "../lib/cacowards";
import { getErrorMessage } from "../lib/errors";
import type { WadEntry } from "../lib/schema";

const props = defineProps<{ wads: WadEntry[] }>();
const emit = defineEmits<{ play: [wad: WadEntry]; edit: [wad: WadEntry]; delete: [wad: WadEntry] }>();
const awardedWads = computed(() => props.wads.filter(wad => wad.awards.length > 0));
const linkError = ref("");

async function openAwardPage(url: string) {
  linkError.value = "";
  try {
    await open(url);
  } catch (error) {
    console.error("Could not open Doomworld:", error);
    linkError.value = getErrorMessage(error);
  }
}
</script>

<template>
  <div>
    <header class="doom-panel mb-5 flex flex-wrap items-center justify-between gap-4 bg-zinc-900 p-4 sm:p-5">
      <h1 class="doom-wordmark flex items-center gap-2 text-xl">
        <Trophy :size="23" class="text-amber-300" aria-hidden="true" />
        Cacowards
      </h1>
      <button type="button" class="inline-flex items-center gap-1.5 text-sm text-zinc-300 hover:text-amber-200" @click="openAwardPage(CACOWARDS_INDEX)">
        Full awards archive <ExternalLink :size="13" aria-hidden="true" />
      </button>
    </header>

    <p v-if="linkError" role="alert" class="mb-4 rounded bg-red-900/50 p-3 text-sm text-red-200">{{ linkError }}</p>
    <ExploreView v-if="awardedWads.length" :wads="awardedWads" fixed-order v-slot="{ results }">
      <div class="space-y-8">
        <section
          v-for="edition in cacowardEditions(results)"
          :key="edition.year"
          :aria-labelledby="`cacowards-${edition.year}`"
        >
          <header class="doom-panel mb-3 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <h2 :id="`cacowards-${edition.year}`" class="doom-wordmark text-lg">{{ edition.year }}</h2>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 text-sm text-zinc-300 hover:text-amber-200"
              @click="openAwardPage(editionUrl(edition.year))"
            >
              {{ edition.year }} on Doomworld <ExternalLink :size="13" aria-hidden="true" />
            </button>
          </header>
          <ul class="space-y-2.5">
            <template v-for="category in cacowardSections(edition.wads, edition.year)" :key="category.title">
              <li v-for="wad in category.wads" :key="wad.slug">
                <ExploreCard
                  :wad="wad"
                  :award-category="category.title"
                  @play="emit('play', $event)"
                  @edit="emit('edit', $event)"
                  @delete="emit('delete', $event)"
                />
              </li>
            </template>
          </ul>
        </section>
      </div>
    </ExploreView>
    <p v-else class="py-16 text-center text-zinc-300">No downloadable Cacowards releases are indexed yet.</p>
  </div>
</template>
