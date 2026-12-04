// Evening review while a long "start" run owns the Chrome profile: "review" leaves a request file and the
// running "start" reads EC Points in its own browser. No second login session and no second state writer.
import fs from 'node:fs';

export async function waitForReview({ runOwn, readState, requestPath, timeoutMs = 15 * 60_000, pollMs = 15000,
  now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), onWait = () => {} }) {
  const requestedAt = now();
  let waiting = false;
  try {
    for (;;) {
      try { return await runOwn(); }
      catch (error) { if (error.name !== 'LockedError') throw error; }
      const last = readState().lastReview;
      if (last && Date.parse(last.checkedAt) >= requestedAt) return last;
      if (now() - requestedAt >= timeoutMs)
        throw new Error('Review not completed: another run held the browser for ' + Math.round(timeoutMs / 60000) + ' minutes');
      fs.writeFileSync(requestPath, String(requestedAt));
      if (!waiting) { waiting = true; onWait(); }
      await sleep(pollMs);
    }
  } finally {
    if (waiting) fs.rmSync(requestPath, { force: true });
  }
}

// Returns a stop function that waits for any read in flight, so the browser is not closed under it.
export function serveReviewRequests({ requestPath, read, onError, intervalMs = 15000 }) {
  let inFlight = null;
  const serve = () => {
    if (!inFlight && fs.existsSync(requestPath)) {
      inFlight = (async () => {
        try { await read(); fs.rmSync(requestPath, { force: true }); }
        catch (error) { onError(error); }
        finally { inFlight = null; }
      })();
    }
    return inFlight;
  };
  const timer = setInterval(serve, intervalMs);
  return async () => {
    clearInterval(timer);
    await inFlight;
    await serve();
  };
}
