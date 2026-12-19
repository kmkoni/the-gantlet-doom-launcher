import { beforeEach, expect, it, vi } from "vitest";
import { copyFile, exists, lstat, readDir, readFile, readTextFile, remove, stat, writeTextFile } from "@tauri-apps/plugin-fs";
import { strToU8, zipSync } from "fflate";
import { useGameplayLog } from "./useGameplayLog";
import type { GameplayLog, SessionLaunch } from "../lib/gameplayLogSchema";
import { trackSessionSaves } from "../lib/sessionSaves";

vi.mock("@tauri-apps/plugin-fs", () => ({
  exists: vi.fn(),
  copyFile: vi.fn(),
  lstat: vi.fn(),
  mkdir: vi.fn(),
  readDir: vi.fn(),
  readFile: vi.fn(),
  readTextFile: vi.fn(),
  remove: vi.fn(),
  stat: vi.fn(),
  writeTextFile: vi.fn(),
}));
vi.mock("@tauri-apps/api/path", () => ({
  join: async (...parts: string[]) => parts.join("/"),
}));
vi.mock("./useLibrary", () => ({
  useLibrary: () => ({
    sessionsRoot: () => "/library/sessions",
    sessionsDir: (slug: string) => `/library/sessions/${slug}`,
    savesDir: (slug: string) => `/library/saves/${slug}`,
  }),
}));

beforeEach(() => {
  vi.resetAllMocks();
});

it("clears session JSONs across WADs while preserving demo files and skipping symlinks", async () => {
  vi.mocked(readDir)
    .mockResolvedValueOnce([
      { name: "doom", isDirectory: true, isFile: false, isSymlink: false },
      { name: "custom-wad", isDirectory: true, isFile: false, isSymlink: false },
      { name: "linked", isDirectory: false, isFile: false, isSymlink: true },
    ])
    .mockResolvedValueOnce([
      { name: "session.json", isDirectory: false, isFile: true, isSymlink: false },
      { name: "recording", isDirectory: true, isFile: false, isSymlink: false },
      { name: "demo.lmp", isDirectory: false, isFile: true, isSymlink: false },
      { name: "linked.json", isDirectory: false, isFile: false, isSymlink: true },
    ])
    .mockResolvedValueOnce([
      { name: "older.json", isDirectory: false, isFile: true, isSymlink: false },
    ]);
  vi.mocked(remove).mockResolvedValue(undefined);

  const { clearGameplayLogs, logsRevision } = useGameplayLog();
  const revision = logsRevision.value;
  await clearGameplayLogs();

  expect(vi.mocked(remove).mock.calls).toEqual([
    ["/library/sessions/doom/session.json"],
    ["/library/sessions/custom-wad/older.json"],
  ]);
  expect(readDir).toHaveBeenCalledTimes(3);
  expect(logsRevision.value).toBe(revision + 1);
});

it("refreshes the log list if a deletion fails after clearing some entries", async () => {
  vi.mocked(readDir)
    .mockResolvedValueOnce([{ name: "doom", isDirectory: true, isFile: false, isSymlink: false }])
    .mockResolvedValueOnce([
      { name: "first.json", isDirectory: false, isFile: true, isSymlink: false },
      { name: "second.json", isDirectory: false, isFile: true, isSymlink: false },
    ]);
  vi.mocked(remove).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Permission denied"));

  const { clearGameplayLogs, logsRevision } = useGameplayLog();
  const revision = logsRevision.value;
  await expect(clearGameplayLogs()).rejects.toThrow("Permission denied");
  expect(logsRevision.value).toBe(revision + 1);
});

const launch: SessionLaunch = {
  engine: "dsda-doom",
  iwad: "doom2",
  sourcePort: "boom",
  wadType: "megawad",
  extraArgs: [],
  mods: [],
  dependencies: [],
};
const startedAt = new Date("2026-12-19T19:35:23.840Z");
const endedAt = new Date("2026-12-19T19:36:00.000Z");
const uvSave = "G_DoSaveGame: [9] MAP01 (/library/sunlust.wad), Skill 4, Level Time 00:00:00, Total Time 00:00:00";

