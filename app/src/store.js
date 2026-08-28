/**
 * store.js — Zustand store: everything the user owns (language, direction, theme, level,
 * favourites, progress, exercise results, reminders) plus the tiny route state.
 * Persisted to localStorage under the SAME key the standalone build uses, so a learner can switch
 * between the Pages site and the deployed app and keep their progress.
 */
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export const KEY = "excelAcademy.v1";
export const useStore = create(persist((set, get) => ({
  lang: "ar", theme: "dark", level: 0, user: null, token: null,
  favs: [], recents: [], lessons: {}, exercises: {}, overrides: {},
  reminders: { on: false, time: "19:30", last: "" },
  route: { view: "dash", arg: "", tab: "lesson" },
  toast: null,
  set: (patch) => set(patch),
  setLang: (lang) => set({ lang }),
  toggleTheme: () => set({ theme: get().theme === "dark" ? "light" : "dark" }),
  toggleFav: (id) => set({ favs: get().favs.includes(id) ? get().favs.filter((x) => x !== id) : [...get().favs, id] }),
  visit: (id) => set({ recents: [id, ...get().recents.filter((x) => x !== id)].slice(0, 12) }),
  markLesson: (key, done = true) => set({ lessons: { ...get().lessons, [key]: done } }),
  login: (token, user) => set({ token: token || null, user: user || null }),
  saveLesson: (id, patch) => set({ overrides: { ...get().overrides, [id]: { ...(get().overrides[id] || {}), ...patch } } }),
  pushState: (patch) => set(patch),
  recordAttempt: (id, { ok, attempts }) => set({ exercises: { ...get().exercises, [id]: { ...(get().exercises[id] || {}), attempts, solved: ok || get().exercises[id]?.solved } } }),
  notify: (msg) => { set({ toast: msg }); setTimeout(() => set({ toast: null }), 2600); },
  navigate: (view, arg = "", tab = "lesson") => { location.hash = `#/${view}${arg ? "/" + arg : ""}${tab && tab !== "lesson" ? "/" + tab : ""}`; set({ route: { view, arg, tab } }); },
}), { name: KEY, storage: createJSONStorage(() => localStorage) }));

/** hash router (no react-router dependency: the Pages build and the app must stay small) */
export function parseHash() {
  const p = (location.hash || "#/dash").replace(/^#\/?/, "").split("/");
  return { view: p[0] || "dash", arg: decodeURIComponent(p[1] || ""), tab: p[2] || "lesson" };
}
export const lessonKey = (fid, lv) => `${fid}:${lv}`;
