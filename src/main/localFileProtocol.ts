import { protocol } from "electron";
import fs from "fs";
import path from "path";
import { Readable } from "stream";
import { LOCAL_FILE_HOST, LOCAL_FILE_SCHEME } from "../localFileScheme";

const MIME_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".webm": "audio/webm",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".aac": "audio/aac",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

/** Must be called before the app's `ready` event. */
export function registerLocalFileScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: LOCAL_FILE_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
}

function fileStream(filePath: string, start: number, end: number) {
  return Readable.toWeb(
    fs.createReadStream(filePath, { start, end })
  ) as unknown as ReadableStream;
}

/**
 * Serves `kenku-file://local/<absolute path>` from disk.
 * Only audio and image file types are served, with HTTP range support so
 * long tracks can seek. CORS is only granted to `allowedOrigins`
 * (the app's own dev server), so other pages can't read file contents.
 */
export function handleLocalFileScheme(allowedOrigins: string[]) {
  protocol.handle(LOCAL_FILE_SCHEME, async (request) => {
    const url = new URL(request.url);
    if (url.hostname !== LOCAL_FILE_HOST) {
      return new Response("Not found", { status: 404 });
    }

    let filePath = decodeURIComponent(url.pathname);
    if (process.platform === "win32") {
      // "/C:/Users/..." -> "C:/Users/..."
      filePath = filePath.replace(/^\/+/, "");
    }
    filePath = path.normalize(filePath);

    const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()];
    if (!contentType) {
      return new Response("Unsupported file type", { status: 403 });
    }

    let size: number;
    try {
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile()) {
        return new Response("Not found", { status: 404 });
      }
      size = stat.size;
    } catch {
      return new Response("Not found", { status: 404 });
    }

    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
    };
    const origin = request.headers.get("origin");
    if (origin && allowedOrigins.includes(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Vary"] = "Origin";
    }

    if (size === 0) {
      return new Response("", {
        status: 200,
        headers: { ...headers, "Content-Length": "0" },
      });
    }

    const range = request.headers.get("range");
    const match = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match && (match[1] !== "" || match[2] !== "")) {
      let start: number;
      let end: number;
      if (match[1] === "") {
        // Suffix range: last N bytes
        start = Math.max(0, size - Number(match[2]));
        end = size - 1;
      } else {
        start = Number(match[1]);
        end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
      }
      if (start >= size || start > end) {
        return new Response("Range not satisfiable", {
          status: 416,
          headers: { ...headers, "Content-Range": `bytes */${size}` },
        });
      }
      return new Response(fileStream(filePath, start, end), {
        status: 206,
        headers: {
          ...headers,
          "Content-Range": `bytes ${start}-${end}/${size}`,
          "Content-Length": String(end - start + 1),
        },
      });
    }

    return new Response(fileStream(filePath, 0, size - 1), {
      status: 200,
      headers: { ...headers, "Content-Length": String(size) },
    });
  });
}
