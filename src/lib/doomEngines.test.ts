import { describe, expect, it } from "vitest";
import { addDemoRecordingArgs, engineForPath, engineLaunchArgs, launchEngineChoices, readEnginePaths, resumeSaveArgs } from "./doomEngines";

describe("Doom engines", () => {
  it("recognizes the executable or bundle name across platforms", () => {
    expect(engineForPath("/opt/homebrew/bin/dsda-doom")).toBe("dsda-doom");
    expect(engineForPath("/Applications/DSDA-Doom.app")).toBe("dsda-doom");
    expect(engineForPath(String.raw`C:\Games\UZDoom\uzdoom.exe`)).toBe("uzdoom");
    expect(engineForPath("/dsda-doom/other")).toBeUndefined();
  });

  it("migrates the legacy engine path and retains separately configured engines", () => {
    const uzdoom = "/Applications/UZDoom.app/Contents/MacOS/uzdoom";
    const dsda = "/Applications/dsda-launcher.app/Contents/Resources/dsda-doom";
    expect(readEnginePaths(undefined, dsda)).toEqual({ "dsda-doom": dsda });
    expect(readEnginePaths({ uzdoom, "dsda-doom": dsda, gzdoom: dsda }, null))
      .toEqual({ uzdoom, "dsda-doom": dsda });
    expect(readEnginePaths({}, uzdoom)).toEqual({});
  });

  it("offers both compatible engines with a recommended order and excludes DSDA for ZDoom mods", () => {
    const paths = { uzdoom: "/usr/bin/uzdoom", "dsda-doom": "/usr/bin/dsda-doom" };
    const uzdoom = { engine: "uzdoom", path: paths.uzdoom };
    const dsda = { engine: "dsda-doom", path: paths["dsda-doom"] };
    expect(launchEngineChoices(paths, false, true)).toEqual([dsda, uzdoom]);
    expect(launchEngineChoices(paths, false, false)).toEqual([uzdoom, dsda]);
    expect(launchEngineChoices(paths, true, true)).toEqual([uzdoom]);
    expect(launchEngineChoices({ "dsda-doom": dsda.path }, true, true)).toEqual([]);
  });

  it("loads DSDA-Doom files in order through one -file group and isolates saves", () => {
    const args = engineLaunchArgs("dsda-doom", "DOOM2.WAD",
      ["resource.wad", "my maps.wad", "mod.wad"], "/game saves",
      ["-file", "optional.wad", "-skill", "4"], "boom");
    expect(args).toEqual([
      "-iwad", "DOOM2.WAD", "-file", "resource.wad", "my maps.wad", "mod.wad", "optional.wad",
      "-save", "/game saves", "-complevel", "9", "-skill", "4",
    ]);
  });

  it("translates map launches and honors an explicit DSDA-Doom compatibility level", () => {
    expect(engineLaunchArgs("dsda-doom", "DOOM.WAD", [], null,
      ["-cl", "3", "+map", "E2M5", "+sv_compat_pistolstart", "1"], "mbf21"))
      .toEqual(["-iwad", "DOOM.WAD", "-cl", "3", "-warp", "2", "5", "-pistolstart"]);
    expect(engineLaunchArgs("dsda-doom", "DOOM2.WAD", [], null, ["-warp", "MAP12"], "mbf21"))
      .toEqual(["-iwad", "DOOM2.WAD", "-complevel", "21", "-warp", "12"]);
  });

  it("keeps GZDoom-family argument order and spelling", () => {
    expect(engineLaunchArgs("gzdoom", "DOOM2.WAD", ["a.wad", "b.pk3"], "/saves", ["+map", "MAP12"], "boom"))
      .toEqual(["-iwad", "DOOM2.WAD", "-file", "a.wad", "-file", "b.pk3", "-savedir", "/saves", "+map", "MAP12"]);
  });

  it("replaces startup actions when loading a save while preserving gameplay settings", () => {
    expect(resumeSaveArgs([
      "-file", "bonus.wad", "-cl", "9", "-warp", "2", "3", "-loadgame", "4",
      "-save", "/previous save folder", "-fast", "-recordfromto", "one.lmp", "two.lmp",
    ])).toEqual(["-file", "bonus.wad", "-cl", "9", "-fast"]);
    expect(resumeSaveArgs([
      "+map", "MAP12", "+load", "old.zds", "-savedir", "/old saves",
      "+sv_compat_pistolstart", "1", "-nomonsters", "-warp", "another.wad",
    ])).toEqual(["+sv_compat_pistolstart", "1", "-nomonsters", "another.wad"]);
  });

  it("records to a single path argument and preserves existing DSDA-Doom assignments", () => {
    const path = "/Doom Library/sessions/demo.lmp";
    const dsdaArgs = ["-assign", "game_speed=90", "-warp", "12"];
    addDemoRecordingArgs("doom2", dsdaArgs, path);
    expect(dsdaArgs).toEqual([
      "-assign", "game_speed=90", "dsda_organize_failed_demos=0", "-warp", "12",
      "-complevel", "2", "-skill", "3", "-record", path,
    ]);
    const boomArgs = ["-complevel", "9", "-skill", "4"];
    addDemoRecordingArgs("doom2", boomArgs, path);
    expect(boomArgs).toEqual([
      "-complevel", "9", "-skill", "4", "-assign", "dsda_organize_failed_demos=0", "-record", path,
    ]);
  });
});
