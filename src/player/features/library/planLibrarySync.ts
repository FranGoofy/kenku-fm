import { AnyAction } from "@reduxjs/toolkit";
import { LibraryFolder, LibraryScan } from "../../../types/library";
import {
  PlaylistsState,
  Track,
  addPlaylist,
  appendTracks,
  editPlaylist,
  editTrack,
  removeTrack,
} from "../playlists/playlistsSlice";
import {
  appendTracksToQueueIfNeeded,
  removeTrackFromQueue,
} from "../playlists/playlistPlaybackSlice";
import {
  Sound,
  SoundboardsState,
  addSoundboard,
  appendSounds,
  editSound,
  editSoundboard,
  removeSound,
} from "../soundboards/soundboardsSlice";
import { cleanFileName, encodeFilePath } from "../../../renderer/common/drop";

/**
 * Library sync rules:
 * - Each subfolder of the library root is a playlist, or a soundboard when its
 *   name contains "soundboard".
 * - Existing playlists/soundboards are linked to the folder their local files
 *   come from, keeping their title, background and track order.
 * - Files added to a folder are appended to the end, in name order.
 * - Tracks whose file was removed from the folder are removed.
 * - Tracks that aren't files inside the folder (web URLs, files elsewhere) are kept.
 * - Empty new folders don't create playlists until they contain audio.
 * - A renamed or moved folder keeps its playlist: when a linked folder
 *   disappears and a new folder holds the same files, the playlist follows it
 *   (its title follows too, unless it was renamed by hand).
 * - If a linked folder disappears for good, its playlist is kept and unlinked.
 */

export interface SyncContext {
  makeId: () => string;
  randomBackground: () => string;
}

export interface SyncSummary {
  created: number;
  linked: number;
  renamed: number;
  unlinked: number;
  added: number;
  removed: number;
}

export interface SyncPlan {
  actions: AnyAction[];
  summary: SyncSummary;
}

/** Normalize a filesystem path for comparison (slashes, case on Windows drives) */
export function pathKey(p: string): string {
  let s = p.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  // "/C:/x" -> "C:/x"
  s = s.replace(/^\/+(?=[A-Za-z]:)/, "");
  s = s.replace(/\/+$/, "");
  if (/^[A-Za-z]:/.test(s)) {
    s = s.toLowerCase();
  }
  return s;
}