it.each([
  { rawLog: uvSave, extraArgs: [], skill: "UV" },
  { rawLog: "", extraArgs: ["-skill", "3"], skill: "HMP" },
  { rawLog: "", extraArgs: [], skill: null },
])("reads a legacy HMP entry as $skill using its recorded evidence", async ({ rawLog, extraArgs, skill }) => {
  const log: GameplayLog = {
    schemaVersion: 1,
    wadSlug: "sunlust",
    skill: "HMP",
    startedAt: startedAt.toISOString(),
    endedAt: endedAt.toISOString(),
    durationMs: endedAt.getTime() - startedAt.getTime(),
    events: [],
    rawLog,
    launch: { ...launch, extraArgs },
  };
  vi.mocked(exists).mockResolvedValue(true);
  vi.mocked(readDir).mockResolvedValue([
    { name: "session.json", isDirectory: false, isFile: true, isSymlink: false },
  ]);
  vi.mocked(readTextFile).mockResolvedValue(JSON.stringify(log));

  const logs = await useGameplayLog().loadAllGameplayLogs("sunlust");
  expect(logs.map(log => log.skill)).toEqual([skill]);
});

it("saves the difficulty reported by DSDA-Doom even when it differs from the launch argument", async () => {
  await useGameplayLog().saveGameplayLog(
    "sunlust", "/library/sessions/sunlust", "HMP", [[100, uvSave]], startedAt, endedAt,
    { ...launch, extraArgs: ["-skill", "3"] },
  );

  expect(JSON.parse(vi.mocked(writeTextFile).mock.calls[0][1]).skill).toBe("UV");
});

it("uses a ZDoom save from the session and ignores older saves", async () => {
  vi.mocked(readDir).mockResolvedValue(["old.zds", "recent.zds"].map(name => ({
    name, isDirectory: false, isFile: true, isSymlink: false,
  })));
  vi.mocked(stat).mockImplementation(async path => ({
    mtime: new Date(String(path).endsWith("old.zds") ? startedAt.getTime() - 1 : startedAt.getTime() + 100),
  }) as Awaited<ReturnType<typeof stat>>);
  const save = zipSync({
    "globals.json": strToU8(JSON.stringify({ servercvars: { skill: 3 } })),
  });
  vi.mocked(readFile).mockResolvedValue(new Uint8Array(save));

  await useGameplayLog().saveGameplayLog(
    "sunlust", "/library/sessions/sunlust", undefined, [], startedAt, endedAt, { ...launch, engine: "uzdoom" },
  );

  expect(readFile).toHaveBeenCalledExactlyOnceWith("/library/saves/sunlust/recent.zds");
  expect(JSON.parse(vi.mocked(writeTextFile).mock.calls[0][1]).skill).toBe("UV");
});

it.each(["uzdoom", "gzdoom"] as const)("records the %s menu difficulty without a save file", async engine => {
  await useGameplayLog().saveGameplayLog(
    "sunlust", "/library/sessions/sunlust", undefined,
    [[100, "Gantlet skill: 3 Ultra-Violence."]], startedAt, endedAt, { ...launch, engine },
  );

  expect(readDir).not.toHaveBeenCalled();
  expect(JSON.parse(vi.mocked(writeTextFile).mock.calls[0][1])).toMatchObject({
    skill: "UV",
    skillName: "Ultra-Violence",
  });
});

it("preserves a custom ZDoom difficulty name outside the five Doom skills", async () => {
  await useGameplayLog().saveGameplayLog(
    "sunlust", "/library/sessions/sunlust", "UV",
    [[100, "Gantlet skill: 5 Custom difficulty"]], startedAt, endedAt, { ...launch, engine: "uzdoom" },
  );

  expect(JSON.parse(vi.mocked(writeTextFile).mock.calls[0][1])).toMatchObject({
    skill: null,
    skillName: "Custom difficulty",
  });
});

