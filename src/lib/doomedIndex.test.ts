import { describe, expect, it } from "vitest";
import { compareDoomedRatings, doomedMapUrl, getDoomedRating } from "./doomedIndex";

describe("DOOMED Index ratings", () => {
  it("uses the highest indexed map tier for the matching release", () => {
    const blues = getDoomedRating("blues-brothers-2025");
    expect(blues?.tier).toBe("Elite");
    expect(blues?.maps.map(rating => rating.map)).toEqual(["MAP05", "MAP08", "MAP10", "MAP18", "MAP21", "MAP22", "MAP23"]);
    const hardest = blues?.highestRatedMap;
    expect(hardest).toMatchObject({ map: "MAP23", tier: "Elite" });
    expect(doomedMapUrl(hardest!.page)).toBe("https://doomedindex.com/ind_pages/bb2523");
    expect(getDoomedRating("sunder")).toMatchObject({ tier: "Marine" });
    expect(getDoomedRating("iwad-plutonia")).toMatchObject({
      tier: "Beginner", highestRatedMap: { map: "MAP32" }, maps: [{ map: "MAP32" }],
    });
  });

  it("leaves unmatched WADs unrated and sorts them after ranked releases either way", () => {
    const slugs = ["my-house", "blues-brothers-2025", "ancient-aliens"];
    expect(getDoomedRating("my-house")).toBeUndefined();
    expect(slugs.toSorted((a, b) => compareDoomedRatings(a, b, false)))
      .toEqual(["ancient-aliens", "blues-brothers-2025", "my-house"]);
    expect(slugs.toSorted((a, b) => compareDoomedRatings(a, b, true)))
      .toEqual(["blues-brothers-2025", "ancient-aliens", "my-house"]);
  });
});