/** Path key for a file:// URL, or null for any other URL */
export function urlToKey(url: string): string | null {
  if (typeof url !== "string" || !/^file:/i.test(url)) {
    return null;
  }
  try {
    return pathKey(decodeURIComponent(url.replace(/^file:\/*/i, "/")));
  } catch {
    return null;
  }
}

function isInside(key: string, folderKey: string) {
  return key.startsWith(folderKey + "/");
}

export function isSoundboardFolder(name: string) {
  return /soundboard/i.test(name);
}

type Kind = "playlist" | "soundboard";

interface Container {
  kind: Kind;
  id: string;
  title: string;
  folder?: string;
  itemIds: string[];
  urlOf: (id: string) => string | undefined;
}

function baseName(p: string) {
  return p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? p;
}

export function planLibrarySync(
  scan: LibraryScan,
  playlists: PlaylistsState,
  soundboards: SoundboardsState,
  ctx: SyncContext
): SyncPlan {
  const actions: AnyAction[] = [];
  const summary: SyncSummary = {
    created: 0,
    linked: 0,
    renamed: 0,
    unlinked: 0,
    added: 0,
    removed: 0,
  };
  if (!scan.available) {
    return { actions, summary };
  }

  const containers: Container[] = [
    ...playlists.playlists.allIds.map((id) => ({
      kind: "playlist" as Kind,
      id,
      title: playlists.playlists.byId[id].title,
      folder: playlists.playlists.byId[id].folder,
      itemIds: playlists.playlists.byId[id].tracks,
      urlOf: (trackId: string) => playlists.tracks[trackId]?.url,
    })),
    ...soundboards.soundboards.allIds.map((id) => ({
      kind: "soundboard" as Kind,
      id,
      title: soundboards.soundboards.byId[id].title,
      folder: soundboards.soundboards.byId[id].folder,
      itemIds: soundboards.soundboards.byId[id].sounds,
      urlOf: (soundId: string) => soundboards.sounds[soundId]?.url,
    })),
  ];

  const byFolderKey = new Map<string, Container>();
  for (const c of containers) {
    if (c.folder) {
      byFolderKey.set(pathKey(c.folder), c);
    }
  }
  const used = new Set<string>();
  /** URLs rewritten earlier in this plan (folder renames) */
  const urlOverride = new Map<string, string>();
  const urlFor = (c: Container, itemId: string) =>
    urlOverride.get(itemId) ?? c.urlOf(itemId) ?? "";

  const link = (c: Container, folder: string | undefined) => {
    actions.push(
      c.kind === "playlist"
        ? editPlaylist({ id: c.id, folder })
        : editSoundboard({ id: c.id, folder })
    );
    c.folder = folder;
  };

  /** Unlinked playlist/soundboard whose local files mostly come from this folder */
  const findExisting = (folderKey: string): Container | undefined => {
    let best: Container | undefined;
    let bestInside = 0;
    for (const c of containers) {
      if (c.folder || used.has(c.id)) {
        continue;
      }
      let inside = 0;
      let files = 0;
      for (const itemId of c.itemIds) {
        const key = urlToKey(urlFor(c, itemId));
        if (key === null) continue;
        files += 1;
        if (isInside(key, folderKey)) inside += 1;
      }
      if (inside > 0 && inside * 2 >= files && inside > bestInside) {
        best = c;
        bestInside = inside;
      }
    }
    return best;
  };

  const create = (folder: LibraryFolder): Container => {
    const id = ctx.makeId();
    const kind: Kind = isSoundboardFolder(folder.name) ? "soundboard" : "playlist";
    const base = {
      id,
      title: folder.name,
      background: ctx.randomBackground(),
      folder: folder.path,
    };
    actions.push(
      kind === "playlist"
        ? addPlaylist({ ...base, tracks: [] })
        : addSoundboard({ ...base, sounds: [] })
    );
    summary.created += 1;
    return {
      kind,
      id,
      title: folder.name,
      folder: folder.path,
      itemIds: [],
      urlOf: () => undefined,
    };
  };

  const rootKey = pathKey(scan.root);
  const scanned = new Set(scan.folders.map((f) => pathKey(f.path)));
  /** Linked to a folder inside this library that no longer exists */
  const isMissing = (c: Container) =>
    Boolean(c.folder) &&
    isInside(pathKey(c.folder), rootKey) &&
    !scanned.has(pathKey(c.folder));

  /**
   * A playlist whose folder disappeared and whose files now live in this
   * folder under the same relative paths (the folder was renamed or moved).
   */
  const findRenamed = (folder: LibraryFolder) => {
    const folderKey = pathKey(folder.path);
    const newByRel = new Map<string, string>();
    for (const f of folder.files) {
      newByRel.set(pathKey(f.path).slice(folderKey.length + 1), f.path);
    }
    let best:
      | { c: Container; matches: Map<string, string>; stale: string[] }
      | undefined;
    for (const c of containers) {
      if (used.has(c.id) || !isMissing(c)) {
        continue;
      }
      const oldKey = pathKey(c.folder);
      const matches = new Map<string, string>();
      const stale: string[] = [];
      for (const itemId of c.itemIds) {
        const key = urlToKey(urlFor(c, itemId));
        if (key === null || !isInside(key, oldKey)) continue;
        const newPath = newByRel.get(key.slice(oldKey.length + 1));
        if (newPath) matches.set(itemId, newPath);
        else stale.push(itemId);
      }
      const total = matches.size + stale.length;
      if (
        matches.size > 0 &&
        matches.size * 2 >= total &&
        (!best || matches.size > best.matches.size)
      ) {
        best = { c, matches, stale };
      }
    }
    return best;
  };

  const removeItem = (c: Container, itemId: string) => {
    if (c.kind === "playlist") {
      actions.push(removeTrackFromQueue({ trackId: itemId, playlistId: c.id }));
      actions.push(removeTrack({ trackId: itemId, playlistId: c.id }));
    } else {
      actions.push(removeSound({ soundId: itemId, soundboardId: c.id }));
    }
    summary.removed += 1;
  };

  /** Point a playlist at its folder's new location, keeping its tracks */
  const moveTo = (
    renamed: NonNullable<ReturnType<typeof findRenamed>>,
    folder: LibraryFolder
  ) => {
    const { c, matches, stale } = renamed;
    const oldName = baseName(c.folder);
    if (c.title.trim() === oldName.trim()) {
      actions.push(
        c.kind === "playlist"
          ? editPlaylist({ id: c.id, title: folder.name })
          : editSoundboard({ id: c.id, title: folder.name })
      );
    }
    link(c, folder.path);
    for (const [itemId, newPath] of matches) {
      const url = encodeFilePath(newPath);
      urlOverride.set(itemId, url);
      actions.push(
        c.kind === "playlist"
          ? editTrack({ id: itemId, url })
          : editSound({ id: itemId, url })
      );
    }
    for (const itemId of stale) {
      removeItem(c, itemId);
    }
    summary.renamed += 1;
  };

  // Pass 1: folders that are already linked, or that existing playlists' files come from
  const matched = new Map<LibraryFolder, Container>();
  for (const folder of scan.folders) {
    const folderKey = pathKey(folder.path);
    let c = byFolderKey.get(folderKey);
    if (!c) {
      c = findExisting(folderKey);
      if (c) {
        link(c, folder.path);
        summary.linked += 1;
      }
    }
    if (c) {
      matched.set(folder, c);
      used.add(c.id);
    }
  }

  // Pass 2: renamed folders, then brand new ones
  for (const folder of scan.folders) {
    if (matched.has(folder)) {
      continue;
    }
    const renamed = findRenamed(folder);
    let c: Container | undefined;
    if (renamed) {
      moveTo(renamed, folder);
      c = renamed.c;
    } else if (folder.files.length > 0) {
      c = create(folder);
    }
    if (c) {
      matched.set(folder, c);
      used.add(c.id);
    }
  }

  // Reconcile each folder's files with its playlist
  for (const [folder, c] of matched) {
    const folderKey = pathKey(folder.path);

    // Remove items whose file is gone from the folder
    const present = new Set(folder.files.map((f) => pathKey(f.path)));
    const existing = new Set<string>();
    for (const itemId of c.itemIds) {
      const key = urlToKey(urlFor(c, itemId));
      if (key === null || !isInside(key, folderKey)) {
        continue;
      }
      if (present.has(key)) {
        existing.add(key);
      } else {
        removeItem(c, itemId);
      }
    }

    // Append new files in name order
    const newFiles = folder.files.filter((f) => !existing.has(pathKey(f.path)));
    if (newFiles.length > 0) {
      const base = newFiles.map((f) => ({
        id: ctx.makeId(),
        url: encodeFilePath(f.path),
        title: cleanFileName(f.name),
      }));
      if (c.kind === "playlist") {
        const tracks: Track[] = base;
        actions.push(appendTracks({ tracks, playlistId: c.id }));
        actions.push(
          appendTracksToQueueIfNeeded({
            playlistId: c.id,
            trackIds: tracks.map((t) => t.id),
          })
        );
      } else {
        const sounds: Sound[] = base.map((s) => ({
          ...s,
          loop: false,
          volume: 1,
          fadeIn: 100,
          fadeOut: 100,
        }));
        actions.push(appendSounds({ sounds, soundboardId: c.id }));
      }
      summary.added += newFiles.length;
    }
  }

  // Unlink playlists whose folder inside this library no longer exists
  for (const c of containers) {
    if (!used.has(c.id) && isMissing(c)) {
      link(c, undefined);
      summary.unlinked += 1;
    }
  }

  return { actions, summary };
}
