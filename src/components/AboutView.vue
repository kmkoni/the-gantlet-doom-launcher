<script setup lang="ts">
import { ref } from "vue";
import { ExternalLink } from "@lucide/vue";
import { open } from "@tauri-apps/plugin-shell";
import appIcon from "../../src-tauri/icons/128x128.png";
import { ORIGINAL_REPOSITORY, PROJECT_REPOSITORY } from "../lib/constants";
import { getErrorMessage } from "../lib/errors";
import DoomTitle from "./DoomTitle.vue";

defineProps<{ titleWords?: string[] }>();
import { APP_VERSION, GIT_HASH, GIT_DATE } from "../lib/version";

const linkError = ref("");

async function openLink(url: string) {
  linkError.value = "";
  try {
    await open(url);
  } catch (error) {
    linkError.value = getErrorMessage(error);
  }
}
</script>

<template>
  <section aria-labelledby="about-title" class="mx-auto flex min-h-full max-w-lg flex-col items-center justify-center gap-5 py-8 text-center">
    <img :src="appIcon" alt="" class="h-24 w-24" />

    <div>
      <h1 id="about-title" class="doom-wordmark text-2xl"><DoomTitle :words="titleWords" /></h1>
      <p class="mt-2 font-mono text-sm text-zinc-300">
        Version {{ APP_VERSION }}<template v-if="GIT_HASH !== 'dev'"> · {{ GIT_HASH }} · {{ GIT_DATE }}</template>
      </p>
    </div>

    <p class="text-sm leading-relaxed text-zinc-300">
      Browse community WADs and Cacowards releases, or launch individual DOOMED Index maps with UZDoom, DSDA-Doom, or GZDoom.
    </p>

    <div class="flex flex-wrap justify-center gap-2">
      <button
        type="button"
        class="doom-action inline-flex items-center gap-2 px-3 py-2 text-xs hover:text-amber-200"
        @click="openLink(PROJECT_REPOSITORY)"
      >
        Source code <ExternalLink :size="13" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="doom-action inline-flex items-center gap-2 px-3 py-2 text-xs hover:text-amber-200"
        @click="openLink(`${PROJECT_REPOSITORY}/issues`)"
      >
        Report an issue <ExternalLink :size="13" aria-hidden="true" />
      </button>
    </div>
    <p v-if="linkError" role="alert" class="text-sm text-red-200">{{ linkError }}</p>

    <div class="space-y-2 text-xs leading-relaxed text-zinc-400">
      <p>MIT License</p>
      <p>
        Original idea and code by Piotr Migdał and contributors.
        <button type="button" class="text-zinc-300 underline underline-offset-2 hover:text-amber-200" @click="openLink(ORIGINAL_REPOSITORY)">
          Original Rusted Doom Launcher
        </button>
      </p>
    </div>
    <p class="text-xs leading-relaxed text-zinc-400">
      The software is provided 'as is' and without warranties of any kind, either express or implied. The developer assumes no responsibility for damages arising from the use or failure to use the software.
    </p>
  </section>
</template>
