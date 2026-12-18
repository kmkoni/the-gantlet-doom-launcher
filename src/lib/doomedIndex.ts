import { z } from "zod";
import snapshot from "../../content/doomed-index.json";

export const DOOMED_TIERS = [
  "Beginner", "Fairweather", "Recruit", "Marine", "Veteran", "Jaded", "Elite", "Legendary", "DOOMED",
] as const;
export const UNINDEXED = "Unindexed";

const mapSchema = z.object({
  tier: z.enum(DOOMED_TIERS),
  map: z.string().regex(/^(?:MAP\d+[A-Z]?|E\d+M\d+)$/),
  page: z.string().regex(/^[a-z0-9_-]+$/i),
});

type DoomedMapRating = z.infer<typeof mapSchema>;
interface DoomedRating {
  tier: DoomedMapRating["tier"];
  highestRatedMap: DoomedMapRating;
  maps: DoomedMapRating[];
}

const index = z.record(z.string(), z.array(mapSchema).nonempty()).parse(snapshot);
const ratings = new Map<string, DoomedRating>();
for (const [slug, maps] of Object.entries(index)) {
  const highestRatedMap = maps.reduce((highest, map) =>
    DOOMED_TIERS.indexOf(map.tier) > DOOMED_TIERS.indexOf(highest.tier) ? map : highest,
  );
  ratings.set(slug, { tier: highestRatedMap.tier, highestRatedMap, maps });
}

export function getDoomedRating(slug: string): DoomedRating | undefined {
  return ratings.get(slug);
}

export function doomedMapUrl(page: string): string {
  return `https://doomedindex.com/ind_pages/${page}`;
}

export function compareDoomedRatings(a: string, b: string, hardestFirst: boolean): number {
  const tierA = getDoomedRating(a)?.tier;
  const tierB = getDoomedRating(b)?.tier;
  if (!tierA || !tierB) return Number(!!tierB) - Number(!!tierA);

  const difference = DOOMED_TIERS.indexOf(tierA) - DOOMED_TIERS.indexOf(tierB);
  return hardestFirst ? -difference : difference;
}
