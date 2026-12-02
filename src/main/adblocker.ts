import fs from "fs/promises";
import path from "path";
import { app, BrowserWindow, session, webContents } from "electron";
import { ElectronBlocker } from "@ghostery/adblocker-electron";

const ADGUARD_AND_UBLOCK_LISTS = [
  // AdGuard Base + Tracking + Annoyances
  "https://filters.adtidy.org/extension/ublock/filters/2.txt",
  "https://filters.adtidy.org/extension/ublock/filters/3.txt",
  "https://filters.adtidy.org/extension/ublock/filters/14.txt",
  // uBlock Origin filters & quick-fixes (YouTube & modern ads)
  "https://ublockorigin.github.io/uAssets/filters/filters.txt",
  "https://ublockorigin.github.io/uAssets/filters/quick-fixes.txt",
];

let blocker: ElectronBlocker | null = null;
let desiredEnabled = true;
let blockedCount = 0;
let mainWin: BrowserWindow | null = null;
let statsTimer: NodeJS.Timeout | null = null;
let ytPreloadId: string | null = null;
let ytPreloadPath: string | null = null;
let refreshing = false;

/** Rebuild the engine from the latest filter lists once the cache is this old */
const REFRESH_INTERVAL_MS = 3 * 24 * 60 * 60 * 1000;

/** Kenku's own pages (main window, player, local files) are never filtered */
let isAppURL: (url: string) => boolean = () => false;

export function setAdblockerAppURLFilter(filter: (url: string) => boolean): void {
  isAppURL = filter;
}

const YT_PRELOAD_SCRIPT = `
const { webFrame } = require("electron");

if (typeof location !== "undefined" && /(^|\\.)youtube\\.com$/.test(location.hostname)) {
  try {
    webFrame.executeJavaScript(\`
      (() => {
        if (window.__kenkuYtAdblockLoaded) return;
        window.__kenkuYtAdblockLoaded = true;

        try {
          window.canRunAds = true;
          window.isAdBlockActive = false;
        } catch {}

        const AD_KEYS = [
          "adPlacements",
          "playerAds",
          "adSlots",
          "adBreakHeartbeatParams",
          "adBreakParams",
          "enforcementMessageViewModel",
        ];
        const stripAds = (obj) => {
          if (!obj || typeof obj !== "object") return false;
          let removed = false;
          for (const key of AD_KEYS) {
            if (key in obj) {
              delete obj[key];
              removed = true;
            }
          }
          if (obj.auxiliaryUi && typeof obj.auxiliaryUi === "object") {
            const mr = obj.auxiliaryUi.messageRenderers;
            if (mr && typeof mr === "object" && "enforcementMessageViewModel" in mr) {
              delete mr.enforcementMessageViewModel;
              removed = true;
            }
          }
          if (obj.playerResponse && typeof obj.playerResponse === "object") {
            if (stripAds(obj.playerResponse)) removed = true;
          }
          return removed;
        };

        // 1. Intercept window.ytInitialPlayerResponse before YouTube's inline scripts set it
        let _ytInitialPlayerResponse;
        try {
          if ("ytInitialPlayerResponse" in window && window.ytInitialPlayerResponse) {
            stripAds(window.ytInitialPlayerResponse);
            _ytInitialPlayerResponse = window.ytInitialPlayerResponse;
          }
          Object.defineProperty(window, "ytInitialPlayerResponse", {
            configurable: true,
            get() {
              return _ytInitialPlayerResponse;
            },
            set(val) {
              stripAds(val);
              _ytInitialPlayerResponse = val;
            },
          });
        } catch {}

        // 2. Intercept JSON.parse for inline/XHR player responses
        const origJsonParse = JSON.parse;
        JSON.parse = function (...args) {
          const parsed = origJsonParse.apply(this, args);
          if (parsed && typeof parsed === "object") {
            if (
              "adPlacements" in parsed ||
              "playerAds" in parsed ||
              "adSlots" in parsed ||
              "playerResponse" in parsed ||
              "auxiliaryUi" in parsed ||
              "enforcementMessageViewModel" in parsed
            ) {
              stripAds(parsed);
            }
          }
          return parsed;
        };

        // 3. Intercept Response.prototype.json for fetch(/youtubei/v1/player)
        const origResponseJson = Response.prototype.json;
        Response.prototype.json = async function (...args) {
          const data = await origResponseJson.apply(this, args);
          try {
            if (data && typeof data === "object") {
              stripAds(data);
            }
          } catch {}
          return data;
        };

        // 4. Inject CSS at document-start to hide feed/sidebar/player ad containers and enforcement popup
        const injectStyle = () => {
          if (document.getElementById("kenku-yt-adblock-css")) return;
          const style = document.createElement("style");
          style.id = "kenku-yt-adblock-css";
          style.textContent = \\\`
            ytd-ad-slot-renderer,
            ytd-in-feed-ad-layout-renderer,
            ytd-banner-promo-renderer,
            ytd-player-legacy-desktop-watch-ads-renderer,
            ytd-promoted-sparkles-web-renderer,
            ytd-promoted-video-renderer,
            ytd-companion-slot-renderer,
            ytd-action-companion-ad-renderer,
            ytd-display-ad-renderer,
            ytd-enforcement-message-view-model,
            tp-yt-paper-dialog:has(ytd-enforcement-message-view-model),
            ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],
            ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
            #masthead-ad,
            #player-ads,
            .ytd-merch-shelf-renderer,
            .ytp-ad-module,
            .ytp-ad-overlay-container,
            .ytp-ad-message-container {
              display: none !important;
            }
          \\\`;
          (document.head || document.documentElement).appendChild(style);
        };

        if (document.documentElement) {
          injectStyle();
        } else {
          document.addEventListener("DOMContentLoaded", injectStyle, { once: true });
        }

        // 5. Fallback auto-skip for ads and auto-dismiss/resume for anti-adblock popup
        setInterval(() => {
          try {
            const video = document.querySelector("video.html5-main-video");

            const enforcement = document.querySelector("ytd-enforcement-message-view-model");
            if (enforcement) {
              const dismissBtn = enforcement.querySelector(
                "#dismiss-button, button[aria-label='Close'], button[aria-label='Fechar']"
              );
              if (dismissBtn) {
                dismissBtn.click();
              }
              const dialog = enforcement.closest("tp-yt-paper-dialog");
              if (dialog) {
                dialog.remove();
              } else {
                enforcement.remove();
              }
              document.querySelectorAll("tp-yt-iron-overlay-backdrop").forEach((b) => b.remove());
              if (video && video.paused) {
                video.play().catch(() => {});
              }
            }

            const player = document.querySelector(".html5-video-player");
            if (player && player.classList.contains("ad-showing") && video) {
              video.muted = true;
              if (Number.isFinite(video.duration) && video.duration > 0) {
                video.currentTime = video.duration;
              }
              const skipBtn = document.querySelector(
                ".ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, button[id^='skip-button']"
              );
              if (skipBtn) {
                skipBtn.click();
              }
            }
          } catch {}
        }, 250);
      })();
    \`, true);
  } catch {}
}
`;

