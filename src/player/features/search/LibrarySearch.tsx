import React, { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";

import Clear from "@mui/icons-material/ClearRounded";
import PlayArrow from "@mui/icons-material/PlayArrowRounded";
import SearchIcon from "@mui/icons-material/SearchRounded";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import ListSubheader from "@mui/material/ListSubheader";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { RootState } from "../../app/store";
import { startQueue } from "../playlists/playlistPlaybackSlice";
import { Track } from "../playlists/playlistsSlice";
import { Sound } from "../soundboards/soundboardsSlice";
import { searchLibrary } from "./searchLibrary";

/** How many tracks/sounds to show before "Show more" */
const PAGE = 25;
/** How many playlists/soundboards to show */
const MAX_GROUPS = 8;

const ellipsis = {
  ".MuiListItemText-primary, .MuiListItemText-secondary": {
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
};

type LibrarySearchProps = {
  query: string;
  onQueryChange: (query: string) => void;
  onPlayTrack: (track: Track) => void;
  onPlaySound: (sound: Sound) => void;
};

/** Search box that finds tracks, sounds, playlists and soundboards by name */
export function LibrarySearch({
  query,
  onQueryChange,
  onPlayTrack,
  onPlaySound,
}: LibrarySearchProps) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const playlists = useSelector((state: RootState) => state.playlists);
  const soundboards = useSelector((state: RootState) => state.soundboards);
  const inputRef = useRef<HTMLInputElement>(null);
  const [trackLimit, setTrackLimit] = useState(PAGE);
  const [soundLimit, setSoundLimit] = useState(PAGE);

  const results = useMemo(
    () => searchLibrary(query, playlists, soundboards),
    [query, playlists, soundboards],
  );
  const searching = query.trim().length > 0;
  const total =
    results.playlists.length +
    results.soundboards.length +
    results.tracks.length +
    results.sounds.length;

  useEffect(() => {
    setTrackLimit(PAGE);
    setSoundLimit(PAGE);
  }, [query]);

  // Ctrl+F or "/" focuses the search box
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      const ctrlF =
        (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f";
      if (ctrlF || (event.key === "/" && !typing)) {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function playTrack(trackId: string, playlistId: string) {
    const playlist = playlists.playlists.byId[playlistId];
    const track = playlists.tracks[trackId];
    if (playlist && track) {
      // Queue the whole playlist so next/previous keep working
      dispatch(
        startQueue({ tracks: [...playlist.tracks], trackId, playlistId }),
      );
      onPlayTrack(track);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      onQueryChange("");
    } else if (event.key === "Enter") {
      // Play the best match
      if (results.tracks[0]) {
        playTrack(results.tracks[0].track.id, results.tracks[0].playlist.id);
      } else if (results.sounds[0]) {
        onPlaySound(results.sounds[0].sound);
      }
    }
  }

  const playButton = (label: string, onClick: () => void) => (
    <Tooltip title={label}>
      <IconButton
        edge="end"
        aria-label={label}
        onClick={(event) => {
          event.stopPropagation();
          onClick();
        }}
      >
        <PlayArrow />
      </IconButton>
    </Tooltip>
  );

  return (
    <Card>
      <TextField
        inputRef={inputRef}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Search tracks, sounds and playlists (Ctrl+F)"
        fullWidth
        variant="standard"
        autoComplete="off"
        inputProps={{ "aria-label": "Search your music" }}
        InputProps={{
          disableUnderline: true,
          sx: { px: 2, py: 1.5 },
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon />
            </InputAdornment>
          ),
          endAdornment: searching ? (
            <InputAdornment position="end">
              <IconButton
                aria-label="Clear search"
                onClick={() => {
                  onQueryChange("");
                  inputRef.current?.focus();
                }}
              >
                <Clear />
              </IconButton>
            </InputAdornment>
          ) : undefined,
        }}
      />
      {searching && total === 0 && (
        <Typography color="text.secondary" sx={{ px: 3, pb: 2 }}>
          No matches for "{query.trim()}"
        </Typography>
      )}
      {searching && total > 0 && (
        <List dense disablePadding sx={{ pb: 1 }}>
          {results.tracks.length > 0 && (
            <>
              <ListSubheader disableSticky sx={{ bgcolor: "transparent" }}>
                Tracks ({results.tracks.length})
              </ListSubheader>
              {results.tracks
                .slice(0, trackLimit)
                .map(({ track, playlist }) => (
                  <ListItem
                    key={track.id}
                    disablePadding
                    secondaryAction={playButton(`Play ${track.title}`, () =>
                      playTrack(track.id, playlist.id),
                    )}
                  >
                    <ListItemButton
                      onClick={() =>
                        navigate(`/playlists/${playlist.id}`, {
                          state: { highlight: track.id },
                        })
                      }
                    >
                      <ListItemText
                        primary={track.title}
                        secondary={playlist.title}
                        sx={ellipsis}
                      />
                    </ListItemButton>
                  </ListItem>
                ))}
              {results.tracks.length > trackLimit && (
                <Button
                  size="small"
                  sx={{ ml: 2 }}
                  onClick={() => setTrackLimit((n) => n + PAGE)}
                >
                  Show more tracks ({results.tracks.length - trackLimit} left)
                </Button>
              )}
            </>
          )}
          {results.sounds.length > 0 && (
            <>
              <ListSubheader disableSticky sx={{ bgcolor: "transparent" }}>
                Sounds ({results.sounds.length})
              </ListSubheader>
              {results.sounds
                .slice(0, soundLimit)
                .map(({ sound, soundboard }) => (
                  <ListItem
                    key={sound.id}
                    disablePadding
                    secondaryAction={playButton(`Play ${sound.title}`, () =>
                      onPlaySound(sound),
                    )}
                  >
                    <ListItemButton
                      onClick={() =>
                        navigate(`/soundboards/${soundboard.id}`, {
                          state: { highlight: sound.id },
                        })
                      }
                    >
                      <ListItemText
                        primary={sound.title}
                        secondary={soundboard.title}
                        sx={ellipsis}
                      />
                    </ListItemButton>
                  </ListItem>
                ))}
              {results.sounds.length > soundLimit && (
                <Button
                  size="small"
                  sx={{ ml: 2 }}
                  onClick={() => setSoundLimit((n) => n + PAGE)}
                >
                  Show more sounds ({results.sounds.length - soundLimit} left)
                </Button>
              )}
            </>
          )}
          {results.playlists.length > 0 && (
            <>
              <ListSubheader disableSticky sx={{ bgcolor: "transparent" }}>
                Playlists
              </ListSubheader>
              {results.playlists.slice(0, MAX_GROUPS).map((playlist) => (
                <ListItem key={playlist.id} disablePadding>
                  <ListItemButton
                    onClick={() => navigate(`/playlists/${playlist.id}`)}
                  >
                    <ListItemText
                      primary={playlist.title}
                      secondary={`${playlist.tracks.length} tracks`}
                      sx={ellipsis}
                    />
                  </ListItemButton>
                </ListItem>
              ))}
            </>
          )}
          {results.soundboards.length > 0 && (
            <>
              <ListSubheader disableSticky sx={{ bgcolor: "transparent" }}>
                Soundboards
              </ListSubheader>
              {results.soundboards.slice(0, MAX_GROUPS).map((soundboard) => (
                <ListItem key={soundboard.id} disablePadding>
                  <ListItemButton
                    onClick={() => navigate(`/soundboards/${soundboard.id}`)}
                  >
                    <ListItemText
                      primary={soundboard.title}
                      secondary={`${soundboard.sounds.length} sounds`}
                      sx={ellipsis}
                    />
                  </ListItemButton>
                </ListItem>
              ))}
            </>
          )}
        </List>
      )}
    </Card>
  );
}
