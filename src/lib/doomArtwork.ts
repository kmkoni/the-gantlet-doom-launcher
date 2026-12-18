import { decodeDoomFlat, decodeDoomPicture, encodeDoomPng } from "./doomPicture";
import { readWadDirectory, readWadRange } from "./wadParser";

const artworkLumps = {
  stone: { name: "DEM1_5", flat: true },
  panel: { name: "CEIL3_5", flat: true },
  rail: { name: "FLOOR4_8", flat: true },
  lava: { name: "LAVA1", flat: true },
  uac: { name: "DOOR2_1", flat: false },
} as const;

export const DOOM_TITLE = "The Ultimate Rusted Doom Launcher";
export type DoomArtwork = Partial<Record<keyof typeof artworkLumps, string>> & { title?: string[] };

function pngUrl(png: Uint8Array): string {
  const base64 = btoa(Array.from(png, byte => String.fromCharCode(byte)).join(""));
  return `data:image/png;base64,${base64}`;
}

async function loadTitle(readLump: (name: string) => Promise<Uint8Array | null>, palette: Uint8Array) {
  const words = DOOM_TITLE.toUpperCase().split(" ");
  const characters = [...new Set(words.join(""))];
  const glyphs = await Promise.all(characters.map(async char => {
    const bytes = await readLump(`STCFN${String(char.charCodeAt(0)).padStart(3, "0")}`);
    return bytes && decodeDoomPicture(bytes, palette, true, 32);
  }));
  if (glyphs.some(glyph => !glyph)) return undefined;
  const font = new Map(characters.map((char, index) => [char, glyphs[index]!]));

  return Promise.all(words.map(async word => {
    const letters = [...word].map(char => font.get(char)!);
    const width = letters.reduce((sum, glyph) => sum + glyph.width + 1, -1);
    const height = Math.max(...letters.map(glyph => glyph.height));
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the Doom title");
    let x = 0;
    for (const letter of letters) {
      ctx.putImageData(new ImageData(letter.rgba, letter.width, letter.height), x, height - letter.height);
      x += letter.width + 1;
    }
    return pngUrl(new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer()));
  }));
}

/** Read a small set of UI graphics from the user's IWAD without copying it. */
export async function loadDoomArtwork(paths: string[]): Promise<DoomArtwork> {
  for (const path of paths) {
    try {
      const { magic, entries } = await readWadDirectory(path);
      if (magic !== "IWAD") continue;
      const paletteLump = entries.find(entry => entry.name === "PLAYPAL" && entry.size >= 768);
      if (!paletteLump) continue;
      const palette = await readWadRange(path, paletteLump.offset, 768);
      async function readLump(name: string) {
        const lump = entries.find(entry => entry.name === name && entry.size > 0);
        return lump && lump.size <= 65536 ? readWadRange(path, lump.offset, lump.size) : null;
      }

      const titlePromise = loadTitle(readLump, palette).catch(error => {
        console.warn("[Doom artwork] Could not load the Doom font:", error);
        return undefined;
      });

      const urls = await Promise.all(Object.entries(artworkLumps).map(async ([role, asset]) => {
        try {
          const bytes = await readLump(asset.name);
          if (!bytes) return null;
          const image = asset.flat ? decodeDoomFlat(bytes, palette) : decodeDoomPicture(bytes, palette, true, 512);
          if (!image) return null;
          return [role, pngUrl(await encodeDoomPng(image))] as const;
        } catch (error) {
          console.warn(`[Doom artwork] Could not load ${asset.name}:`, error);
          return null;
        }
      }));
      const artwork = Object.fromEntries(urls.filter(entry => entry !== null));
      const title = await titlePromise;
      if (title || Object.keys(artwork).length > 0) return { ...artwork, title };
    } catch (error) {
      console.warn("[Doom artwork] Could not read IWAD:", error);
    }
  }
  return {};
}
