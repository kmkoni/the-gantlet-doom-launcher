import { beforeEach, expect, it, vi } from "vitest";
import { readDir, remove } from "@tauri-apps/plugin-fs";
import { useGameplayLog } from "./useGameplayLog";

vi.mock("@tauri-apps/plugin-fs", () => ({
  readDir: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@tauri-apps/api/path", () => ({
  join: async (...parts: string[]) => parts.join("/"),
}));
vi.mock("./useLibrary", () => ({
  useLibrary: () => ({ sessionsRoot: () => "/library/sessions" }),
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
