import { ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { WadEntrySchema, type WadEntry } from "../lib/schema";
import { useLibrary } from "./useLibrary";

interface CustomWadsFile {
  version: 1;
  entries: WadEntry[];
}

// Singleton state - shared across all callers (mirrors useDownload's pattern).
const customWads = ref<WadEntry[]>([]);
const loaded = ref(false);
let pendingSave = Promise.resolve();

export function useCustomWads() {
  const { base } = useLibrary();

  async function loadState() {
    const raw = await invoke<unknown>("read_custom_wads", { libraryPath: base() });
    const file = raw as CustomWadsFile;
    const parsed: WadEntry[] = [];
    for (const entry of file.entries ?? []) {
      const result = WadEntrySchema.safeParse(entry);
      if (result.success) {
        parsed.push(result.data);
      } else {
        console.error("[useCustomWads] Invalid custom-wads.json entry:", result.error.issues, entry);
      }
    }
    customWads.value = parsed;
    loaded.value = true;
  }

  async function saveEntries(update: (entries: WadEntry[]) => WadEntry[]) {
    const libraryPath = base();
    const write = pendingSave.catch(() => {}).then(async () => {
      const entries = update(customWads.value);
      const file: CustomWadsFile = { version: 1, entries };
      await invoke("write_custom_wads", { libraryPath, state: file });
      customWads.value = entries;
    });
    pendingSave = write;
    await write;
  }

  async function addCustomWad(entry: WadEntry) {
    await saveEntries(entries => [...entries, entry]);
  }

  async function updateCustomWad(entry: WadEntry) {
    await saveEntries(entries => entries.map(w => w.slug === entry.slug ? entry : w));
  }

  async function removeCustomWad(slug: string) {
    await saveEntries(entries => entries.filter(w => w.slug !== slug));
  }

  function hasSlug(slug: string): boolean {
    return customWads.value.some(w => w.slug === slug);
  }

  return { customWads, loaded, loadState, addCustomWad, updateCustomWad, removeCustomWad, hasSlug };
}
