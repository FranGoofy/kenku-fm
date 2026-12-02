import { BrowserWindow, dialog, ipcMain, shell } from "electron";
import fs from "fs";
import path from "path";
import { LibraryFile, LibraryFolder, LibraryScan } from "../../types/library";

/** Audio file types the player can load */
const AUDIO_EXTENSIONS = new Set([
  ".mp3",
  ".wav",
  ".ogg",
  ".oga",
  ".opus",
  ".webm",
  ".flac",
  ".m4a",
  ".mp4",
  ".aac",
]);

/** Wait for changes to settle before rescanning (copies fire many events) */
const RESCAN_DELAY_MS = 1000;
/**
 * How often to check that the root folder still exists. Windows doesn't report
 * the watched folder itself being renamed, deleted or its drive unplugged.
 */
const HEALTH_CHECK_INTERVAL_MS = 30000;

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function isHidden(name: string) {
  return name.startsWith(".") || name.toLowerCase() === "desktop.ini";
}

async function listAudioFiles(dir: string): Promise<LibraryFile[]> {
  const files: LibraryFile[] = [];
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    if (isHidden(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listAudioFiles(full)));
    } else if (
      entry.isFile() &&
      AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
    ) {
      files.push({ path: full, name: entry.name });
    }
  }
  return files;
}

/** Scan the library: each direct subfolder becomes a playlist or soundboard */
export async function scanLibrary(root: string): Promise<LibraryScan> {
  const scan: LibraryScan = {
    root,
    available: false,
    folders: [],
    scannedAt: Date.now(),
  };
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(root, { withFileTypes: true });
  } catch {
    return scan;
  }
  scan.available = true;
  for (const entry of entries) {
    if (!entry.isDirectory() || isHidden(entry.name)) {
      continue;
    }
    const folderPath = path.join(root, entry.name);
    const files = await listAudioFiles(folderPath);
    files.sort((a, b) => collator.compare(a.path, b.path));
    const folder: LibraryFolder = { path: folderPath, name: entry.name, files };
    scan.folders.push(folder);
  }
  scan.folders.sort((a, b) => collator.compare(a.name, b.name));
  return scan;
}

/**
 * Watches the player's library folder and sends a fresh scan to the player
 * whenever files or folders are added, removed or renamed.
 * Also provides the folder picker and "open in File Explorer".
 */
export class LibraryManager {
  private root: string | null = null;
  private target: Electron.WebContents | null = null;
  private watcher: fs.FSWatcher | null = null;
  private rescanTimer: NodeJS.Timeout | null = null;
  private healthTimer: NodeJS.Timeout | null = null;
  /** Whether the root existed at the last scan */
  private lastAvailable: boolean | null = null;
  private scanning = false;
  private scanQueued = false;

  constructor() {
    ipcMain.handle("PLAYER_LIBRARY_CHOOSE_FOLDER", this._handleChooseFolder);
    ipcMain.handle("PLAYER_OPEN_FOLDER", this._handleOpenFolder);
    ipcMain.on("PLAYER_LIBRARY_WATCH", this._handleWatch);
    ipcMain.on("PLAYER_LIBRARY_RESCAN", this._handleRescan);
  }

  destroy() {
    ipcMain.removeHandler("PLAYER_LIBRARY_CHOOSE_FOLDER");
    ipcMain.removeHandler("PLAYER_OPEN_FOLDER");
    ipcMain.off("PLAYER_LIBRARY_WATCH", this._handleWatch);
    ipcMain.off("PLAYER_LIBRARY_RESCAN", this._handleRescan);
    this.stop();
    this.target = null;
  }

  private stop() {
    this.closeWatcher();
    if (this.rescanTimer) clearTimeout(this.rescanTimer);
    if (this.healthTimer) clearInterval(this.healthTimer);
    this.rescanTimer = null;
    this.healthTimer = null;
    this.lastAvailable = null;
  }

  private closeWatcher() {
    this.watcher?.close();
    this.watcher = null;
  }

  private watch(root: string | null) {
    this.stop();
    this.root = root;
    if (!root) {
      return;
    }
    this.openWatcher();
    this.healthTimer = setInterval(this.checkHealth, HEALTH_CHECK_INTERVAL_MS);
    this.rescan();
  }

  private openWatcher() {
    this.closeWatcher();
    try {
      this.watcher = fs.watch(this.root, { recursive: true }, () =>
        this.scheduleRescan()
      );
      this.watcher.on("error", () => {
        // The root folder was removed or became unreadable
        this.closeWatcher();
        this.scheduleRescan();
      });
    } catch {
      // Root is missing; checkHealth will start watching when it comes back
      this.watcher = null;
    }
  }

  /** Notice the root folder disappearing or coming back */
  private checkHealth = async () => {
    if (!this.root) {
      return;
    }
    let exists = false;
    try {
      exists = (await fs.promises.stat(this.root)).isDirectory();
    } catch {
      exists = false;
    }
    if (exists !== this.lastAvailable) {
      // A watcher on a renamed/removed folder follows the old folder, so reopen it
      if (exists) {
        this.openWatcher();
      } else {
        this.closeWatcher();
      }
      this.rescan();
    }
  };

  private scheduleRescan() {
    if (this.rescanTimer) clearTimeout(this.rescanTimer);
    this.rescanTimer = setTimeout(() => {
      this.rescanTimer = null;
      this.rescan();
    }, RESCAN_DELAY_MS);
  }

  private async rescan() {
    const root = this.root;
    if (!root) {
      return;
    }
    if (this.scanning) {
      this.scanQueued = true;
      return;
    }
    this.scanning = true;
    try {
      const scan = await scanLibrary(root);
      // Ignore results for a root that was changed while scanning
      if (this.root === root) {
        this.lastAvailable = scan.available;
        if (this.target && !this.target.isDestroyed()) {
          this.target.send("PLAYER_LIBRARY_SCAN", scan);
        }
      }
    } finally {
      this.scanning = false;
      if (this.scanQueued) {
        this.scanQueued = false;
        this.rescan();
      }
    }
  }

  _handleWatch = (event: Electron.IpcMainEvent, root: string | null) => {
    this.target = event.sender;
    this.watch(root || null);
  };

  _handleRescan = (event: Electron.IpcMainEvent) => {
    this.target = event.sender;
    this.rescan();
  };

  _handleChooseFolder = async (
    _: Electron.IpcMainInvokeEvent,
    defaultPath?: string
  ): Promise<string | null> => {
    const window =
      BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const options: Electron.OpenDialogOptions = {
      title: "Choose your music library folder",
      properties: ["openDirectory"],
      defaultPath,
    };
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  };

  /** Open a folder in the system file manager. Returns an error message or "" */
  _handleOpenFolder = async (
    _: Electron.IpcMainInvokeEvent,
    folder: string
  ): Promise<string> => {
    if (typeof folder !== "string" || !path.isAbsolute(folder)) {
      return "Invalid folder";
    }
    try {
      const stat = await fs.promises.stat(folder);
      if (!stat.isDirectory()) {
        return "Not a folder";
      }
    } catch {
      return "Folder not found";
    }
    return shell.openPath(folder);
  };
}
