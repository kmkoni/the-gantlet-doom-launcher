import { invoke } from "@tauri-apps/api/core";
import { join } from "@tauri-apps/api/path";
import { download } from "@tauri-apps/plugin-upload";
import { stripExtension } from "../lib/platform";
import { discardImportTempDir, discardPickedZip, useCustomImport, type PickedZip } from "./useCustomImport";
import { DOWNLOAD_HEADERS, type DownloadProgress } from "./useDownload";
import { useLibrary } from "./useLibrary";

export interface IdgamesDownload {
  url: string;
  path: string;
}

export function useIdgamesDownload() {
  const { base } = useLibrary();
  const { inspectPick, importCustomWad } = useCustomImport();

  async function downloadIdgamesFile(file: IdgamesDownload, onProgress: (progress: DownloadProgress | null) => void) {
    const libraryPath = base();
    if (!libraryPath) throw new Error("Set a Data Folder in Settings before downloading.");

    const filename = file.path.split("/").pop() ?? "";
    const extension = filename.match(/\.(zip|wad|pk3)$/i)?.[1].toLowerCase();
    if (!extension) throw new Error("This archive does not have a supported file extension.");

    const tempDir = await invoke<string>("create_import_temp_dir");
    let pickedZip: PickedZip | null = null;
    try {
      const sourcePath = await join(tempDir, `archive.${extension}`);
      let lastUpdate = 0;
      await download(file.url, sourcePath, payload => {
        const now = Date.now();
        if (now - lastUpdate < 100 && payload.progressTotal !== payload.total) return;
        lastUpdate = now;
        onProgress({ progress: payload.progressTotal, total: payload.total });
      }, DOWNLOAD_HEADERS);
      onProgress(null);
      await invoke("validate_game_file", { path: sourcePath, filename });
      const inspected = await inspectPick(sourcePath);
      pickedZip = inspected.pickedZip;
      if (libraryPath !== base()) throw new Error("The Data Folder changed. Download again to add this file to the current collection.");

      const { inspection, year } = inspected;
      const folder = file.path.toLowerCase().split("/")[1];
      const iwad = folder === "heretic" || folder === "hexen" || folder === "doom" || folder === "doom2"
        ? folder : inspection.suggestedIwad;
      const wad = await importCustomWad({
        sourcePath,
        pickedZip,
        copyToLibrary: true,
        fields: {
          title: (inspected.title === "archive" ? stripExtension(filename) : inspected.title).slice(0, 200),
          author: inspected.author,
          year: year >= 1993 && year <= new Date().getFullYear() + 1 ? year : 1993,
          iwad,
          type: inspection.suggestedType,
          extraArgs: [],
        },
        titlepic: inspection.titlepic,
        archivePath: file.path,
      });
      pickedZip = null;
      return wad;
    } finally {
      await discardPickedZip(pickedZip);
      await discardImportTempDir(tempDir);
    }
  }

  return { downloadIdgamesFile };
}