export type AdblockStats = {
  enabled: boolean;
  count: number;
};

export function setAdblockerWindow(window: BrowserWindow | null): void {
  mainWin = window;
}

export function getAdblockStats(): AdblockStats {
  return {
    enabled: desiredEnabled,
    count: blockedCount,
  };
}

export function isAdblockerEnabled(): boolean {
  return desiredEnabled;
}

function broadcastStats(): void {
  if (!mainWin || mainWin.isDestroyed()) {
    return;
  }
  if (statsTimer) {
    return;
  }
  statsTimer = setTimeout(() => {
    statsTimer = null;
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send("ADBLOCK_STATS", getAdblockStats());
    }
  }, 150);
}

export function recordBlockedAd(amount = 1): void {
  blockedCount += amount;
  broadcastStats();
}

function getCachePath(): string {
  return path.join(app.getPath("userData"), "adblocker-adguard-v2.bin");
}

/** True when a request or page belongs to Kenku itself rather than a browser tab */
function isFromApp(url: string, webContentsId?: number): boolean {
  if (isAppURL(url)) {
    return true;
  }
  if (webContentsId === undefined) {
    return false;
  }
  const contents = webContents.fromId(webContentsId);
  return Boolean(contents && !contents.isDestroyed() && isAppURL(contents.getURL()));
}

/** Wire stats events and make the blocker skip Kenku's own pages */
function prepareBlocker(next: ElectronBlocker): ElectronBlocker {
  next.on("request-blocked", () => recordBlockedAd(1));
  next.on("request-redirected", () => recordBlockedAd(1));

  const onBeforeRequest = next.onBeforeRequest;
  next.onBeforeRequest = (details, callback) => {
    if (isFromApp(details.url, details.webContentsId)) {
      callback({});
    } else {
      onBeforeRequest(details, callback);
    }
  };

  const onHeadersReceived = next.onHeadersReceived;
  next.onHeadersReceived = (details, callback) => {
    if (isFromApp(details.url, details.webContentsId)) {
      callback({});
    } else {
      onHeadersReceived(details, callback);
    }
  };

  const onInjectCosmeticFilters = next.onInjectCosmeticFilters;
  next.onInjectCosmeticFilters = async (event, url, msg) => {
    if (isAppURL(url) || isAppURL(event.sender.getURL())) {
      return;
    }
    return onInjectCosmeticFilters(event, url, msg);
  };

  return next;
}

