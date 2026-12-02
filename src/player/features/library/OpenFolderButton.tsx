import React, { useState } from "react";
import FolderOpen from "@mui/icons-material/FolderOpenRounded";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";

import { urlToKey } from "./planLibrarySync";

/** Convert a normalized path key back to a native path */
function toNativePath(key: string): string {
  return /^[a-z]:/i.test(key) ? key.replace(/\//g, "\\") : key;
}

/**
 * Folder for a playlist or soundboard: its linked library folder, or else the
 * folder most of its local files are in. Returns null when it has no local files.
 */
export function getContainerFolder(
  folder: string | undefined,
  urls: string[]
): string | null {
  if (folder) {
    return folder;
  }
  const counts = new Map<string, number>();
  for (const url of urls) {
    const key = urlToKey(url);
    if (!key || !key.includes("/")) continue;
    const dir = key.slice(0, key.lastIndexOf("/"));
    counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [dir, count] of counts) {
    if (count > bestCount) {
      best = dir;
      bestCount = count;
    }
  }
  return best ? toNativePath(best) : null;
}

type OpenFolderButtonProps = {
  folder: string | null;
};

/** Opens a folder in Windows File Explorer (or the system file manager) */
export function OpenFolderButton({ folder }: OpenFolderButtonProps) {
  const [error, setError] = useState("");

  async function handleClick() {
    if (!folder) {
      return;
    }
    setError(await window.player.openFolder(folder));
  }

  const title = !folder
    ? "No local files to open"
    : error
    ? `Can't open folder: ${error}`
    : "Open folder in File Explorer";

  return (
    <Tooltip title={title} onClose={() => setError("")}>
      <span>
        <IconButton onClick={handleClick} disabled={!folder}>
          <FolderOpen />
        </IconButton>
      </span>
    </Tooltip>
  );
}
