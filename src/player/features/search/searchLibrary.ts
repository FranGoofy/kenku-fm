import { Playlist, PlaylistsState, Track } from "../playlists/playlistsSlice";
import {
  Sound,
  Soundboard,
  SoundboardsState,
} from "../soundboards/soundboardsSlice";

/**
 * Lowercase, strip accents and turn punctuation into spaces.
 * NFKD also maps full-width punctuation (e.g. "：" "｜") to ASCII first.
 */
export function normalize(text: string): string {
  return (text || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[\s!-\/:-@\[-`{-~ -⁯　-〿]+/g, " ")
    .trim();
}

/**
 * Score how well `title` matches the query words (0 = no match).
 * Every word must appear; titles starting with the query rank highest,
 * then titles with a word starting with the first query word.
 */
export function scoreMatch(
  title: string,
  query: string,
  words: string[],
): number {
  const text = normalize(title);
  if (!words.every((word) => text.includes(word))) {
    return 0;
  }
  if (text.startsWith(query)) {
    return 3;
  }
  if (` ${text}`.includes(` ${words[0]}`)) {
    return 2;
  }
  return 1;
}

export interface TrackResult {
  track: Track;
  playlist: Playlist;
}

export interface SoundResult {
  sound: Sound;
  soundboard: Soundboard;
}

export interface SearchResults {
  playlists: Playlist[];
  soundboards: Soundboard[];
  tracks: TrackResult[];
  sounds: SoundResult[];
}

function rank<T>(
  items: T[],
  title: (item: T) => string,
  query: string,
  words: string[],
) {
  return items
    .map((item) => ({ item, score: scoreMatch(title(item), query, words) }))
    .filter((r) => r.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        title(a.item).length - title(b.item).length ||
        title(a.item).localeCompare(title(b.item)),
    )
    .map((r) => r.item);
}

/** Search playlists, soundboards, tracks and sounds by name */
export function searchLibrary(
  rawQuery: string,
  playlists: PlaylistsState,
  soundboards: SoundboardsState,
): SearchResults {
  const query = normalize(rawQuery);
  const words = query.split(" ").filter(Boolean);
  if (words.length === 0) {
    return { playlists: [], soundboards: [], tracks: [], sounds: [] };
  }

  const allPlaylists = playlists.playlists.allIds
    .map((id) => playlists.playlists.byId[id])
    .filter(Boolean);
  const allSoundboards = soundboards.soundboards.allIds
    .map((id) => soundboards.soundboards.byId[id])
    .filter(Boolean);

  const tracks: TrackResult[] = [];
  for (const playlist of allPlaylists) {
    for (const id of playlist.tracks) {
      const track = playlists.tracks[id];
      if (track) tracks.push({ track, playlist });
    }
  }
  const sounds: SoundResult[] = [];
  for (const soundboard of allSoundboards) {
    for (const id of soundboard.sounds) {
      const sound = soundboards.sounds[id];
      if (sound) sounds.push({ sound, soundboard });
    }
  }

  return {
    playlists: rank(allPlaylists, (p) => p.title, query, words),
    soundboards: rank(allSoundboards, (s) => s.title, query, words),
    tracks: rank(tracks, (t) => t.track.title, query, words),
    sounds: rank(sounds, (s) => s.sound.title, query, words),
  };
}
