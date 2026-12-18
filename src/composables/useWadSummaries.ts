export interface WadSummary {
  slug: string;
  title: string;
  authors: string[];
  vibe: string | null;
  praise: string | null;
}

// Load summaries at build time
import summariesData from "../../scripts/data/all_wad_summaries.json";

const summariesMap = new Map<string, WadSummary>();

// Build map once
for (const summary of summariesData as WadSummary[]) {
  summariesMap.set(summary.slug, summary);
}

export function useWadSummaries() {
  function getVibe(slug: string): string | null {
    return summariesMap.get(slug)?.vibe ?? null;
  }

  return { getVibe };
}
