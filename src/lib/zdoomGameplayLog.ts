import { strToU8, zipSync } from "fflate";

export const ZDOOM_GAMEPLAY_LOG_FILENAME = "gantlet-gameplay-log.pk3";

export function zdoomGameplayLogArchive() {
  // A static handler is process-local and is never serialized into a save.
  return zipSync({
    MAPINFO: strToU8('GameInfo { AddEventHandlers = "GantletGameplayLogHandler" }\n'),
    ZSCRIPT: strToU8(`version "4.0"
class GantletGameplayLogHandler : StaticEventHandler {
    override void WorldLoaded(WorldEvent event) {
        if (demoplayback || gamestate == GS_TITLELEVEL) return;
        Console.Printf("Gantlet skill: %d %s", CVar.FindCVar('skill').GetInt(), StringTable.Localize(G_SkillName()));
    }
}
`),
  });
}
