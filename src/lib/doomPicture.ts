interface DoomImage {
  rgba: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/** Decode a Doom column-format patch, including transparent space between posts. */
export function decodeDoomPicture(
  data: Uint8Array,
  palette: Uint8Array,
  transparent = true,
  maxDimension = 4096,
): DoomImage | null {
  if (data.length < 8 || palette.length < 768) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = view.getUint16(0, true);
  const height = view.getUint16(2, true);
  // Placement offsets are unnecessary when displaying the patch on its own.
  if (width === 0 || height === 0 || width > maxDimension || height > maxDimension) return null;
  if (8 + width * 4 > data.length) return null;

  const rgba = new Uint8ClampedArray(width * height * 4);
  if (!transparent) {
    for (let alpha = 3; alpha < rgba.length; alpha += 4) rgba[alpha] = 255;
  }

  for (let x = 0; x < width; x++) {
    const colOff = view.getUint32(8 + x * 4, true);
    if (colOff < 8 + width * 4 || colOff >= data.length) return null;
    let i = colOff;
    let prevTop = -1;
    while (data[i] !== 0xff) {
      if (i + 3 >= data.length) return null;
      const topdelta = data[i];
      i += 1;
      const length = data[i];
      i += 1;
      // skip unused padding byte
      i += 1;
      // tall-patch continuation: if topdelta <= prevTop, it's a delta from prevTop
      const actualTop = topdelta > prevTop ? topdelta : prevTop + topdelta;
      prevTop = actualTop;
      if (i + length >= data.length) return null;
      for (let n = 0; n < length; n++) {
        const y = actualTop + n;
        if (y >= 0 && y < height) {
          const idx = data[i + n];
          writePixel(rgba, (y * width + x) * 4, palette, idx);
        }
      }
      i += length;
      // skip trailing unused padding byte
      i += 1;
    }
  }
  return { rgba, width, height };
}

/** Decode a 64×64 Doom flat using the first PLAYPAL palette. */
export function decodeDoomFlat(data: Uint8Array, palette: Uint8Array): DoomImage | null {
  const side = 64;
  if (data.length !== side * side || palette.length < 768) return null;

  const rgba = new Uint8ClampedArray(data.length * 4);
  for (const [pixel, color] of data.entries()) {
    writePixel(rgba, pixel * 4, palette, color);
  }
  return { rgba, width: side, height: side };
}

function writePixel(rgba: Uint8ClampedArray, offset: number, palette: Uint8Array, index: number) {
  const color = index * 3;
  rgba[offset] = palette[color];
  rgba[offset + 1] = palette[color + 1];
  rgba[offset + 2] = palette[color + 2];
  rgba[offset + 3] = 255;
}

export async function encodeDoomPng({ rgba, width, height }: DoomImage): Promise<Uint8Array<ArrayBuffer>> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable");
  ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return new Uint8Array(await blob.arrayBuffer());
}