it("archives successive versions of a DSDA-Doom slot and stages an older version without touching the slot", async () => {
  const filename = "dsda-doom-savegame8.dsg";
  const source = "/library/saves/sunlust";
  const directory = "/library/sessions/sunlust/2026-12-19T19-35-23.840Z";
  const firstSave = startedAt.getTime() + 100;
  const secondSave = startedAt.getTime() + 1100;
  let modifiedAt = firstSave;
  vi.mocked(lstat).mockImplementation(async path => ({
    isFile: true, isSymlink: false, size: 400,
    mtime: new Date(String(path).endsWith("old.zds") ? firstSave - 200 : modifiedAt),
  }) as Awaited<ReturnType<typeof lstat>>);
  vi.mocked(readDir).mockResolvedValue([filename, "old.zds"].map(name => ({
    name, isDirectory: false, isFile: true, isSymlink: false,
  })));
  const encoder = new TextEncoder();
  vi.mocked(readFile)
    .mockResolvedValueOnce(encoder.encode("Before the bridge\0ignored padding and save data"))
    .mockResolvedValueOnce(encoder.encode("After the bridge\0ignored padding and save data"));

  vi.useFakeTimers();
  let saves;
  try {
    vi.setSystemTime(startedAt);
    const finish = await trackSessionSaves(source, directory, "dsda-doom", startedAt);
    await vi.advanceTimersByTimeAsync(1000);
    modifiedAt = secondSave;
    saves = await finish(endedAt);
  } finally {
    vi.useRealTimers();
  }

  expect(saves).toEqual([
    { filename, savedAt: firstSave, label: "Before the bridge", archived: true },
    { filename, savedAt: secondSave, label: "After the bridge", archived: true },
  ]);
  expect(vi.mocked(copyFile).mock.calls).toEqual([firstSave, secondSave].map(savedAt => [
    `${source}/${filename}`, `${directory}/saves/${savedAt}/${filename}`,
  ]));
  const log: GameplayLog = {
    schemaVersion: 2, wadSlug: "sunlust", skill: "UV", launch, saves,
    startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(),
    durationMs: endedAt.getTime() - startedAt.getTime(), events: [], rawLog: "",
  };
  const result = await useGameplayLog().stageRecordedSave("sunlust", log, saves[0], endedAt);
  expect(result.args).toEqual(["-loadgame", "8"]);
  expect(copyFile).toHaveBeenLastCalledWith(
    `${directory}/saves/${firstSave}/${filename}`, `${result.directory}/${filename}`,
  );
  await expect(useGameplayLog().stageRecordedSave("sunlust", log, { ...saves[0], archived: false }, endedAt))
    .rejects.toThrow("overwritten");
});

it("recovers archived save names from stored slot labels when loading the Log tab", async () => {
  const filename = "dsda-doom-savegame8.dsg";
  const savedAt = startedAt.getTime() + 100;
  const save = { filename, savedAt, label: "Slot 9", archived: true };
  const log: GameplayLog = {
    schemaVersion: 2, wadSlug: "sunlust", skill: "UV", launch, saves: [save],
    startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(),
    durationMs: endedAt.getTime() - startedAt.getTime(), events: [], rawLog: "",
  };
  vi.mocked(exists).mockResolvedValue(true);
  vi.mocked(readDir).mockResolvedValue([
    { name: "session.json", isDirectory: false, isFile: true, isSymlink: false },
  ]);
  vi.mocked(readTextFile).mockResolvedValue(JSON.stringify(log));
  vi.mocked(readFile).mockResolvedValue(new TextEncoder().encode("Before the bridge\0ignored padding and save data"));

  const [loaded] = await useGameplayLog().loadAllGameplayLogs("sunlust");
  expect(loaded.saves).toEqual([{ ...save, label: "Before the bridge" }]);
  expect(readFile).toHaveBeenCalledExactlyOnceWith(
    `/library/sessions/sunlust/2026-12-19T19-35-23.840Z/saves/${savedAt}/${filename}`,
  );
});
