// Map official add-ons in the IWAD folders to their catalog entries.
export interface OwnedExpansion {
  /** Canonical lowercase filename inside iwads/. */
  file: string;
  /** Slug of the catalog entry this file makes playable. */
  slug: string;
}

export const OWNED_EXPANSIONS: OwnedExpansion[] = [
  { file: "nerve.wad", slug: "no-rest-for-the-living" },
  { file: "masterlevels.wad", slug: "master-levels" },
  { file: "sigil.wad", slug: "sigil" },
  { file: "sigil2.wad", slug: "sigil-2" },
  { file: "id1.wad", slug: "legacy-of-rust" },
  { file: "id24res.wad", slug: "id24res" },
  { file: "iddm1.wad", slug: "iddm1" },
];
