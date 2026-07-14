// ─── Formatting helpers ────────────────────────────────────────────────────

/** Format seconds as M:SS */
export const fmtDuration = (s: number): string =>
  `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;

/** Format seconds as MM:SS (zero-padded) */
export const fmt = (s: number): string =>
  `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;

/** Format a timestamp to locale time string */
export const fmtTs = (ts: number): string =>
  new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

/** Calculate cache hit rate percentage */
export const hitRate = (hits: number, misses: number): number => {
  const total = hits + misses;
  return total === 0 ? 0 : Math.round((hits / total) * 100);
};

/** Calculate a clamped percentage */
export const pct = (a: number, b: number): number =>
  b === 0 ? 0 : Math.min(100, Math.round((a / b) * 100));

/** Compute playback progress fraction from an audio element */
export const getPlaybackFraction = (
  currentTime: number,
  duration: number
): number => (duration > 0 ? currentTime / duration : 0);

/** Downsample an AudioBuffer's first channel into amplitude bars for waveform display */
export const computeWaveform = (
  audioBuffer: AudioBuffer,
  bars: number = 80
): number[] => {
  const channel = audioBuffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channel.length / bars));
  const raw = Array.from({ length: bars }, (_, i) => {
    const start = i * blockSize;
    let peak = 0;
    for (let j = 0; j < blockSize; j++) {
      peak = Math.max(peak, Math.abs(channel[start + j] ?? 0));
    }
    return peak;
  });
  const maxVal = Math.max(...raw, 1e-6);
  return raw.map((v) => v / maxVal);
};

/** Generate a short unique ID (for log entries, etc.) */
export const uid = (): string => Math.random().toString(36).slice(2);

/** Compute remaining seconds until an expiry timestamp */
export const remainingSeconds = (expiresAt: number): number =>
  expiresAt ? Math.max(0, Math.round((expiresAt - Date.now()) / 1000)) : 0;