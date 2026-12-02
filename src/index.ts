import os from "os";
import {
  app,
  BrowserWindow,
  components,
  session,
  shell,
  ipcMain,
  powerSaveBlocker,
} from "electron";
import "./menu";
import icon from "./assets/icon.png";
import { getMalformedUserAgent, getUserAgent } from "./main/userAgent";
import {
  getAdblockStats,
  initAdblocker,
  recordBlockedAd,
  setAdblockerAppURLFilter,
  setAdblockerEnabled,
  setAdblockerWindow,
} from "./main/adblocker";
import { LOCAL_FILE_SCHEME } from "./localFileScheme";
import { startAudioPriorityBoost } from "./main/audioPriority";
import { SessionManager } from "./main/managers/SessionManager";
import { runAutoUpdate } from "./autoUpdate";
import { getSavedBounds, saveWindowBounds } from "./bounds";
import {
  handleLocalFileScheme,
  registerLocalFileScheme,
} from "./main/localFileProtocol";

declare const MAIN_WINDOW_WEBPACK_ENTRY: string;
declare const MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY: string;
declare const PLAYER_WINDOW_WEBPACK_ENTRY: string;

// In development the player is served over http:// by the webpack dev server,
// which can't load file:// tracks. Serve them through a custom scheme instead.
// Packaged builds load the player from file:// and play local files directly.
const useLocalFileScheme = !app.isPackaged;
if (useLocalFileScheme) {
  registerLocalFileScheme();
}

// Host of the webpack dev server, or null when the app is loaded from file://
const devServerHost = (() => {
  const entry = new URL(MAIN_WINDOW_WEBPACK_ENTRY);
  return entry.protocol === "file:" ? null : entry.host;
})();

/** True for Kenku's own pages and resources, which the ad blocker must skip */
const isAppURL = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    if (
      ["file:", "devtools:", "chrome-extension:", `${LOCAL_FILE_SCHEME}:`].includes(
        parsed.protocol,
      )
    ) {
      return true;
    }
    return (
      devServerHost !== null &&
      parsed.host === devServerHost &&
      ["http:", "ws:"].includes(parsed.protocol)
    );
  } catch {
    return false;
  }
};

const hasSingleInstanceLock = app.requestSingleInstanceLock();
let window: BrowserWindow | null = null;

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (require("electron-squirrel-startup")) {
  // eslint-disable-line global-require
  app.quit();
}

const createWindow = (): BrowserWindow => {
  const minWidth = 800;
  const minHeight = 600;

  // Create the browser window.
  const { bounds, maximized } = getSavedBounds(minWidth, minHeight);

  const mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
    },
    titleBarStyle: "hidden",
    trafficLightPosition: { x: 16, y: 18 },
    icon: icon,
    minWidth,
    minHeight,
    ...bounds,
  });

  if (maximized) {
    mainWindow.maximize();
  }

  // and load the index.html of the app.
  mainWindow.loadURL(MAIN_WINDOW_WEBPACK_ENTRY);

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url);
    return { action: "deny" };
  });

  let session = new SessionManager(mainWindow);

  mainWindow.webContents.on("did-start-loading", () => {
    // Restart the session on refresh
    session.destroy();
    session = new SessionManager(mainWindow);
  });

  // Spoof user agent for window.navigator
  mainWindow.webContents.setUserAgent(getUserAgent());

  // Prevent app suspension for Kenku FM to avoid playback issues
  const powerSaveBlockerId = powerSaveBlocker.start("prevent-app-suspension");

  mainWindow.on("close", () => {
    session.destroy();
    window = null;
    powerSaveBlocker.stop(powerSaveBlockerId);
  });

  saveWindowBounds(mainWindow);

  // Auto-update is off in this custom build: the official update feed would
  // replace it with the upstream release. Set this to true to re-enable it.
  const autoUpdateEnabled = false;
  if (app.isPackaged && autoUpdateEnabled) {
    runAutoUpdate(mainWindow);
  }

  return mainWindow;
};

const spoofUserAgent = () => {
  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    // Google blocks sign in on CEF so spoof user agent for network requests
    details.requestHeaders["User-Agent"] = details.url.includes("google.com")
      ? getMalformedUserAgent()
      : getUserAgent();
    callback({ cancel: false, requestHeaders: details.requestHeaders });
  });
};

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  // Workaround to allow for webpack support with widevine
  // https://github.com/castlabs/electron-releases/issues/116
  const widevine = components;

  // This method will be called when Electron has finished
  // initialization and is ready to create browser windows.
  // Some APIs can only be used after this event occurs.
  app.whenReady().then(async () => {
    if (useLocalFileScheme) {
      handleLocalFileScheme([new URL(PLAYER_WINDOW_WEBPACK_ENTRY).origin]);
    }

    let hasWidevineError = false;

    try {
      // Wait for widevine to load
      await widevine.whenReady();
      console.log("components ready:", components.status());
    } catch (e) {
      hasWidevineError = true;
      console.error("components failed to load:", JSON.stringify(e, null, 2));
    }

    window = createWindow();

    spoofUserAgent();
    setAdblockerWindow(window);
    setAdblockerAppURLFilter(isAppURL);
    void initAdblocker(true);

    // Keep audio smooth when other apps are busy
    startAudioPriorityBoost();

    if (hasWidevineError) {
      window.once("ready-to-show", () => {
        window.webContents.send(
          "ERROR",
          "Widevine DRM Error: Licensed music playback is disabled",
        );
      });
    }
  });

  app.on("second-instance", () => {
    // Someone tried to run a second instance, we should focus our window.
    if (window) {
      if (window.isMinimized()) {
        window.restore();
      }
      window.focus();
    }
  });

  // Quit when all windows are closed, except on macOS. There, it's common
  // for applications and their menu bar to stay active until the user quits
  // explicitly with Cmd + Q.
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("activate", () => {
    // On OS X it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) {
      window = createWindow();
    }
  });

  ipcMain.on("GET_VERSION", (event) => {
    event.returnValue = app.getVersion();
  });

  ipcMain.on("GET_PLATFORM", (event) => {
    event.returnValue = os.platform();
  });

  ipcMain.handle("CLEAR_CACHE", async () => {
    await session.defaultSession.clearCache();
    await session.defaultSession.clearStorageData({
      storages: ["cookies", "shadercache", "cachestorage"],
    });
  });

  ipcMain.handle("ADBLOCK_SET_ENABLED", (_, enabled: boolean) => {
    setAdblockerEnabled(enabled);
  });

  ipcMain.handle("ADBLOCK_GET_STATS", () => {
    return getAdblockStats();
  });

  ipcMain.on("ADBLOCK_RECORD_BLOCKED", (_, amount?: number) => {
    recordBlockedAd(typeof amount === "number" ? amount : 1);
  });
}
