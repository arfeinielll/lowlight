"use strict";

/* The base lives in the owner's private GitHub repository. This file reads it with the owner's key
   and keeps a copy in the browser, so that the next visit starts at once and works offline.
   Everything the rest of the site needs is in Base. */

const Base = (() => {
  const API = "https://api.github.com", REPO = "lowlight-db", BRANCH = "data";
  const PARTS = 256; // descriptions are split into this many files

  /* Reasons: "key" the key is wrong, "repo" the key does not open the repository, "readonly" it may not write there,
     "wait" too many requests, "github" GitHub failed, "offline" no connection, "conflict" the file has changed since it was read. */
  class BaseError extends Error {
    constructor(reason) { super(reason); this.reason = reason; }
  }

  /* ---------- key ---------- */

  // { token, login }. The login comes from GitHub, so the public code does not name the owner.
  let access = null;
  try { access = JSON.parse(localStorage.getItem("github")); } catch { /* storage is closed: the key will be asked for */ }

  function saveAccess(value) {
    access = value;
    try {
      if (value) localStorage.setItem("github", JSON.stringify(value)); else localStorage.removeItem("github");
    } catch { /* the key lives until the page is closed */ }
  }

  async function request(path, token, headers = {}, options = {}) {
    let res;
    try {
      res = await fetch(API + path, {
        cache: "no-store",
        ...options,
        headers: { Accept: "application/vnd.github.raw+json", Authorization: `Bearer ${token}`, ...headers },
      });
    } catch { throw new BaseError("offline"); }
    if (res.ok || res.status === 304) return res;
    // GitHub answers 403 both to a key without the right and to too many requests.
    if (res.status === 403 && /not accessible/i.test(await res.text().catch(() => ""))) throw new BaseError(options.method ? "readonly" : "repo");
    if (options.method && (res.status === 409 || res.status === 422)) throw new BaseError("conflict");
    throw new BaseError({ 401: "key", 403: "wait", 404: "repo", 429: "wait" }[res.status] ?? "github");
  }

  const file = (name, headers) =>
    request(`/repos/${access.login}/${REPO}/contents/${name}?ref=${BRANCH}`, access.token, headers);

  /* ---------- copy in the browser ---------- */

  const done = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  let opened;
  async function store(mode, action) {
    try {
      opened ??= (() => {
        // The old name of the site. It is not shown anywhere, and a new one would leave a lost copy in the browser.
        const req = indexedDB.open("navigator", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("files");
        // A damaged storage may never answer at all. Without the limit the site would wait for it forever.
        const limit = new Promise((_, reject) => setTimeout(reject, 3000, new Error("storage is silent")));
        return Promise.race([done(req), limit]);
      })();
      return await done(action((await opened).transaction("files", mode).objectStore("files")));
    } catch { return undefined; } // private mode or a full disk: work without the copy
  }
  const readCopy = (name) => store("readonly", (s) => s.get(name));
  const saveCopy = (name, value) => store("readwrite", (s) => s.put(value, name));

  /* ---------- files ---------- */

  async function bytes(res, onProgress) {
    const chunks = [];
    let size = 0;
    try {
      const reader = res.body.getReader();
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        chunks.push(part.value);
        size += part.value.length;
        onProgress?.(size, Number(res.headers.get("content-length")) || size);
      }
    } catch { throw new BaseError("offline"); }
    return new Blob(chunks).arrayBuffer();
  }

  const unpack = (buffer) =>
    new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).json();

  let tag = null; // version of the base on screen
  const parts = new Map();

  function use(version, data) {
    if (tag !== version) parts.clear();
    tag = version;
    return data;
  }

  // The base saved on this device, or null.
  async function saved() {
    const copy = await readCopy("films");
    if (!copy) return null;
    try { return use(copy.tag, await unpack(copy.data)); } catch { return null; }
  }

  // The base from GitHub, or null when the one on screen is the latest.
  // `accept` is asked after the download: if it refuses, the new base waits for the next visit.
  async function fresh(onProgress, accept = () => true) {
    const res = await file("films.json.gz", tag ? { "If-None-Match": tag } : {});
    if (res.status === 304) return null;
    const version = res.headers.get("etag"), buffer = await bytes(res, onProgress);
    let data;
    try { data = await unpack(buffer); } catch { throw new BaseError("github"); }
    await saveCopy("films", { tag: version, data: buffer });
    return accept() ? use(version, data) : null;
  }

  async function loadPart(n) {
    const name = `text/${n}`, version = tag, copy = await readCopy(name);
    if (copy && copy.base === version) return unpack(copy.data);
    try {
      const buffer = await bytes(await file(`${name}.json.gz`));
      const data = await unpack(buffer);
      saveCopy(name, { base: version, data: buffer });
      return data;
    } catch (error) {
      if (copy) return unpack(copy.data); // a description from the previous base is better than none
      throw error;
    }
  }

  // [language, text], or undefined when the title has no description.
  async function text(id) {
    const n = Number(id.slice(2)) % PARTS;
    if (!parts.has(n)) parts.set(n, loadPart(n));
    try { return (await parts.get(n))[id]; } catch (error) { parts.delete(n); throw error; }
  }

  /* ---------- marks ---------- */

  // A branch of their own: the build replaces the "data" branch as a whole every day.
  const marksPath = () => `/repos/${access.login}/${REPO}/contents/marks.json`;

  // { version, marks }. The version is needed to write the file back.
  async function readMarks() {
    const res = await request(`${marksPath()}?ref=marks`, access.token, { Accept: "application/vnd.github+json" });
    try {
      const { sha, content } = await res.json();
      return { version: sha, marks: JSON.parse(atob(content.replace(/\s/g, ""))) };
    } catch { throw new BaseError("github"); } // a file that cannot be read is never replaced
  }

  async function writeMarks(text, version) {
    const body = JSON.stringify({ message: "Отметки", branch: "marks", sha: version, content: btoa(text) });
    await request(marksPath(), access.token, { Accept: "application/vnd.github+json" }, { method: "PUT", body });
  }

  return {
    readMarks, writeMarks,
    get access() { return access; },
    async signIn(token) {
      const user = await (await request("/user", token)).json();
      saveAccess({ token, login: user.login });
    },
    restore: saveAccess,
    async forget() {
      saveAccess(null);
      tag = null;
      parts.clear();
      await store("readwrite", (s) => s.clear());
    },
    saved, fresh, text,
  };
})();
