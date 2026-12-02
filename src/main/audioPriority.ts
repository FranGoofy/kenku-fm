import os from "os";
import { app, webContents } from "electron";

/**
 * Raise the OS scheduling priority of the processes that carry audio.
 *
 * Audio reaches Discord through a chain of processes: the tab playing the
 * sound, the hidden audio capture window that mixes the tabs, Chromium's audio
 * service, and the main process, which Opus-encodes the mix and sends a packet
 * every 20ms. At normal priority any busy app on the machine can delay that
 * chain, which listeners hear as slowdowns and small skips.
 *
 * - High: main process, audio capture window, audio service (light, time-critical)
 * - Above normal: tabs that are currently playing sound (they may also decode
 *   video, so they don't get high priority)
 *
 * Chromium adjusts process priorities itself as windows are shown and hidden,
 * so the priorities are re-applied periodically. Windows only: raising priority
 * on macOS and Linux requires elevated permissions.
 */

const REAPPLY_INTERVAL_MS = 5000;
const AUDIO_SERVICE = "audio.mojom.AudioService";

function setPriority(pid: number, priority: number) {
  try {
    if (os.getPriority(pid) !== priority) {
      os.setPriority(pid, priority);
    }
  } catch {
    // The process exited or can't be changed; skip it
  }
}

/** Start boosting audio process priorities. Returns a function to stop. */
export function startAudioPriorityBoost(): () => void {
  if (process.platform !== "win32") {
    return () => {};
  }

  const { PRIORITY_HIGH, PRIORITY_ABOVE_NORMAL } = os.constants.priority;

  const apply = () => {
    setPriority(process.pid, PRIORITY_HIGH);

    for (const metric of app.getAppMetrics()) {
      if (metric.type === "Utility" && metric.serviceName === AUDIO_SERVICE) {
        setPriority(metric.pid, PRIORITY_HIGH);
      }
    }

    for (const contents of webContents.getAllWebContents()) {
      if (contents.isDestroyed()) {
        continue;
      }
      const pid = contents.getOSProcessId();
      if (!pid) {
        continue;
      }
      if (contents.getURL().includes("audio_capture_window")) {
        setPriority(pid, PRIORITY_HIGH);
      } else if (contents.isCurrentlyAudible()) {
        setPriority(pid, PRIORITY_ABOVE_NORMAL);
      }
    }
  };

  apply();
  const timer = setInterval(apply, REAPPLY_INTERVAL_MS);
  return () => clearInterval(timer);
}
