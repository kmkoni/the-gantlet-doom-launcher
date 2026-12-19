import { basenameOf, stripExtension } from "./platform";
import type { Iwad, WadEntry } from "./schema";

export const ENGINE_NAMES = {
  uzdoom: "UZDoom",
  gzdoom: "GZDoom",
  "dsda-doom": "DSDA-Doom",
} as const;

export type Engine = keyof typeof ENGINE_NAMES;
export type EnginePaths = Partial<Record<Engine, string>>;
export const ENGINES = Object.keys(ENGINE_NAMES) as Engine[];

export interface EngineChoice {
  engine: Engine;
  path: string;
}

export function engineForPath(path: string): Engine | undefined {
  const stem = stripExtension(basenameOf(path)).toLowerCase();
  return ENGINES.find(engine => stem.includes(engine));
}

export function readEnginePaths(stored: unknown, legacyPath: unknown): EnginePaths {
  const paths: EnginePaths = {};
  if (stored && typeof stored === "object" && !Array.isArray(stored)) {
    for (const engine of ENGINES) {
      const path = (stored as Record<string, unknown>)[engine];
      if (typeof path === "string" && engineForPath(path) === engine) paths[engine] = path;
    }
  } else if (typeof legacyPath === "string") {
    const engine = engineForPath(legacyPath);
    if (engine) paths[engine] = legacyPath;
  }
  return paths;
}

export function launchEngineChoices(paths: EnginePaths, requiresZDoom: boolean, preferDsda: boolean): EngineChoice[] {
  const order: Engine[] = preferDsda ? ["dsda-doom", "uzdoom", "gzdoom"] : ENGINES;
  return order.flatMap(engine => {
    const path = paths[engine];
    return path && (engine !== "dsda-doom" || !requiresZDoom) ? [{ engine, path }] : [];
  });
}

export function engineLaunchArgs(
  engine: Engine | undefined,
  iwadPath: string,
  files: string[],
  saveDir: string | null,
  extraArgs: string[],
  sourcePort?: WadEntry["sourcePort"],
): string[] {
  if (engine !== "dsda-doom") {
    return [
      "-iwad", iwadPath,
      ...files.flatMap(file => ["-file", file]),
      ...(saveDir ? ["-savedir", saveDir] : []),
      ...extraArgs,
    ];
  }

  const loadFiles = [...files];
  const options: string[] = [];
  for (let i = 0; i < extraArgs.length; i++) {
    const option = extraArgs[i].toLowerCase();
    const value = extraArgs[i + 1] ?? "";
    if (option === "-file") {
      if (!value || /^[+-]/.test(value)) throw new Error(`${option} requires a path.`);
      while (i + 1 < extraArgs.length && !/^[+-]/.test(extraArgs[i + 1])) {
        loadFiles.push(extraArgs[++i]);
      }
    } else if (option === "+sv_compat_pistolstart" && value === "1") {
      options.push("-pistolstart");
      i++;
    } else if (option === "+map" || option === "-warp") {
      const map = /^MAP(\d{1,2})$/i.exec(value) ?? /^E(\d{1,2})M(\d{1,2})$/i.exec(value);
      if (map) {
        options.push("-warp", ...map.slice(1));
        i++;
      } else if (option === "+map") {
        throw new Error(`DSDA-Doom cannot warp to "${value}". Use a MAPxx or ExMy level name.`);
      } else {
        options.push(extraArgs[i]);
      }
    } else if (option.startsWith("+")) {
      throw new Error(`DSDA-Doom does not support the ZDoom launch option "${extraArgs[i]}".`);
    } else {
      options.push(extraArgs[i]);
    }
  }

  const complevel = sourcePort === "boom" ? "9" : sourcePort === "mbf21" ? "21" : null;
  const hasComplevel = options.some(option => /^-(?:cl|complevel)$/i.test(option));
  return [
    "-iwad", iwadPath,
    ...(loadFiles.length ? ["-file", ...loadFiles] : []),
    ...(saveDir ? ["-save", saveDir] : []),
    ...(complevel && !hasComplevel ? ["-complevel", complevel] : []),
    ...options,
  ];
}

export function engineSaveDirectory(engine: Engine, args: string[]) {
  const flag = engine === "dsda-doom" ? "-save" : "-savedir";
  const isSaveDirectory = (arg: string) => arg.toLowerCase() === flag;
  const index = engine === "dsda-doom" ? args.findLastIndex(isSaveDirectory) : args.findIndex(isSaveDirectory);
  return index < 0 ? undefined : args[index + 1];
}

export function resumeSaveArgs(args: string[]) {
  const overridden = /^(?:-save|-savedir|-loadgame|\+load|\+map|\+changemap|-episode|-warp|-record|-recordfrom|-recordfromto|-playdemo|-playlump|-timedemo|-fastdemo|-from_key_frame)$/i;
  const preserved: string[] = [];
  for (let index = 0; index < args.length; index++) {
    if (overridden.test(args[index])) {
      const flag = args[index].toLowerCase();
      const value = args[index + 1];
      if (value === undefined || /^[+-]/.test(value)) continue;
      if (flag === "-warp" && !/^(?:\d+|MAP\d+|E\d+M\d+)$/i.test(value)) continue;
      index++;
      const next = args[index + 1];
      if (next === undefined || /^[+-]/.test(next)) continue;
      if (/^-recordfrom(?:to)?$/.test(flag) || ((flag === "-warp" || flag === "+changemap") && /^\d+$/.test(next))) index++;
    } else {
      preserved.push(args[index]);
    }
  }
  return preserved;
}

const DSDA_RECORDING_COMPLEVELS: Partial<Record<Iwad, string>> = {
  doom: "3",
  doom2: "2",
  freedoom1: "3",
  freedoom2: "2",
  tnt: "4",
  plutonia: "4",
};

export function addDemoRecordingArgs(iwad: Iwad, args: string[], path: string) {
  const complevel = DSDA_RECORDING_COMPLEVELS[iwad];
  if (complevel && !args.some(arg => /^-(?:cl|complevel)$/i.test(arg))) {
    args.push("-complevel", complevel);
  }
  if (!args.some(arg => arg.toLowerCase() === "-skill")) args.push("-skill", "3");
  // Keep failed attempts with the session while preserving other assignments.
  const assignment = "dsda_organize_failed_demos=0";
  const assignIndex = args.findLastIndex(arg => arg.toLowerCase() === "-assign");
  if (assignIndex === -1) args.push("-assign", assignment);
  else {
    let end = assignIndex + 1;
    while (end < args.length && !args[end].startsWith("-")) end++;
    args.splice(end, 0, assignment);
  }
  args.push("-record", path);
}
