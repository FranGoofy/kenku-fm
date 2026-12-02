/**
 * Custom scheme used to play local audio / show local images when the player
 * is served over http:// (the webpack dev server), because Chromium refuses to
 * load file:// resources from an http:// page.
 *
 * Shared by the main process (which serves it) and the player renderer
 * (which rewrites file:// URLs to it).
 */
export const LOCAL_FILE_SCHEME = "kenku-file";
export const LOCAL_FILE_HOST = "local";
