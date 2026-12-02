import { useEffect } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import { v4 as uuid } from "uuid";

import { RootState } from "../../app/store";
import { LibraryScan } from "../../../types/library";
import { getRandomBackground } from "../../backgrounds";
import { setLibraryStatus } from "./librarySlice";
import { planLibrarySync } from "./planLibrarySync";

/**
 * Keeps playlists and soundboards in sync with the library folder.
 * The main process watches the folder and sends a fresh scan on every change.
 */
export function LibrarySync(): null {
  const root = useSelector((state: RootState) => state.library.root);
  const store = useStore<RootState>();
  const dispatch = useDispatch();

  useEffect(() => {
    function handleScan(args: [LibraryScan]) {
      const [scan] = args;
      const state = store.getState();
      // Ignore scans for a folder that's no longer the library
      if (!scan || scan.root !== state.library.root) {
        return;
      }
      const { actions, summary } = planLibrarySync(
        scan,
        state.playlists,
        state.soundboards,
        { makeId: uuid, randomBackground: getRandomBackground }
      );
      for (const action of actions) {
        dispatch(action);
      }
      // Keep showing the last real changes when a scan finds nothing new
      const previous = state.library.status;
      const changed = summary.added + summary.removed + summary.created > 0;
      dispatch(
        setLibraryStatus({
          available: scan.available,
          folders: scan.folders.length,
          files: scan.folders.reduce((n, f) => n + f.files.length, 0),
          scannedAt: scan.scannedAt,
          added: changed || !previous ? summary.added : previous.added,
          removed: changed || !previous ? summary.removed : previous.removed,
          created: changed || !previous ? summary.created : previous.created,
        })
      );
    }

    window.player.on("PLAYER_LIBRARY_SCAN", handleScan);
    return () => {
      window.player.removeAllListeners("PLAYER_LIBRARY_SCAN");
    };
  }, [store, dispatch]);

  useEffect(() => {
    window.player.libraryWatch(root);
  }, [root]);

  return null;
}
