// Playback supervision, kept free of Playwright so it can be tested.

// Runs inside the LinkedIn page. Returns player facts only: no URLs, cookies or tokens.
export function samplePlayer() {
  const video = document.querySelector('video');
  if (!video) return null;
  window.hiecPlay = true;
  video.muted = true;
  video.playbackRate = 2;
  if (video.paused && !video.ended)
    video.play().then(() => { window.hiecPlayError = null; }, (error) => { window.hiecPlayError = error.name; });
  const round = (value) => (Number.isFinite(value) ? Math.round(value * 10) / 10 : null);
  const ranges = video.buffered;
  return {
    currentTime: round(video.currentTime),
    duration: round(video.duration),
    bufferedAhead: ranges.length ? round(ranges.end(ranges.length - 1) - video.currentTime) : 0,
    paused: video.paused,
    ended: video.ended,
    readyState: video.readyState,
    networkState: video.networkState,
    error: video.error ? video.error.code : null,
    playError: window.hiecPlayError || null,
    visibility: document.visibilityState,
    online: navigator.onLine
  };
}

export class StallError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StallError';
  }
}

// Waits for a lesson to end. A stalled player is reloaded (LinkedIn resumes its own saved position; nothing is
// seeked) a limited number of times. Returning does not mean viewed: the caller checks LinkedIn's marker.
export async function monitorPlayback({ sample, reload, onStall, stallMs = 45000, maxRecoveries = 2,
  timeoutMs = 90 * 60_000, pollMs = 5000, now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  const startedAt = now();
  let lastProgress = startedAt;
  let previousTime = null;
  let last = null;
  let recoveries = 0;
  while (now() - startedAt < timeoutMs) {
    const data = await sample();
    if (data?.advanced) return 'advanced';
    if (data?.ended) return 'ended';
    if (data) {
      last = data;
      if (previousTime === null) previousTime = data.currentTime;
      else if (Math.abs(data.currentTime - previousTime) > 0.3) {
        previousTime = data.currentTime;
        lastProgress = now();
      }
    }
    if (now() - lastProgress >= stallMs) {
      if (data && data.duration && data.duration - data.currentTime < 1.5) return 'near_end';
      onStall({ recoveries, player: data || last, videoMissing: !data });
      if (recoveries >= maxRecoveries) throw new StallError('Video stalled after ' + recoveries + ' reloads');
      recoveries++;
      await reload();
      lastProgress = now();
    }
    await sleep(pollMs);
  }
  throw new StallError('Video timed out');
}

// Limits how many lessons play at once; the limit only ever goes down during a run.
export function createGate(limit) {
  let active = 0;
  const waiting = [];
  const next = () => {
    while (active < limit && waiting.length) { active++; waiting.shift()(); }
  };
  return {
    get limit() { return limit; },
    lower() {
      if (limit <= 1) return false;
      limit--;
      return true;
    },
    async run(fn) {
      await new Promise((resolve) => { waiting.push(resolve); next(); });
      try { return await fn(); }
      finally { active--; next(); }
    }
  };
}
