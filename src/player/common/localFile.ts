import { LOCAL_FILE_HOST, LOCAL_FILE_SCHEME } from "../../localFileScheme";

/**
 * Returns a URL the player can load for `url`.
 *
 * Tracks and images dropped from disk are stored as file:// URLs. Pages served
 * from file:// (packaged builds) can load them as-is, but the dev server serves
 * the player over http://, which Chromium blocks from reading file:// URLs. In
 * that case rewrite to the kenku-file:// scheme served by the main process.
 * Stored URLs are never changed, so saved data stays compatible.
 */
export function toPlayableURL(url: string): string {
  if (
    typeof url !== "string" ||
    !url.toLowerCase().startsWith("file://") ||
    window.location.protocol === "file:"
  ) {
    return url;
  }
  // file://C:/a.mp3, file:///C:/a.mp3 and file:///home/a.mp3 -> "/C:/a.mp3" etc.
  let filePath = url.slice("file://".length);
  if (!filePath.startsWith("/")) {
    filePath = `/${filePath}`;
  }
  return `${LOCAL_FILE_SCHEME}://${LOCAL_FILE_HOST}${filePath}`;
}
