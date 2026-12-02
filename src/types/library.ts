/** An audio file found in a library folder */
export interface LibraryFile {
  /** Absolute path on disk */
  path: string;
  /** File name including extension */
  name: string;
}

/** A direct subfolder of the library root; becomes a playlist or soundboard */
export interface LibraryFolder {
  /** Absolute path on disk */
  path: string;
  /** Folder name */
  name: string;
  /** Audio files in this folder and its subfolders, sorted by path */
  files: LibraryFile[];
}

/** Result of scanning the library root folder */
export interface LibraryScan {
  root: string;
  /** False when the root folder is missing or unreadable (e.g. drive unplugged) */
  available: boolean;
  folders: LibraryFolder[];
  /** Time of the scan in ms since epoch */
  scannedAt: number;
}
