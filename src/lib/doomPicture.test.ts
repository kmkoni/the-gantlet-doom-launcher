import { describe, expect, it } from "vitest";
import { decodeDoomFlat, decodeDoomPicture } from "./doomPicture";

const palette = new Uint8Array(768);
palette.set([90, 130, 37], 7 * 3);

// A one-column, three-pixel patch with pixels only in its middle row.
const patch = Uint8Array.of(1, 0, 3, 0, 0, 0, 0, 0, 12, 0, 0, 0, 1, 1, 0, 7, 0, 255);

describe("Doom indexed artwork", () => {
  it("preserves transparency in sprites and black fill in legacy title screens", () => {
    expect(decodeDoomPicture(patch, palette)?.rgba).toEqual(
      new Uint8ClampedArray([0, 0, 0, 0, 90, 130, 37, 255, 0, 0, 0, 0]),
    );
    expect(decodeDoomPicture(patch, palette, false)?.rgba).toEqual(
      new Uint8ClampedArray([0, 0, 0, 255, 90, 130, 37, 255, 0, 0, 0, 255]),
    );
    expect(decodeDoomPicture(patch.slice(0, -1), palette)).toBeNull();
  });

  it("decodes a full flat using its IWAD palette", () => {
    const flat = new Uint8Array(64 * 64);
    flat[flat.length - 1] = 7;
    const image = decodeDoomFlat(flat, palette);
    expect(image).toMatchObject({ width: 64, height: 64 });
    expect(image?.rgba.slice(-4)).toEqual(new Uint8ClampedArray([90, 130, 37, 255]));
    expect(decodeDoomFlat(flat.slice(1), palette)).toBeNull();
  });
});
