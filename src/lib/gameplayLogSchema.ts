import { z } from "zod";
import { SKILL_FROM_NUMBER, SkillLevelSchema } from "./statsSchema";
import { ENGINES } from "./doomEngines";
import { WadEntrySchema } from "./schema";

// Event type discriminator
export const GameEventTypeSchema = z.enum([
  "level_enter",
  "death",
  "pickup",
  "secret",
  "message",
]);
export type GameEventType = z.infer<typeof GameEventTypeSchema>;

// Base fields shared by all events
const BaseGameEventSchema = z.object({
  type: GameEventTypeSchema,
  time_ms: z.number().int().nonnegative(), // ms since session start
  text: z.string(),                         // original console line
});

// Level enter event: "MAP16 - Leave Your Sol Behind"
export const LevelEnterEventSchema = BaseGameEventSchema.extend({
  type: z.literal("level_enter"),
  mapId: z.string(),   // "MAP16", "E1M1"
  mapName: z.string(), // "Leave Your Sol Behind"
});
export type LevelEnterEvent = z.infer<typeof LevelEnterEventSchema>;

// Death event: "Player was splayed by an alien."
export const DeathEventSchema = BaseGameEventSchema.extend({
  type: z.literal("death"),
  cause: z.string(), // "splayed by an alien", "let an alien get him"
});
export type DeathEvent = z.infer<typeof DeathEventSchema>;

// Pickup event: "Picked up a stimpack."
export const PickupEventSchema = BaseGameEventSchema.extend({
  type: z.literal("pickup"),
  item: z.string(), // "stimpack", "rocket"
});
export type PickupEvent = z.infer<typeof PickupEventSchema>;

// Secret event: "A secret is revealed!"
export const SecretEventSchema = BaseGameEventSchema.extend({
  type: z.literal("secret"),
});
export type SecretEvent = z.infer<typeof SecretEventSchema>;

// Message event: catch-all for unrecognized console lines
export const MessageEventSchema = BaseGameEventSchema.extend({
  type: z.literal("message"),
});
export type MessageEvent = z.infer<typeof MessageEventSchema>;

// Union of all event types
export const GameEventSchema = z.discriminatedUnion("type", [
  LevelEnterEventSchema,
  DeathEventSchema,
  PickupEventSchema,
  SecretEventSchema,
  MessageEventSchema,
]);
export type GameEvent = z.infer<typeof GameEventSchema>;

export const SessionLaunchSchema = z.object({
  engine: z.enum(ENGINES),
  iwad: WadEntrySchema.shape.iwad,
  sourcePort: WadEntrySchema.shape.sourcePort,
  wadType: WadEntrySchema.shape.type,
  extraArgs: z.array(z.string()),
  mods: z.array(z.string()),
  dependencies: z.array(z.string()),
  additionalWads: z.array(z.string().min(1).regex(/\.wad$/i)).optional(),
});
export type SessionLaunch = z.infer<typeof SessionLaunchSchema>;

export const SessionSaveFilenameSchema = z.string().regex(
  /^(?:dsda-doom-savegame(?:[0-9]|[1-9]\d|10\d|11[0-8])\.dsg|[^<>:"/\\|?*\x00-\x1f]+\.zds)$/i,
);
const SessionSaveSchema = z.object({
  filename: SessionSaveFilenameSchema,
  savedAt: z.number().int().nonnegative(),
  label: z.string().min(1),
  archived: z.boolean(),
});
export type SessionSave = z.infer<typeof SessionSaveSchema>;

// Older records predate launch settings and can still be read and replayed.
export const GameplayLogSchema = z.object({
  schemaVersion: z.literal([1, 2]),
  wadSlug: z.string(),
  skill: SkillLevelSchema.nullable(),
  skillName: z.string().min(1).optional(),
  startedAt: z.string(),   // ISO timestamp
  endedAt: z.string(),     // ISO timestamp
  durationMs: z.number().int().nonnegative(),
  events: z.array(GameEventSchema),
  rawLog: z.string(),
  launch: SessionLaunchSchema.optional(),
  demo: z.string().regex(/^demo(?:-\d+)?\.lmp$/).optional(),
  saves: z.array(SessionSaveSchema).optional(),
});
export type GameplayLog = z.infer<typeof GameplayLogSchema>;

export function dsdaReportedSkill(rawLog: string) {
  const saves = [...rawLog.matchAll(/^G_DoSaveGame: \[\d+\] [^\r\n]+, Skill (\d+), Level Time /gm)];
  const lastSave = saves.at(-1);
  return lastSave ? SKILL_FROM_NUMBER[Number(lastSave[1]) - 1] : undefined;
}

export function launchArgumentSkill(args: string[]) {
  const index = args.findLastIndex(arg => arg.toLowerCase() === "-skill");
  return index >= 0 ? SKILL_FROM_NUMBER[Number(args[index + 1]) - 1] : undefined;
}

export function zdoomReportedSkill(rawLog: string) {
  const reports = [...rawLog.matchAll(/^Gantlet skill: (\d+) (.+)$/gm)];
  const report = reports.at(-1);
  if (!report) return;
  return {
    skill: SKILL_FROM_NUMBER[Number(report[1])],
    skillName: report[2].trim().replace(/\.$/, "") || undefined,
  };
}

// Regex patterns for parsing GZDoom console output
export const PATTERNS = {
  // "MAP16 - Leave Your Sol Behind" or "E1M1 - Hangar"
  LEVEL_ENTER: /^(MAP\d+|E\dM\d+)\s*-\s*(.+)$/i,

  // "Player was splayed by an imp." / "Player let an alien get him."
  DEATH: /^Player (?:was |let |)(.+)\.$/i,

  // "Picked up a stimpack." / "Picked up the armor."
  PICKUP: /^Picked up (?:a |an |the )?(.+)\.$/i,

  // "A secret is revealed!"
  SECRET: /^A secret is revealed!$/i,
};

// Helper: count deaths in a log (computed on read)
export function getDeathCount(log: GameplayLog): number {
  return log.events.filter((e) => e.type === "death").length;
}

// Helper: get unique levels visited (computed on read)
export function getLevelsVisited(log: GameplayLog): string[] {
  return [
    ...new Set(
      log.events
        .filter((e): e is LevelEnterEvent => e.type === "level_enter")
        .map((e) => e.mapId)
    ),
  ];
}

