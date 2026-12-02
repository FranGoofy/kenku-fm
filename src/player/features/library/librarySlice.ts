import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface LibraryStatus {
  /** False when the folder is missing or unreadable */
  available: boolean;
  folders: number;
  files: number;
  scannedAt: number;
  /** Changes made by the most recent sync */
  added: number;
  removed: number;
  created: number;
}

export interface LibraryState {
  /** Library root folder; each subfolder is synced as a playlist or soundboard */
  root: string | null;
  status: LibraryStatus | null;
}

const initialState: LibraryState = {
  root: null,
  status: null,
};

export const librarySlice = createSlice({
  name: "library",
  initialState,
  reducers: {
    setLibraryRoot: (state, action: PayloadAction<string | null>) => {
      state.root = action.payload;
      state.status = null;
    },
    setLibraryStatus: (state, action: PayloadAction<LibraryStatus>) => {
      state.status = action.payload;
    },
  },
});

export const { setLibraryRoot, setLibraryStatus } = librarySlice.actions;

export default librarySlice.reducer;
