[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)

# Kenku FM (FranGoofy edition)

A fork of [Kenku FM](https://github.com/owlbear-rodeo/kenku-fm) v1.5.5 for running tabletop music in Discord, with a few extras:

- **Folder-synced playlists.** Point Kenku at your music folder once. Every subfolder becomes a playlist (folders with "soundboard" in the name become soundboards), and adding, deleting or renaming files and folders updates Kenku automatically.
- **Open in File Explorer.** Each playlist and soundboard has a folder button that opens its folder.
- **Music search.** A search box on the player's home screen (Ctrl+F) finds tracks, sounds, playlists and soundboards by name. Press Enter or ▶ to play a result, or click it to jump to it in its playlist.
- **Ad blocker in the built-in browser.** Blocks ads and trackers using uBlock Origin and AdGuard filter lists, plus YouTube-specific ad handling. Lists refresh every few days. Toggle it with the shield in the URL bar or in Settings.
- **Smoother audio.** Kenku raises the priority of its audio processes, so music no longer slows down or skips when your PC is busy.
- **No surprise updates.** Auto-update is turned off, so the official app won't replace this version.

## Download

Get the latest build from the [Releases page](https://github.com/FranGoofy/kenku-fm/releases) (Windows, 64-bit):

| File | Use it if |
|---|---|
| `Kenku-FM-…-Setup-win-x64.exe` | You want a normal install with a Start menu shortcut |
| `Kenku-FM-…-portable-win-x64.zip` | You want to try it without installing. Extract it anywhere and run `Kenku FM\kenku-fm.exe` |

### Installing

1. If you have the official Kenku FM installed, uninstall it first (Settings → Apps), so the two don't share a Start menu shortcut. **Your playlists, soundboards and settings are kept:** both versions use the same data folder.
2. Run the Setup file. Windows will probably show **"Windows protected your PC"** because the build isn't code-signed: click **More info → Run anyway**.
3. Kenku opens when it's done. Connect your Discord bot in Settings as usual ([how to get a token](https://kenku.fm/docs/getting-a-discord-token)).

**Upgrading** from an earlier release of this fork: close Kenku and run the new Setup file. It updates in place and keeps your data. With the portable zip, extract the new version over the old folder (or to a new one).

### Syncing your music folder

1. Open the player and go to **Playlists**.
2. Click the music-note icon next to the **+** button, then **Choose Folder…** and pick the folder that holds your music folders.
3. That's it. Playlists you already made from those folders are linked to them, keeping their names, backgrounds and track order. New files appear at the end of their playlist.

## Known limitations

- **Spotify and other DRM-protected sites likely won't play.** Official builds are signed for Widevine by castlabs; this build isn't. YouTube, local files and most other sites work.
- **Windows only** for the prebuilt downloads. It should build on macOS and Linux from source, but that isn't tested.
- **No automatic updates.** Download a new release to update.
- Moving or renaming a single file shows up as a new track at the end of its playlist (any custom title on the old track is lost). Renaming a whole folder keeps the playlist intact.

## Building from source

Requires [Node.js](https://nodejs.org/) 20 or newer and Yarn 1 (`npx yarn@1.22.22` works without installing it).

```
npx yarn@1.22.22 install
npx yarn@1.22.22 start     # run in development mode
npx yarn@1.22.22 make      # build the installer and zip into out/make
```

This fork pins `yauzl` to 3.x so Electron installs correctly on Node 24.16+ and 26.1+ ([electron/electron#51619](https://github.com/electron/electron/issues/51619)).

## Credits

- [Owlbear Rodeo](https://github.com/owlbear-rodeo/kenku-fm) for Kenku FM.
- [Goukihh](https://github.com/Goukihh/kenku-fm-Adblock) for the original ad blocker and YouTube ad handling.
- Ad blocking uses [@ghostery/adblocker](https://github.com/ghostery/adblocker) with filter lists from [uBlock Origin](https://github.com/uBlockOrigin/uAssets) and [AdGuard](https://github.com/AdguardTeam/AdguardFilters).

Like Kenku FM, this fork is licensed under the GNU General Public License v3.0, and its full source is in this repository.

---

*The original Kenku FM README follows.*

# Kenku FM

Kenku FM is a desktop application for Windows, MacOS and Linux designed to be the easiest way to share music in a Discord voice call.

- Use the Kenku Player interface to share your **local music** and sound effects to your discord calls.
- Use the built in web browser to share audio from your favourite websites like **YouTube** and **Spotify**.
- Trigger and control sounds with the Kenku FM plugin for the **Elgato Stream Deck**.
- If you already have a **virtual audio cable** setup use Kenku FM as an easy way to connect to Discord with your existing software.

<p align="center">
  <img src="./docs/example.png" alt="Kenku FM Interface" width="738">
</p>

## Installing

Prebuilt binaries can be found at [kenku.fm](https://www.kenku.fm) or from the [GitHub releases](https://github.com/owlbear-rodeo/kenku-fm/releases).

## Docs

Docs on using Kenku FM can be found [here](https://www.kenku.fm/docs).

## How it Works

1. Kenku FM is an [Electron](https://www.electronjs.org/) application primarily written in [Typescript](https://www.typescriptlang.org/) and [React](https://reactjs.org/).
2. Electron browser views are used to display external web content or the built in audio player app.
3. The user creates and provides their own Discord bot token to connect to Discord.
4. The Electron media capture API is used to capture audio from each browser view. The audio is then mixed using a Web Audio Context and sent to a Discord voice call using [Eris](https://github.com/abalabahaha/eris).
5. An optional HTTP server allows users to trigger and control the playback of the built in player app. An example of this in action can be seen with our [Stream Deck plugin](https://www.kenku.fm/docs/using-kenku-remote).
6. Enable external inputs to allow mixing in OS audio inputs.
7. Enable multiple outputs to send your audio to multiple Discord servers at once.
8. If you plan to use Kenku FM for streaming you can also output to your local machine for capture by a streaming app and a discord call for your players at the same time.

## Building

Kenku FM uses [Yarn](https://yarnpkg.com/) as a package manager and [Electron Forge](https://www.electronforge.io/) as an Electron builder.

To install all the dependencies run:

`yarn`

To run Kenku FM in a development mode run:

`yarn start`

To make a production build run:

`yarn make`

If you wish to add protected media playback support follow the build steps from the [Electron for Content Security](https://github.com/castlabs/electron-releases) repo.

## Stream Deck

The stream deck plugin can be found [here](https://github.com/owlbear-rodeo/kenku-fm-stream-deck).

## Protected Media

As we act as a web browser in order to play protected media we need to support Google's Widevine [Content Decryption Module (CDM)](https://www.widevine.com/). To do this Kenku FM uses the [Electron for Content Security](https://github.com/castlabs/electron-releases) version of Electron provided by Castlabs.

This allows us to support loading of DRM protected media on Windows and MacOS.

Unfortunately the story isn't as simple on Linux. While we are able to provide support for protected media on x64 Linux builds, Linux doesn't support the Widevine Verified Media Path (VMP) this means that sites that require the use of VMP will not work. Unfortunately at this time Spotify requires VMP. You can read more about VMP and Linux [here](https://arstechnica.com/gadgets/2020/08/hbo-max-cranks-up-the-widevine-drm-leaves-linux-users-in-the-cold/).

Next Google doesn't provide a publicly available ARM Linux version of their Widevine Content Delivery Module so we are unable to provide any protected media support on ARM Linux.

If any of these change we'll be happy to update Kenku FM with full support for protected media on Linux.

## Project Structure

All source files can be found in the `src` folder, our build scripts for CI/CD are in the `publish` folder.

Within the `src` folder the `index.ts` file and `main` folder contains the code for the main process of Electron. This includes things like managing the Discord connection, creating the HTTP server for the remote control and managing the browser views.

The `renderer.ts` file and `renderer` folder contains code for the renderer process of Electron. The renderer is written in React and uses Redux Toolkit for state management.

The `preload.ts` file and `preload` folder contains code for the preload script for the renderer. The preload script mainly acts as a bridge to expose functionality from the main process to the renderer.

The `player` folder contains the code for the built in audio player. This runs as a separate web view and is loaded as a separate entry point in the `forge.config.js`. The player app is written in React and also uses Redux Toolkit for state management.

## Licence

Kenku FM is licensed under the GNU General Public Licence v3.0.

## Contributing

For our own wellbeing Kenku FM follows a similar contribution policy projects like [Litestream](https://github.com/benbjohnson/litestream#open-source-not-open-contribution).

This means we are open to pull requests for bug fixes only. Pull requests for new features will not be accepted due to the burden of maintaining these features into the future.
