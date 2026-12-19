# The Gantlet

<img src="./src-tauri/icons/128x128@2x.png" width="128" height="128" alt="The Gantlet app icon, a blue pixel-art face">

A desktop launcher for classic Doom WADs and mods. Browse community releases, download maps, and play them with UZDoom, DSDA-Doom, or GZDoom.

[GitHub repository](https://github.com/kmkoni/the-gantlet-doom-launcher)

## Features

- Browse by mood, type, and difficulty in **Explore**, or browse award-winning WADs by year in **Cacowards**.
- Browse Doomworld’s live archive in **idgames**. WAD and PK3 downloads from its mirrors appear in your **Play** collection.
- Browse and launch individual ranked maps from the **DOOMED Index** tab.
- Keep multiple source ports configured and choose a compatible engine when you press **Play**.
- Import your own WADs and manage gameplay mods from their cards in **Explore** and **Cacowards**.
- Review per-level stats from GZDoom and UZDoom saves, relaunch sessions, and resume saved games from **Logs**.
- Record demos with DSDA-Doom, then play or export the `.lmp` file from **Logs**.
- Launch Doom, Doom II, Final Doom, Heretic, Hexen, and Freedoom using the matching base game files.

Open an issue to report a bug or request a feature. Submit a pull request to contribute code or add a WAD to the catalog. [Issues](https://github.com/kmkoni/the-gantlet-doom-launcher/issues) · [Pull requests](https://github.com/kmkoni/the-gantlet-doom-launcher/pulls)

Open **About** in the launcher for the build version, source code, issue tracker, license, project credits, and warranty disclaimer. On macOS, **The Gantlet → About The Gantlet** opens the same screen.

## Requirements

- At least one supported source port. [UZDoom](https://github.com/UZDoom/UZDoom/) · [DSDA-Doom](https://github.com/dsda-org/dsda-doom/) · [GZDoom](https://github.com/ZDoom/gzdoom/)
- The IWAD for the content you want to play, such as `doom.wad` for Doom or `doom2.wad` for Doom II. You can use game files from Steam or GOG. [Doom + Doom II on GOG](https://www.gog.com/en/game/doom_doom_ii)

## Install

### macOS

The macOS build requires macOS 13 or later. Use the `aarch64` DMG for Apple Silicon, such as `gantlet_1.1.4_aarch64.dmg`, or the `x64` DMG for Intel. Open the disk image and drag **The Gantlet.app** into Applications. [GitHub Releases](https://github.com/kmkoni/the-gantlet-doom-launcher/releases) · [Building from source](#building-from-source)

If macOS blocks a downloaded build, see [Apple’s guidance for opening apps on your Mac](https://support.apple.com/en-us/102445).

### Windows

Extract the Windows x64 ZIP, such as `gantlet_1.1.4_windows_x64.zip`, and run `gantlet.exe`. You can also run the standalone `gantlet.exe` from GitHub Releases. [GitHub Releases](https://github.com/kmkoni/the-gantlet-doom-launcher/releases) · [Building from source](#building-from-source)

### Linux

Run the launcher from source. [Building from source](#building-from-source)

## First run

1. Open **Settings → Doom Engines** and use **Browse** beside each source port you want to configure. On macOS, open Settings from **The Gantlet → Settings…** or with **⌘,**. You can select either the standalone `dsda-doom` executable or `dsda-launcher.app` on macOS. The launcher uses the executable inside the bundle when you select the app.
2. Under **Available IWADs**, click **Select IWAD Folder** and choose the folder containing your base game WADs. The launcher remembers that folder and checks the library’s `iwads/` folder for missing games. **Use default** switches back to the library folder.
3. Pick a WAD in **Play**, **Explore**, or **Cacowards**. The launcher checks the WAD, its dependencies, and any active mods, then lists the compatible engines in the launch dialog.

The launcher recommends DSDA-Doom for compatible catalog WADs when it’s configured. WADs and mods that require GZDoom features use UZDoom or GZDoom.

### Upgrading to 1.0.0

On first launch, The Gantlet moves its existing settings and app-managed library from `rusted-doom-launcher` to `gantlet` wherever the destination folder is absent. If both folders already exist, the app uses `gantlet` and keeps the older folder available.

The GOG offline installer importer was removed in 1.0.0. WADs you already imported remain playable. To use WADs from an installed GOG or Steam copy, select their folder under **Available IWADs**.

## Cacowards

Browse 197 downloadable releases in one list, grouped by award year from newest to oldest. The index includes 20 releases from the 2025 awards and 7 from 2026. Each release shows its award category, and search and filters apply across all years.

The recent editions include bundled title screens and cover art. **Blues Brothers 2025** shows its original title screen and intermission artwork.

Open the year link for its full results and write-ups, or choose **Full awards archive** to browse the original awards site. [Doomworld Cacowards](https://www.doomworld.com/cacowards/)

## Difficulty ratings

The difficulty badge shows the map ID beside its DOOMED Index tier, for example **MAP23 · Elite**. Hover over the badge to preview any additional rated maps. Select it to see all rated maps and open their individual source pages. The **Difficulty** filter uses the highest tier. Releases without a matching map display **Unindexed**. [DOOMED Index](https://doomedindex.com/doomed)

## Launching DOOMED Index maps

Open **DOOMED Index** to browse 215 ranked maps across 44 WADs matched to the launcher catalog. Search by WAD or map name, or filter by tier. **Play** opens the selected level on Ultra-Violence with a pistol start. **Download & Play** fetches the WAD first if needed. The matching base-game IWAD is required.

## Using gameplay mods

Find gameplay mods in **Explore** or **Cacowards** using **Type → Mod**. Choose **Download mod**, then **Enable mod**. Enabled mods are included when you launch a game or map. Choose **Disable mod** on the same card to turn it off.

To import a gameplay mod from disk, choose **Add custom WAD** in **Play** and set the type to **Gameplay mod**. After saving, its card opens in **Explore**.

## Recording and replaying demos

1. In the launch dialog, select **Record a demo with DSDA-Doom** and launch **DSDA-Doom**. The option appears when DSDA-Doom is configured and compatible with the launch.
2. Exit the game to finish recording, then open the session in **Logs**.
3. Under **Recorded demo**, choose **Play** to watch it using the session’s engine and WADs, or **Save** to export a copy of the `.lmp` file.

## Relaunching a session

Select the relaunch icon next to a session in **Logs**. New logs record the engine, base game, launch arguments, and enabled gameplay mods. The difficulty appears when the launcher can determine it. Older logs use the recorded skill and first level when available, with the current launcher settings for the rest.

To continue from a saved game, exit the engine, open the session in **Logs**, and select **Load** beside the save under **Saved games**. The Gantlet uses the session's recorded source port, WADs, mods, and gameplay settings. It opens the save in a separate working folder so the archived copy stays available. Saves from older sessions appear when the original files still exist and match the session.

## Building from source

Install Node.js, pnpm, and Rust. CI uses Node.js 24 and the pnpm version declared in `package.json`. [Node.js](https://nodejs.org/) · [pnpm](https://pnpm.io/) · [Rust](https://rustup.rs/)

Install dependencies and start the development app.

```bash
pnpm install --frozen-lockfile
pnpm tauri dev
```

On macOS, build the production DMG. The DMG is written to `src-tauri/target/release/bundle/dmg/`.

```bash
pnpm tauri build
```

On macOS, build and open a local `.app` from the project root.

```bash
pnpm tauri build --bundles app --no-sign
open "src-tauri/target/release/bundle/macos/The Gantlet.app"
```

On Windows, use PowerShell to build the standalone x64 executable and package it in a ZIP.

```powershell
$version = node -p "require('./package.json').version"
pnpm tauri build --target x86_64-pc-windows-msvc --no-bundle
Compress-Archive -LiteralPath "src-tauri/target/x86_64-pc-windows-msvc/release/gantlet.exe" -DestinationPath "gantlet_${version}_windows_x64.zip"
```

On Linux, `pnpm tauri build --no-bundle` writes the standalone `gantlet` executable to `src-tauri/target/release/`.

The desktop bundles use the [macOS icon](./src-tauri/icons/icon.icns) and [Windows icon](./src-tauri/icons/icon.ico).

### Tests

```bash
pnpm test:all
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
```

### AI-Assisted Debugging (MCP)

The app includes [tauri-plugin-mcp-bridge](https://github.com/hypothesi/mcp-server-tauri) for AI debugging via Claude Code.

```bash
# Install MCP server for Claude Code
npx -y install-mcp @hypothesi/tauri-mcp-server --client claude-code
```

With the app running (`pnpm tauri dev`), Claude Code can take screenshots, click elements, execute JS, and inspect the DOM.

## Tech

- [Tauri 2](https://v2.tauri.app/) with Rust
- [Vue 3](https://vuejs.org/) in TypeScript
- Python scripts for some processing
- Codex, Claude Code, and Gemini for vibe coding

## Attribution

Piotr Migdał created the original Rusted Doom Launcher. This fork builds on his idea and the code written by him and the original contributors. [Original Rusted Doom Launcher](https://github.com/stared/rusted-doom-launcher)

## License

MIT




The software is provided 'as is' and without warranties of any kind, either express or implied. The developer assumes no responsibility for damages arising from the use or failure to use the software.
