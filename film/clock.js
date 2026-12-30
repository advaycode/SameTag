/**
 * Runs in the page before anything else. Time only moves when the film asks
 * for it, so that every frame is exactly one frame later than the last, no
 * matter how long it takes to make its picture.
 */
(() => {
  const real = { setTimeout: window.setTimeout.bind(window), now: performance.now.bind(performance), Date: window.Date, raf: window.requestAnimationFrame.bind(window) };
  const base = window.__filmBase ?? 1798300800000; // the same morning every time
  let now = 0;
  let id = 1;
  const timers = new Map();
  let frames = new Map();
  window.setTimeout = (run, wait = 0, ...rest) => {
    if (typeof run !== "function") return 0;
    timers.set(id, { at: now + Math.max(0, Number(wait) || 0), run: () => run(...rest), n: id });
    return id++;
  };
  window.setInterval = (run, wait = 0, ...rest) => {
    const every = Math.max(1, Number(wait) || 0);
    timers.set(id, { at: now + every, run: () => run(...rest), every, n: id });
    return id++;
  };
  window.clearTimeout = window.clearInterval = (which) => void timers.delete(which);
  window.requestAnimationFrame = (run) => {
    frames.set(id, run);
    return id++;
  };
  window.cancelAnimationFrame = (which) => void frames.delete(which);
  performance.now = () => now;
  class FilmDate extends real.Date {
    constructor(...given) {
      if (given.length) super(...given);
      else super(base + now);
    }
    static now() {
      return base + now;
    }
  }
  window.Date = FilmDate;

  // CSS transitions and animations have a clock of their own. It is taken over, too.
  const held = new WeakMap();
  const animations = (step) => {
    for (const one of document.getAnimations()) {
      if (one.playState === "finished" || one.playState === "idle") continue;
      if (!held.has(one)) {
        // It has been running on the real clock since the page began it. The film sees it from its first moment.
        held.set(one, 0);
        one.pause();
        one.currentTime = 0;
      } else {
        const at = held.get(one) + step * (one.playbackRate || 1);
        held.set(one, at);
        const end = one.effect?.getComputedTiming().endTime ?? Infinity;
        if (at >= Number(end)) one.finish();
        else one.currentTime = at;
      }
    }
  };
  const breathe = () => new Promise((resolve) => {
    const line = new MessageChannel();
    line.port1.onmessage = () => real.setTimeout(resolve, 0);
    line.port2.postMessage(0);
  });
  window.__film = {
    now: () => now,
    pending: () => ({ timers: timers.size, frames: frames.size }),
    /** What has just begun waits for the next step. */
    hold: () => animations(0),
    /** `ms` further. One picture's worth of everything that wanted to happen. */
    async on(ms) {
      const until = now + ms;
      for (let guard = 0; guard < 2000; guard += 1) {
        let next = null;
        for (const t of timers.values()) if (t.at <= until && (!next || t.at < next.at || (t.at === next.at && t.n < next.n))) next = t;
        if (!next) break;
        now = Math.max(now, next.at);
        if (next.every) next.at = now + next.every;
        else timers.delete(next.n);
        try {
          next.run();
        } catch (error) {
          console.error(error);
        }
        await Promise.resolve();
      }
      now = until;
      await breathe();
      const due = frames;
      frames = new Map();
      for (const run of due.values()) {
        try {
          run(now);
        } catch (error) {
          console.error(error);
        }
      }
      await breathe();
      animations(ms);
    },
    /** Until the pictures are there and nothing is loading any more. */
    async settle(ms = 400) {
      for (let i = 0; i < ms / 16; i += 1) await window.__film.on(16);
      await Promise.all([...document.images].map((one) => (one.complete ? null : one.decode().catch(() => null))));
      await new Promise((resolve) => real.setTimeout(resolve, 60));
    },
  };
})();
