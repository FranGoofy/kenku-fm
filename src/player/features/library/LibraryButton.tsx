import React, { useState } from "react";
import { useDispatch, useSelector } from "react-redux";

import LibraryMusic from "@mui/icons-material/LibraryMusicRounded";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { RootState } from "../../app/store";
import { setLibraryRoot } from "./librarySlice";

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Header button that opens the library folder settings */
export function LibraryButton() {
  const [open, setOpen] = useState(false);
  const root = useSelector((state: RootState) => state.library.root);
  return (
    <>
      <Tooltip title={root ? `Library folder: ${root}` : "Sync a library folder"}>
        <IconButton onClick={() => setOpen(true)}>
          <LibraryMusic color={root ? "primary" : undefined} />
        </IconButton>
      </Tooltip>
      <LibraryDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

type LibraryDialogProps = {
  open: boolean;
  onClose: () => void;
};

export function LibraryDialog({ open, onClose }: LibraryDialogProps) {
  const dispatch = useDispatch();
  const { root, status } = useSelector((state: RootState) => state.library);

  async function handleChoose() {
    const folder = await window.player.libraryChooseFolder(root ?? undefined);
    if (folder) {
      dispatch(setLibraryRoot(folder));
    }
  }

  let statusText = "";
  if (root && !status) {
    statusText = "Scanning…";
  } else if (root && status && !status.available) {
    statusText = "Folder not found. Kenku will keep checking for it.";
  } else if (root && status) {
    const time = new Date(status.scannedAt).toLocaleTimeString();
    const changes = [
      status.created && `${plural(status.created, "new playlist")}`,
      status.added && `${plural(status.added, "file")} added`,
      status.removed && `${plural(status.removed, "file")} removed`,
    ].filter(Boolean);
    statusText =
      `Watching ${plural(status.folders, "folder")} with ${plural(
        status.files,
        "file"
      )}. Last synced ${time}` +
      (changes.length ? ` (${changes.join(", ")}).` : ".");
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Library Folder</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ mb: 2 }}>
          Each subfolder of your library becomes a playlist, and folders with
          "soundboard" in the name become soundboards. Adding or removing files
          updates them automatically.
        </DialogContentText>
        <Stack spacing={1}>
          <Typography variant="body2" sx={{ wordBreak: "break-all" }}>
            {root ?? "No folder selected"}
          </Typography>
          {statusText && (
            <Typography variant="caption" color="text.secondary">
              {statusText}
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: "wrap", gap: 1 }}>
        {root && (
          <>
            <Button onClick={() => dispatch(setLibraryRoot(null))}>
              Stop Syncing
            </Button>
            <Button onClick={() => window.player.openFolder(root)}>
              Open Folder
            </Button>
            <Button onClick={() => window.player.libraryRescan()}>
              Sync Now
            </Button>
          </>
        )}
        <Button onClick={handleChoose}>
          {root ? "Change Folder…" : "Choose Folder…"}
        </Button>
        <Button onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}
