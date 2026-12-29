"use strict";

/* The owner's marks. Every mark keeps the time it was made, so that changes from two devices are put together
   and the later one wins. A removed mark stays as an empty value: without it another device would bring the mark back.
   The browser is written first and GitHub after it, so nothing is lost without a connection. */

const Marks = (() => {
  const VALUES = ["", "want", "seen"]; // at equal times the later in this list wins, the same way on every device
  const KEY = "marks.v2", OLD = "marks"; // the old key had no times. It is never changed and is read at every start
  const DELAY = 1000, RETRY = 60000, REST = 20000;

  const log = {};  // imdb id -> [value, time]
  const view = {}; // imdb id -> "seen" | "want", what the site shows
  const status = { state: "local", reason: null }; // local, saving, saved or failed
  let onMarks = () => {}, onStatus = () => {};

  function take(id, value, time) {
    const old = log[id];
    if (old && (old[1] > time || (old[1] === time && VALUES.indexOf(old[0]) >= VALUES.indexOf(value)))) return false;
    log[id] = [value, time];
    if (value) view[id] = value; else delete view[id];
    return (old?.[0] ?? "") !== value;
  }

  // Adds marks from another place and returns the titles that now look different.
  function absorb(entries) {
    const changed = [];
    for (const [id, entry] of Object.entries(entries ?? {})) {
      const [value, time] = Array.isArray(entry) ? entry : [entry, 0];
      if (/^tt\d+$/.test(id) && VALUES.includes(value) && Number.isFinite(time) && take(id, value, time)) changed.push(id);
    }
    return changed;
  }

  function stored(key) {
    try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; }
  }
  // Another tab may have saved its own marks since, so they are taken in before writing.
  function save() {
    const changed = absorb(stored(KEY));
    try { localStorage.setItem(KEY, JSON.stringify(log)); } catch { /* private mode: GitHub still gets them */ }
    return changed;
  }

  absorb(stored(OLD));
  save();
  addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    const changed = absorb(stored(KEY));
    if (changed.length) { onMarks(changed); report(status.state); }
  });

  function set(changes) {
    for (const [id, value] of Object.entries(changes)) {
      // A clock that runs behind must not make the new mark older than the previous one.
      take(id, value ?? "", Math.max(Date.now(), (log[id]?.[1] ?? 0) + 1));
    }
    const others = save();
    if (others.length) onMarks(others);
    if (!Base.access) return;
    report("saving");
    clearTimeout(timer);
    timer = setTimeout(sync, DELAY);
  }

  /* ---------- GitHub ---------- */

  let timer = 0, running = false, again = false, last = 0;

  function report(state, reason = null) {
    Object.assign(status, { state, reason });
    onStatus();
  }

  const text = () => `{\n${Object.keys(log).sort().map((id) => `${JSON.stringify(id)}:${JSON.stringify(log[id])}`).join(",\n")}\n}\n`;

  async function exchange() {
    for (let attempt = 1; ; attempt++) {
      const { version, marks } = await Base.readMarks();
      const changed = [...absorb(marks), ...save()];
      if (changed.length) onMarks(changed);
      if (Object.entries(log).every(([id, [value, time]]) => marks[id]?.[0] === value && marks[id][1] === time)) return;
      try {
        return await Base.writeMarks(text(), version);
      } catch (error) {
        // Another device wrote in between: read its marks and try again.
        if (error.reason !== "conflict" || attempt === 5) throw error;
      }
    }
  }

  async function sync() {
    clearTimeout(timer);
    timer = 0;
    if (!Base.access) return report("local");
    if (running) { again = true; return; }
    running = true;
    try {
      do { again = false; await exchange(); } while (again);
      last = Date.now();
      report(timer ? "saving" : "saved"); // a mark made meanwhile waits for its own turn
    } catch (error) {
      if (Base.access) report("failed", error.reason ?? "github"); else report("local");
      if (["offline", "github", "wait"].includes(status.reason)) timer = setTimeout(sync, RETRY);
    }
    running = false;
    if (again) sync();
  }

  addEventListener("online", sync);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden ? timer : Date.now() - last > REST) sync();
  });

  return {
    view, status, set, sync,
    listen(marks, state) { onMarks = marks; onStatus = state; },
  };
})();
