<script setup lang="ts">
import { onActivated, onDeactivated, onMounted, onUnmounted, ref, useTemplateRef, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-shell";
import { ArrowLeft, ExternalLink, Home } from "@lucide/vue";
import { useCustomWads } from "../composables/useCustomWads";
import { useDownload } from "../composables/useDownload";
import { useIdgamesDownload, type IdgamesDownload } from "../composables/useIdgamesDownload";
import { getErrorMessage } from "../lib/errors";
import { formatBytes } from "../lib/format";

const props = defineProps<{ ready: boolean }>();
const emit = defineEmits<{ viewCollection: [] }>();

const container = useTemplateRef("container");
const browserError = ref("");
const status = ref("");
const downloadError = ref("");
const added = ref(false);
const { customWads } = useCustomWads();
const { isDownloaded } = useDownload();
const { downloadIdgamesFile } = useIdgamesDownload();

let active = false;
let disposed = false;
let unlisten: UnlistenFn | undefined;
let observer: ResizeObserver | undefined;
let browserUpdate = Promise.resolve();
let downloads = Promise.resolve();
const queuedPaths = new Set<string>();

function updateBrowser() {
  browserUpdate = browserUpdate.then(async () => {
    if (!unlisten) return;
    const rect = active && props.ready ? container.value?.getBoundingClientRect() : undefined;
    const bounds = rect && rect.width > 0 && rect.height > 0
      ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      : null;
    try {
      await invoke("set_idgames_browser", { bounds });
    } catch (error) {
      browserError.value = getErrorMessage(error);
    }
  });
}

async function navigate(back: boolean) {
  try {
    browserError.value = "";
    await invoke("navigate_idgames_browser", { back });
  } catch (error) {
    browserError.value = getErrorMessage(error);
  }
}

async function openInBrowser() {
  try {
    await open("https://www.doomworld.com/idgames/");
  } catch (error) {
    browserError.value = getErrorMessage(error);
  }
}

function queueDownload(file: IdgamesDownload) {
  const path = file.path;
  if (queuedPaths.has(path)) return;
  queuedPaths.add(path);
  downloads = downloads.then(async () => {
    let filename = file.path.split("/").pop() || file.path;
    try {
      file = { ...file, path: decodeURIComponent(file.path) };
      filename = file.path.split("/").pop() || filename;
      added.value = false;
      downloadError.value = "";
      const existing = customWads.value.find(wad => wad.idgamesPath === file.path && isDownloaded(wad.slug));
      if (existing) {
        status.value = `${existing.title} is already in your collection.`;
        added.value = true;
        return;
      }

      status.value = `Downloading ${filename}…`;
      const wad = await downloadIdgamesFile(file, progress => {
        if (!progress) {
          status.value = `Adding ${filename} to your collection…`;
          return;
        }
        const total = progress.total ? ` / ${formatBytes(progress.total)}` : "";
        status.value = `Downloading ${filename} · ${formatBytes(progress.progress)}${total}`;
      });
      status.value = `Added ${wad.title} to your collection.`;
      added.value = true;
    } catch (error) {
      status.value = "";
      downloadError.value = `Could not add ${filename}. ${getErrorMessage(error)}`;
    }
  }).finally(() => { queuedPaths.delete(path); });
}

onMounted(async () => {
  observer = new ResizeObserver(updateBrowser);
  if (container.value) observer.observe(container.value);
  window.addEventListener("resize", updateBrowser);
  try {
    const stop = await listen<IdgamesDownload>("idgames-download", event => queueDownload(event.payload), {
      target: { kind: "Webview", label: "main" },
    });
    if (disposed) stop();
    else {
      unlisten = stop;
      updateBrowser();
    }
  } catch (error) {
    browserError.value = getErrorMessage(error);
  }
});
onActivated(() => {
  active = true;
  updateBrowser();
});
onDeactivated(() => {
  active = false;
  updateBrowser();
});
onUnmounted(() => {
  active = false;
  disposed = true;
  observer?.disconnect();
  window.removeEventListener("resize", updateBrowser);
  updateBrowser();
  unlisten?.();
});
watch(() => props.ready, updateBrowser);
</script>

<template>
  <section class="flex h-full flex-col gap-3" aria-label="idgames Archive">
    <div class="flex shrink-0 flex-wrap items-center gap-2">
      <button class="doom-action bg-zinc-700 p-2 hover:bg-zinc-600" aria-label="Back" @click="navigate(true)">
        <ArrowLeft :size="16" aria-hidden="true" />
      </button>
      <button class="doom-action bg-zinc-700 p-2 hover:bg-zinc-600" aria-label="Archive home" @click="navigate(false)">
        <Home :size="16" aria-hidden="true" />
      </button>
      <button class="ml-auto flex items-center gap-2 text-sm text-amber-200 hover:underline" @click="openInBrowser">
        Open in browser <ExternalLink :size="14" aria-hidden="true" />
      </button>
    </div>

    <p v-if="browserError" class="shrink-0 text-sm text-red-200" role="alert">{{ browserError }}</p>
    <div v-if="status || downloadError" class="doom-panel flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
      <p v-if="downloadError" role="alert" class="max-h-24 overflow-auto break-words text-red-200">{{ downloadError }}</p>
      <p v-else role="status">{{ status }}</p>
      <button v-if="added" class="text-amber-200 hover:underline" @click="emit('viewCollection')">View collection</button>
    </div>
    <div ref="container" class="min-h-0 flex-1" />
  </section>
</template>
