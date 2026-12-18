<script setup lang="ts">
import { DOOM_TITLE } from "../lib/doomArtwork";

defineProps<{ words?: string[] }>();
</script>

<template>
  <template v-if="words">
    <span class="sr-only">{{ DOOM_TITLE }}</span>
    <span class="doom-title-glyphs" aria-hidden="true">
      <img v-for="(word, index) in words" :key="index" :src="word" alt="" />
    </span>
  </template>
  <template v-else>{{ DOOM_TITLE }}</template>
</template>