/** Fetch the latest lists and build a new engine, saving it to the cache */
async function buildBlocker(): Promise<ElectronBlocker> {
  let built: ElectronBlocker;
  try {
    built = await ElectronBlocker.fromLists(fetch, ADGUARD_AND_UBLOCK_LISTS, {
      enableCompression: true,
    });
  } catch (error) {
    console.warn("Failed to load AdGuard lists, falling back to prebuilt:", error);
    built = await ElectronBlocker.fromPrebuiltFull(fetch);
  }
  await fs.writeFile(getCachePath(), built.serialize());
  return prepareBlocker(built);
}

/** Replace the active engine, keeping blocking on if it was on */
function swapBlocker(next: ElectronBlocker): void {
  const defaultSession = session.defaultSession;
  if (blocker && blocker.isBlockingEnabled(defaultSession)) {
    blocker.disableBlockingInSession(defaultSession);
  }
  blocker = next;
  if (desiredEnabled) {
    blocker.enableBlockingInSession(defaultSession);
  }
}

/**
 * Rebuild the engine from the latest filter lists in the background.
 * On failure the current engine stays in use.
 */
export async function refreshAdblocker(): Promise<void> {
  if (refreshing) {
    return;
  }
  refreshing = true;
  try {
    swapBlocker(await buildBlocker());
  } catch (error) {
    console.warn("Failed to refresh adblock filter lists:", error);
  } finally {
    refreshing = false;
  }
}

/**
 * Initialize the ElectronBlocker using AdGuard & uBlock filter lists.
 * The compiled engine is cached on disk for fast startup and rebuilt in the
 * background once it is older than REFRESH_INTERVAL_MS, so lists stay current.
 * Falls back to prebuilt full lists if the lists can't be fetched.
 */
export async function initAdblocker(enabled = true): Promise<void> {
  desiredEnabled = enabled;

  let cacheAge = Infinity;
  try {
    const [buffer, stat] = await Promise.all([
      fs.readFile(getCachePath()),
      fs.stat(getCachePath()),
    ]);
    blocker = prepareBlocker(ElectronBlocker.deserialize(new Uint8Array(buffer)));
    cacheAge = Date.now() - stat.mtimeMs;
  } catch {
    // No cache yet, or it was written by an incompatible engine version
  }

  if (!blocker) {
    try {
      blocker = await buildBlocker();
      cacheAge = 0;
    } catch (error) {
      console.error("Failed to initialize adblocker:", error);
      return;
    }
  }

  try {
    ytPreloadPath = path.join(app.getPath("userData"), "yt-adblock-preload.js");
    await fs.writeFile(ytPreloadPath, YT_PRELOAD_SCRIPT, "utf8");
  } catch (err) {
    console.warn("Failed to write YouTube adblock preload:", err);
  }

  if (desiredEnabled) {
    enableAdblocker();
  } else {
    broadcastStats();
  }

  if (cacheAge > REFRESH_INTERVAL_MS) {
    void refreshAdblocker();
  }
}

/**
 * Enable adblocking on the default Electron session.
 */
export function enableAdblocker(): void {
  desiredEnabled = true;
  const defaultSession = session.defaultSession;
  if (blocker && !blocker.isBlockingEnabled(defaultSession)) {
    blocker.enableBlockingInSession(defaultSession);
  }
  if (ytPreloadPath && !ytPreloadId) {
    try {
      ytPreloadId = defaultSession.registerPreloadScript({
        type: "frame",
        filePath: ytPreloadPath,
      });
    } catch (err) {
      console.warn("Failed to register YouTube preload:", err);
    }
  }
  broadcastStats();
}

/**
 * Disable adblocking on the default Electron session.
 */
export function disableAdblocker(): void {
  desiredEnabled = false;
  const defaultSession = session.defaultSession;
  if (blocker && blocker.isBlockingEnabled(defaultSession)) {
    blocker.disableBlockingInSession(defaultSession);
  }
  if (ytPreloadId) {
    try {
      defaultSession.unregisterPreloadScript(ytPreloadId);
    } catch (err) {
      console.warn("Failed to unregister YouTube preload:", err);
    }
    ytPreloadId = null;
  }
  broadcastStats();
}

/**
 * Toggle adblocking on or off.
 */
export function setAdblockerEnabled(enabled: boolean): void {
  if (enabled) {
    enableAdblocker();
  } else {
    disableAdblocker();
  }
}
