const MARKERS_STORAGE_KEY = "beatmarks-markers-v2";
const TRACKS_DB_NAME = "beatmarks-audio-db";
const TRACKS_STORE_NAME = "tracks";
const LAST_TRACK_KEY = "beatmarks-last-track-id";
const INITIAL_TRACKS_SYNC_KEY = "beatmarks-initial-tracks-sync-v1";
const TRACK_RETURN_WINDOW_MS = 3000;
const DEFAULT_PRE_ROLL_SECONDS = 3;

const audioFile = document.getElementById("audioFile");
const addTrackButton = document.getElementById("addTrackButton");
const audio = document.getElementById("audio");
const libraryView = document.getElementById("libraryView");
const trackView = document.getElementById("trackView");
const libraryTitle = document.getElementById("libraryTitle");
const backToLibrary = document.getElementById("backToLibrary");
const playerDock = document.getElementById("playerDock");
const miniPlayer = document.getElementById("miniPlayer");
const miniTrackName = document.getElementById("miniTrackName");
const miniTrackContent = document.getElementById("miniTrackContent");
const miniPrevTrack = document.getElementById("miniPrevTrack");
const miniNextTrack = document.getElementById("miniNextTrack");
const openCurrentTrack = document.getElementById("openCurrentTrack");
const miniPlayPauseButton = document.getElementById("miniPlayPauseButton");
const trackName = document.getElementById("trackName");
const trackList = document.getElementById("trackList");
const tracksCount = document.getElementById("tracksCount");
const initialTracksStatus = document.getElementById("initialTracksStatus");
const emptyInitialTracksButton = document.getElementById("emptyInitialTracksButton");
const loadInitialTracksButton = document.getElementById("loadInitialTracksButton");
const currentTimeEl = document.getElementById("currentTime");
const durationEl = document.getElementById("duration");
const progressBar = document.getElementById("progressBar");
const playPauseButton = document.getElementById("playPauseButton");

const markerForm = document.getElementById("markerForm");
const markerLabel = document.getElementById("markerLabel");
const markerTime = document.getElementById("markerTime");
const useCurrentTime = document.getElementById("useCurrentTime");
const addMarker = document.getElementById("addMarker");
const clearForm = document.getElementById("clearForm");

const markerList = document.getElementById("markerList");
const markersArea = document.querySelector(".cover-card");
const markersCount = document.getElementById("markersCount");
const exportMarkers = document.getElementById("exportMarkers");
const importMarkersButton = document.getElementById("importMarkersButton");
const importMarkersInput = document.getElementById("importMarkersInput");
const jsonFormatButton = document.getElementById("jsonFormatButton");
const jsonFormatHelp = document.getElementById("jsonFormatHelp");

const back5 = document.getElementById("back5");
const forward5 = document.getElementById("forward5");
const preRollSeconds = document.getElementById("preRollSeconds");
const openMenu = document.getElementById("openMenu");
const closeMenu = document.getElementById("closeMenu");
const sideMenu = document.getElementById("sideMenu");
const menuBackdrop = document.getElementById("menuBackdrop");
const menuTitle = document.getElementById("menuTitle");
const librarySettings = document.getElementById("librarySettings");
const trackSettings = document.getElementById("trackSettings");
const jsonActions = document.getElementById("jsonActions");
const renameTrackForm = document.getElementById("renameTrackForm");
const renameTrackName = document.getElementById("renameTrackName");
const saveTrackName = document.getElementById("saveTrackName");
const deleteCurrentTrack = document.getElementById("deleteCurrentTrack");
const downloadTrackButton = document.getElementById("downloadTrackButton");
const resetTracksButton = document.getElementById("resetTracksButton");
const prevTrack = document.getElementById("prevTrack");
const nextTrack = document.getElementById("nextTrack");

let preRollValue = loadPreRollValue();
if (preRollSeconds) preRollSeconds.value = String(preRollValue);

let markersByTrack = loadMarkersByTrack();
let currentTrackId = localStorage.getItem(LAST_TRACK_KEY) || null;
let currentObjectUrl = null;
let activeInitialAudioHash = null;
let activeTrackIsSaved = false;
let currentFileName = "";
let seekPointerId = null;
let dismissGesture = null;
let markersDismissArmed = false;
let miniSwipeGesture = null;
let pendingTrackSwitch = null;
let previousTrackPosition = null;
let previousTrackTimer = null;
let playbackStartTime = 0;
let savedTracks = [];
let initialTracksBusy = false;
let editingMarker = null;
let markerDraftVersion = 0;
let trackSelectionVersion = 0;
let libraryGeneration = 0;
let dbPromise = openTracksDb();

init();

async function init() {
  setInitialTracksBusy(true);
  try {
    savedTracks = await getAllTracksFromDb();
    await syncInitialTracksOnOpen();
  } catch (error) {
    showInitialSyncError(error);
  } finally {
    await restoreLastTrack();
    await renderSavedTracks(false);
    renderMarkers();
    updatePlayerTime();
    updatePlayPauseButton();
    setInitialTracksBusy(false);
  }
}

function showView(view) {
  cancelTrackSwitch(true);
  dismissGesture = null;
  markersDismissArmed = false;
  const trackIsOpen = view === "track";
  restoreDisplayedTrackName();
  if (!trackIsOpen) {
    clearMarkerDraft();
    markerForm.open = false;
  }
  const openingTrack = trackIsOpen && document.body.dataset.view !== "track";
  document.body.classList.remove("is-dismissing-track", "is-opening-track");
  document.body.classList.toggle("is-opening-track", openingTrack);
  document.body.dataset.view = view;
  libraryView.hidden = trackIsOpen;
  trackView.hidden = !trackIsOpen;
  playerDock.hidden = !trackIsOpen;
  backToLibrary.hidden = !trackIsOpen;
  libraryTitle.hidden = trackIsOpen;
  updateSideMenu();
  closeAllActionMenus();
  closeSideMenu();
  updatePlayPauseButton();
  window.scrollTo({ top: 0, behavior: "instant" });
  (trackIsOpen ? backToLibrary : libraryTitle).focus({ preventScroll: true });
}

function dismissTrackView() {
  if (document.body.dataset.view !== "track" || document.body.classList.contains("is-opening-track")) return;

  dismissGesture = null;
  closeAllActionMenus();
  closeSideMenu();
  document.body.classList.add("is-dismissing-track");
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";

  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getTrackTitle(name) {
  const clean = String(name || "").trim();
  if (!clean) return "";
  return clean.replace(/\.[^/.]+$/, "");
}

function setDisplayedTrackName(name, displayName = "") {
  const title = getTrackDisplayName({ name, displayName });
  trackName.textContent = title;
  trackName.title = title;
  miniTrackName.textContent = title;
  openCurrentTrack.setAttribute("aria-label", `Открыть трек ${title}`);
}

function getTrackDisplayName(track) {
  return track.displayName || getTrackTitle(track.name);
}

function restoreDisplayedTrackName() {
  const track = savedTracks.find((saved) => saved.id === currentTrackId);
  setDisplayedTrackName(track?.name || currentFileName, track?.displayName);
}

function updateMediaSessionTrack(track) {
  if (!("mediaSession" in navigator) || typeof MediaMetadata !== "function") return;

  navigator.mediaSession.metadata = track ? new MediaMetadata({
    title: getTrackDisplayName(track),
    artwork: [{
      src: new URL("./icon-512.png", document.baseURI).href,
      sizes: "512x512",
      type: "image/png"
    }]
  }) : null;
}

function closeAllActionMenus() {
  document.querySelectorAll(".marker-action-menu.open").forEach((menu) => {
    menu.classList.remove("open");
    menu.previousElementSibling.setAttribute("aria-expanded", "false");
  });
}

function createActionMenu(label, actions) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "marker-menu-btn";
  button.textContent = "⋯";
  button.ariaLabel = label;
  button.setAttribute("aria-expanded", "false");

  const menu = document.createElement("div");
  menu.className = "marker-action-menu";

  actions.forEach((action) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = action.className;
    item.textContent = action.label;
    item.addEventListener("click", (event) => {
      event.stopPropagation();
      closeAllActionMenus();
      action.onClick();
    });
    menu.appendChild(item);
  });

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    const wasOpen = menu.classList.contains("open");
    closeAllActionMenus();
    menu.classList.toggle("open", !wasOpen);
    button.setAttribute("aria-expanded", String(!wasOpen));
  });

  return { button, menu };
}

function loadPreRollValue() {
  const saved = Number(localStorage.getItem("beatmarks-pre-roll-seconds") || DEFAULT_PRE_ROLL_SECONDS);
  return Number.isFinite(saved) && saved >= 0 ? saved : DEFAULT_PRE_ROLL_SECONDS;
}

function savePreRollValue(value) {
  preRollValue = Math.max(0, Number(value) || 0);
  localStorage.setItem("beatmarks-pre-roll-seconds", String(preRollValue));
}

function makeTrackId(file) {
  return `${file.name}__${file.size}__${file.lastModified}`;
}

function getCurrentMarkers() {
  if (!currentTrackId) return [];

  if (!Array.isArray(markersByTrack[currentTrackId])) {
    markersByTrack[currentTrackId] = [];
  }

  return markersByTrack[currentTrackId];
}

function isMarkerList(value) {
  return Array.isArray(value) && value.every((marker) =>
    marker && typeof marker === "object" && !Array.isArray(marker)
    && typeof marker.label === "string"
    && Number.isFinite(marker.time) && marker.time >= 0
    && (marker.id === undefined || typeof marker.id === "string")
  );
}

function isMarkersByTrack(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(isMarkerList);
}

function loadMarkersByTrack() {
  try {
    const raw = localStorage.getItem(MARKERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (isMarkerList(parsed)) return { legacy: parsed };
    return isMarkersByTrack(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeMarkersByTrack(markers) {
  localStorage.setItem(MARKERS_STORAGE_KEY, JSON.stringify(markers));
  markersByTrack = markers;
}

async function updateMarkers(change) {
  await navigator.locks.request(MARKERS_STORAGE_KEY, () => {
    writeMarkersByTrack(change(loadMarkersByTrack()));
  });
  renderMarkers();
}

function commitTrackChanges(db, change) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE_NAME, "readwrite");
    const previousStorage = [];
    let failure = null;
    const fail = (error) => {
      failure = error;
      tx.abort();
    };
    const writeStorage = (key, value) => {
      previousStorage.push([key, localStorage.getItem(key), value]);
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    };
    tx.oncomplete = resolve;
    tx.onabort = () => {
      try {
        const unchanged = previousStorage.filter(([key, , written]) => localStorage.getItem(key) === written);
        for (const [key] of unchanged) localStorage.removeItem(key);
        for (const [key, value] of unchanged) {
          if (value !== null) localStorage.setItem(key, value);
        }
      } catch (error) {
        reject(error);
        return;
      }
      reject(failure || tx.error || new Error("Изменение библиотеки отменено."));
    };
    try {
      change({ store: tx.objectStore(TRACKS_STORE_NAME), writeStorage, fail });
    } catch (error) {
      fail(error);
    }
  });
}

function openTracksDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(TRACKS_DB_NAME, 2);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(TRACKS_STORE_NAME)) {
        db.createObjectStore(TRACKS_STORE_NAME, { keyPath: "id" });
      }
    };

    request.onblocked = () => {
      initialTracksStatus.hidden = false;
      initialTracksStatus.textContent = "Для обновления хранилища закрой другие открытые вкладки BeatMarks.";
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        initialTracksStatus.hidden = false;
        initialTracksStatus.textContent = "Доступна новая версия хранилища. Обнови страницу.";
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
}

async function fetchInitialAsset(url) {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) {
    throw new Error(`Не удалось загрузить ${url}.`);
  }
  return response;
}

function loadInitialSyncState() {
  try {
    const state = JSON.parse(localStorage.getItem(INITIAL_TRACKS_SYNC_KEY));
    return state && typeof state.enabled === "boolean" && state.tracks && typeof state.tracks === "object" && !Array.isArray(state.tracks) ? state : null;
  } catch {
    return null;
  }
}

function initialTrackVersion(track) {
  return {
    audioHash: track.initialAudioHash,
    markersHash: track.initialMarkersHash,
    name: track.name,
    initialDisplayName: track.initialDisplayName
  };
}

function isInitialTrackDeleted(state, preset) {
  return [preset.id, ...(preset.legacyIds || [])].some((id) => state?.tracks[id]?.deleted);
}

async function hashInitialContent(data) {
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function loadInitialTrack(preset) {
  if (!preset || typeof preset.id !== "string" || !preset.id || typeof preset.name !== "string" || !preset.name.trim() || !Number.isFinite(preset.lastModified)) {
    throw new Error("Неверный формат каталога начальных треков.");
  }
  const [audioResponse, markersResponse] = await Promise.all([
    fetchInitialAsset(preset.audio), fetchInitialAsset(preset.markers)
  ]);
  const [data, markersText] = await Promise.all([audioResponse.arrayBuffer(), markersResponse.text()]);
  const markers = JSON.parse(markersText);
  if (data.byteLength === 0 || !isMarkerList(markers)) throw new Error("Неверный формат начального трека или меток.");
  const [initialAudioHash, initialMarkersHash] = await Promise.all([
    hashInitialContent(data), hashInitialContent(new TextEncoder().encode(markersText))
  ]);
  return {
    track: {
      id: preset.id,
      name: preset.name,
      ...(preset.displayName ? { displayName: preset.displayName } : {}),
      type: "audio/mpeg",
      lastModified: preset.lastModified,
      savedAt: new Date().toISOString(),
      initialAudioHash,
      initialMarkersHash,
      initialDisplayName: preset.displayName || getTrackTitle(preset.name),
      data
    },
    markers
  };
}

async function syncInitialTracksOnOpen() {
  let state = loadInitialSyncState();
  if (state?.enabled === false || (!state && savedTracks.length === 0)) return;
  initialTracksStatus.hidden = false;
  initialTracksStatus.textContent = "Проверяю обновления начальных треков…";
  const response = await fetchInitialAsset("./initial-tracks.json");
  const catalog = await response.json();
  await navigator.locks.request(MARKERS_STORAGE_KEY, () => {
    state = loadInitialSyncState();
    if (!state) {
      state = {
        enabled: catalog.some((preset) => savedTracks.some((track) => track.id === preset.id || preset.legacyIds?.includes(track.id))),
        tracks: {}
      };
      localStorage.setItem(INITIAL_TRACKS_SYNC_KEY, JSON.stringify(state));
    }
  });
  if (!state.enabled) {
    initialTracksStatus.hidden = true;
    return;
  }
  for (const preset of catalog) {
    if (isInitialTrackDeleted(loadInitialSyncState(), preset)) continue;
    await migrateInitialTrack(preset);
    const prepared = await loadInitialTrack(preset);
    await applyInitialTrackUpdate(preset, prepared);
  }
  initialTracksStatus.hidden = true;
}

async function applyInitialTrackUpdate(preset, { track, markers }) {
  const db = await dbPromise;
  let updated = null;
  let selected = false;
  let contentUpdated = false;
  await navigator.locks.request(MARKERS_STORAGE_KEY, async () => {
    await commitTrackChanges(db, ({ store, writeStorage, fail }) => {
      const request = store.get(track.id);
      request.onsuccess = () => {
        try {
          const state = loadInitialSyncState();
          if (!state?.enabled || isInitialTrackDeleted(state, preset)) return;
          const current = request.result;
          const contentChanged = !current || current.initialAudioHash !== track.initialAudioHash || current.initialMarkersHash !== track.initialMarkersHash;
          const metadataChanged = !current || current.name !== track.name || current.initialDisplayName !== track.initialDisplayName;
          if (contentChanged || metadataChanged) {
            contentUpdated = contentChanged;
            updated = { ...track, savedAt: current?.savedAt || track.savedAt };
            const previousDefault = current?.initialDisplayName || track.initialDisplayName;
            if (current?.displayName && current.displayName !== previousDefault) updated.displayName = current.displayName;
            if (contentChanged) {
              const latest = loadMarkersByTrack();
              latest[track.id] = markers;
              writeStorage(MARKERS_STORAGE_KEY, JSON.stringify(latest));
            }
            store.put(updated);
            if (!currentTrackId) {
              writeStorage(LAST_TRACK_KEY, track.id);
              selected = true;
            }
          }
          state.tracks[track.id] = initialTrackVersion(track);
          writeStorage(INITIAL_TRACKS_SYNC_KEY, JSON.stringify(state));
        } catch (error) {
          fail(error);
        }
      };
    });
    markersByTrack = loadMarkersByTrack();
  });
  if (updated) updateCachedTrack(updated);
  if (selected) currentTrackId = track.id;
  if (updated && currentTrackId === track.id) {
    if (contentUpdated) {
      clearMarkerDraft();
      markerForm.open = false;
    }
    if (!pendingTrackSwitch) refreshActiveInitialAudio();
  }
}

function showInitialSyncError(error) {
  console.error("Ошибка обновления начальных треков:", error);
  initialTracksStatus.hidden = false;
  initialTracksStatus.textContent = "Не удалось обновить начальные треки. Сохранённые файлы доступны; обновление повторится при следующем открытии.";
}

async function syncInitialTracksOnReturn() {
  if (initialTracksBusy || loadInitialSyncState()?.enabled === false) return;
  setInitialTracksBusy(true);
  try {
    await syncInitialTracksOnOpen();
  } catch (error) {
    showInitialSyncError(error);
  } finally {
    if (!currentObjectUrl && currentTrackId) await restoreLastTrack();
    await renderSavedTracks(false);
    renderMarkers();
    setInitialTracksBusy(false);
  }
}

async function needsInitialTrack(id) {
  const db = await dbPromise;

  return new Promise((resolve, reject) => {
    const request = db.transaction(TRACKS_STORE_NAME, "readonly").objectStore(TRACKS_STORE_NAME).getKey(id);
    request.onsuccess = () => resolve(request.result === undefined);
    request.onerror = () => reject(request.error);
  });
}

function setInitialTracksBusy(busy) {
  initialTracksBusy = busy;
  [emptyInitialTracksButton, loadInitialTracksButton, resetTracksButton, addTrackButton].forEach((button) => {
    button.disabled = busy;
  });
}

async function migrateInitialTrack(preset) {
  const legacyIds = preset.legacyIds || [];
  let hasLegacyTrack = false;
  for (const id of legacyIds) {
    if (!await needsInitialTrack(id)) {
      hasLegacyTrack = true;
      break;
    }
  }
  if (!hasLegacyTrack) return;

  await navigator.locks.request(MARKERS_STORAGE_KEY, async () => {
    const db = await dbPromise;
    const ids = [preset.id, ...legacyIds];
    let migrated = null;
    await commitTrackChanges(db, ({ store, writeStorage, fail }) => {
      const records = [];
      let pending = ids.length;
      for (const id of ids) {
        const request = store.get(id);
        request.onsuccess = () => {
          try {
            if (request.result) records.push(request.result);
            pending -= 1;
            if (pending !== 0 || !records.some((track) => legacyIds.includes(track.id))) return;

            const selected = records.find((track) => track.id === currentTrackId)
              || records.find((track) => track.id === preset.id) || records[0];
            const customNames = records.filter((track) => track.displayName && track.displayName !== preset.displayName);
            migrated = {
              ...selected,
              id: preset.id,
              name: preset.name,
              displayName: customNames.find((track) => track.id === selected.id)?.displayName || customNames[0]?.displayName || preset.displayName
            };
            const latest = loadMarkersByTrack();
            const mergedMarkers = new Map();
            for (const id of ids) {
              for (const marker of latest[id] || []) mergedMarkers.set(JSON.stringify([marker.label, marker.time]), marker);
              delete latest[id];
            }
            latest[preset.id] = [...mergedMarkers.values()];
            writeStorage(MARKERS_STORAGE_KEY, JSON.stringify(latest));
            if (legacyIds.includes(localStorage.getItem(LAST_TRACK_KEY))) writeStorage(LAST_TRACK_KEY, preset.id);
            store.put(migrated);
            for (const id of legacyIds) store.delete(id);
          } catch (error) {
            fail(error);
          }
        };
      }
    });
    if (!migrated) return;

    savedTracks = savedTracks.filter((track) => !ids.includes(track.id));
    updateCachedTrack(migrated);
    markersByTrack = loadMarkersByTrack();
    if (ids.includes(currentTrackId)) {
      currentTrackId = preset.id;
      currentFileName = migrated.name;
      clearMarkerDraft();
      setDisplayedTrackName(migrated.name, migrated.displayName);
      updateMediaSessionTrack(migrated);
    }
    if (previousTrackPosition && legacyIds.includes(previousTrackPosition.id)) previousTrackPosition.id = preset.id;
  });
}

async function initializeInitialTracks() {
  if (initialTracksBusy) return;
  setInitialTracksBusy(true);
  try {
    const db = await dbPromise;
    initialTracksStatus.hidden = false;
    initialTracksStatus.textContent = "Загружаю начальные треки…";
    const catalogResponse = await fetchInitialAsset("./initial-tracks.json");
    const catalog = await catalogResponse.json();
    await navigator.locks.request(MARKERS_STORAGE_KEY, () => {
      const state = loadInitialSyncState() || { enabled: true, tracks: {} };
      state.enabled = true;
      for (const preset of catalog) {
        for (const id of [preset.id, ...(preset.legacyIds || [])]) {
          state.tracks[id] ||= {};
          delete state.tracks[id].deleted;
        }
      }
      localStorage.setItem(INITIAL_TRACKS_SYNC_KEY, JSON.stringify(state));
    });
    for (const preset of catalog) {
      await migrateInitialTrack(preset);
      const id = preset.id;
      if (!await needsInitialTrack(id)) continue;
      const { track, markers } = await loadInitialTrack(preset);
      let addedTrack = null;
      await navigator.locks.request(MARKERS_STORAGE_KEY, async () => {
        await commitTrackChanges(db, ({ store, writeStorage, fail }) => {
          const request = store.getKey(id);
          request.onsuccess = () => {
            try {
              if (request.result !== undefined) return;
              const latest = loadMarkersByTrack();
              if (!Object.hasOwn(latest, id)) latest[id] = markers;
              writeStorage(MARKERS_STORAGE_KEY, JSON.stringify(latest));
              store.add(track);
              const state = loadInitialSyncState();
              state.tracks[id] = initialTrackVersion(track);
              writeStorage(INITIAL_TRACKS_SYNC_KEY, JSON.stringify(state));
              addedTrack = track;
            } catch (error) {
              fail(error);
            }
          };
        });
        markersByTrack = loadMarkersByTrack();
      });
      if (addedTrack) {
        updateCachedTrack(addedTrack);
        if (!currentTrackId) setAudioFromTrack(addedTrack, false);
      }
      await renderSavedTracks(false);
    }
    initialTracksStatus.hidden = true;
  } catch (error) {
    console.error("Ошибка загрузки начальных треков:", error);
    initialTracksStatus.hidden = false;
    initialTracksStatus.textContent = "Не удалось загрузить начальные треки. Проверь подключение и повтори загрузку.";
  } finally {
    await renderSavedTracks();
    renderMarkers();
    setInitialTracksBusy(false);
  }
}

async function resetTracksToDefaults() {
  if (initialTracksBusy || !confirm("Сбросить треки до начального набора? Добавленные вручную треки, переименования и изменения меток будут удалены.")) return;

  trackSelectionVersion += 1;
  libraryGeneration += 1;
  restoreDisplayedTrackName();
  setInitialTracksBusy(true);
  resetTracksButton.textContent = "Восстанавливаю…";
  try {
    const response = await fetchInitialAsset("./initial-tracks.json");
    const catalog = await response.json();
    if (!Array.isArray(catalog) || catalog.length === 0) throw new Error("Начальный набор треков пуст или недоступен.");
    const prepared = [];
    for (const preset of catalog) prepared.push(await loadInitialTrack(preset));
    const defaultMarkers = Object.fromEntries(prepared.map(({ track, markers }) => [track.id, markers]));
    if (Object.keys(defaultMarkers).length !== prepared.length) throw new Error("В начальном наборе повторяются треки.");

    const firstTrack = prepared[0].track;
    const db = await dbPromise;
    await navigator.locks.request(MARKERS_STORAGE_KEY, async () => {
      await commitTrackChanges(db, ({ store, writeStorage, fail }) => {
        store.clear();
        let lastRequest;
        for (const { track } of prepared) lastRequest = store.put(track);
        lastRequest.onsuccess = () => {
          try {
            writeStorage(MARKERS_STORAGE_KEY, JSON.stringify(defaultMarkers));
            writeStorage(LAST_TRACK_KEY, firstTrack.id);
            writeStorage(INITIAL_TRACKS_SYNC_KEY, JSON.stringify({
              enabled: true,
              tracks: Object.fromEntries(prepared.map(({ track }) => [track.id, initialTrackVersion(track)]))
            }));
          } catch (error) {
            fail(error);
          }
        };
      });
      markersByTrack = loadMarkersByTrack();
    });
    audio.pause();
    clearTimeout(previousTrackTimer);
    previousTrackPosition = null;
    savedTracks = prepared.map(({ track }) => track);
    setAudioFromTrack(firstTrack, false, 0);
    initialTracksStatus.hidden = true;
    showView("library");
  } catch (error) {
    console.error("Ошибка сброса треков:", error);
    alert("Не удалось восстановить начальные треки. Попробуй ещё раз.");
  } finally {
    setInitialTracksBusy(false);
    resetTracksButton.textContent = "Сбросить треки";
  }
}

async function saveTrackToDb(file, generation) {
  const db = await dbPromise;
  const fileBuffer = await file.arrayBuffer();
  if (generation !== libraryGeneration) return null;

  const track = {
    id: makeTrackId(file),
    name: file.name,
    size: file.size,
    type: file.type || "audio/mpeg",
    lastModified: file.lastModified,
    savedAt: new Date().toISOString(),
    data: fileBuffer
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE_NAME, "readwrite");
    const store = tx.objectStore(TRACKS_STORE_NAME);
    const request = store.get(track.id);

    request.onsuccess = () => {
      if (request.result?.displayName) {
        track.displayName = request.result.displayName;
      }
      store.put(track);
    };

    tx.oncomplete = () => resolve(track);
    tx.onerror = () => reject(tx.error || new Error("Не удалось записать файл в IndexedDB."));
    tx.onabort = () => reject(tx.error || new Error("Запись файла в IndexedDB была отменена."));
  });
}

async function getTrackFromDb(id) {
  if (!id) return null;

  const db = await dbPromise;

  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE_NAME, "readonly");
    const request = tx.objectStore(TRACKS_STORE_NAME).get(id);

    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function getAllTracksFromDb() {
  const db = await dbPromise;

  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE_NAME, "readonly");
    const request = tx.objectStore(TRACKS_STORE_NAME).getAll();

    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

async function deleteTrackFromDb(trackId) {
  const db = await dbPromise;
  await navigator.locks.request(MARKERS_STORAGE_KEY, async () => {
    await commitTrackChanges(db, ({ store, writeStorage, fail }) => {
      const request = store.delete(trackId);
      request.onsuccess = () => {
        try {
          const latest = loadMarkersByTrack();
          delete latest[trackId];
          writeStorage(MARKERS_STORAGE_KEY, JSON.stringify(latest));
          const state = loadInitialSyncState();
          if (state?.tracks[trackId]) {
            state.tracks[trackId].deleted = true;
            writeStorage(INITIAL_TRACKS_SYNC_KEY, JSON.stringify(state));
          }
          if (localStorage.getItem(LAST_TRACK_KEY) === trackId) writeStorage(LAST_TRACK_KEY, null);
        } catch (error) {
          fail(error);
        }
      };
    });
    markersByTrack = loadMarkersByTrack();
  });
}

async function renameSavedTrack(track, enteredName) {
  cancelTrackSwitch(true);
  if (enteredName === undefined) {
    enteredName = prompt("Название трека в приложении", getTrackDisplayName(track));
  }
  if (enteredName === null) return;

  const displayName = enteredName.trim();
  if (!displayName) {
    alert("Введи название трека.");
    return;
  }

  try {
    const db = await dbPromise;
    const renamedTrack = await new Promise((resolve, reject) => {
      const tx = db.transaction(TRACKS_STORE_NAME, "readwrite");
      const store = tx.objectStore(TRACKS_STORE_NAME);
      const request = store.get(track.id);
      let updatedTrack = null;

      request.onsuccess = () => {
        if (!request.result) return;

        updatedTrack = { ...request.result, displayName };
        store.put(updatedTrack);
      };

      tx.oncomplete = () => resolve(updatedTrack);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });

    if (renamedTrack) {
      updateCachedTrack(renamedTrack);
      if (track.id === currentTrackId) {
        setDisplayedTrackName(renamedTrack.name, renamedTrack.displayName);
        updateMediaSessionTrack(renamedTrack);
        renameTrackName.value = getTrackDisplayName(renamedTrack);
      }
    }
    await renderSavedTracks(false);
  } catch {
    alert("Не удалось сохранить название трека. Попробуй ещё раз.");
  }
}

function updateCachedTrack(track) {
  const index = savedTracks.findIndex((saved) => saved.id === track.id);
  if (previousTrackPosition?.id === track.id && savedTracks[index]?.initialAudioHash !== track.initialAudioHash) {
    clearTimeout(previousTrackTimer);
    previousTrackPosition = null;
  }
  if (index >= 0) {
    savedTracks[index] = track;
  } else {
    savedTracks.push(track);
  }
}

async function renderSavedTracks(refresh = true) {
  if (!trackList || !tracksCount) return;

  try {
    if (refresh) savedTracks = await getAllTracksFromDb();
    savedTracks.sort((a, b) => String(b.savedAt || "").localeCompare(String(a.savedAt || "")));
    const tracks = savedTracks;

    tracksCount.textContent = `${tracks.length} шт.`;
    emptyInitialTracksButton.hidden = tracks.length !== 0;
    trackList.innerHTML = "";

    if (tracks.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "Нет треков.";
      trackList.appendChild(empty);
      return;
    }

    tracks.forEach((track) => {
      const row = document.createElement("div");
      row.className = "track-row";
      row.classList.toggle("is-current", track.id === currentTrackId);
      row.tabIndex = 0;
      row.setAttribute("role", "button");
      const displayName = getTrackDisplayName(track);
      row.setAttribute("aria-label", `Открыть трек ${displayName}`);

      const openTrack = () => {
        trackSelectionVersion += 1;
        if (track.id !== currentTrackId) setAudioFromTrack(track, true);
        showView("track");
      };
      row.addEventListener("click", openTrack);
      row.addEventListener("keydown", (event) => {
        if (event.target === row && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          openTrack();
        }
      });

      const art = document.createElement("span");
      art.className = "track-art";
      art.setAttribute("aria-hidden", "true");
      art.textContent = "♪";

      const title = document.createElement("div");
      title.className = "marker-label";
      title.title = displayName;
      title.textContent = displayName;

      const actions = createActionMenu("Действия с треком", [
        {
          label: "Переименовать",
          className: "ghost",
          onClick: () => renameSavedTrack(track)
        },
        {
          label: "Удалить",
          className: "danger",
          onClick: () => confirmTrackDeletion(track)
        }
      ]);

      row.append(art, title, actions.button, actions.menu);
      trackList.appendChild(row);
    });
  } catch {
    trackList.innerHTML = "";
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Не удалось прочитать список сохранённых треков.";
    trackList.appendChild(empty);
  }
}

async function confirmTrackDeletion(track) {
  if (confirm(`Удалить трек “${getTrackDisplayName(track)}” и его метки из браузера?`)) {
    try {
      await deleteSavedTrack(track.id);
    } catch {
      alert("Не удалось удалить трек. Попробуй ещё раз.");
    }
  }
}

async function deleteSavedTrack(trackId) {
  if (trackId === currentTrackId) trackSelectionVersion += 1;
  cancelTrackSwitch(trackId !== currentTrackId);
  await deleteTrackFromDb(trackId);
  savedTracks = savedTracks.filter((track) => track.id !== trackId);
  if (pendingTrackSwitch?.track?.id === trackId) cancelTrackSwitch(true);

  if (previousTrackPosition?.id === trackId) {
    clearTimeout(previousTrackTimer);
    previousTrackPosition = null;
  }

  if (trackId === currentTrackId) {
    localStorage.removeItem(LAST_TRACK_KEY);
    currentTrackId = null;

    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = null;
    }

    playbackStartTime = 0;
    currentFileName = "";
    audio.removeAttribute("src");
    audio.load();
    updateMediaSessionTrack(null);
    setDisplayedTrackName("");
    updatePlayerTime();
    showView("library");
  }

  await renderSavedTracks(false);
  renderMarkers();
}

function getTrackBlob(track) {
  if (track.blob) {
    return track.blob;
  }

  if (track.data) {
    return new Blob([track.data], { type: track.type || "audio/mpeg" });
  }

  throw new Error("У сохранённого трека нет аудиоданных.");
}

function getResumePosition(trackId) {
  return previousTrackPosition?.id === trackId && Date.now() < previousTrackPosition.expiresAt
    ? previousTrackPosition.time
    : 0;
}

function activateAudioTrack(track, shouldPlay, startTime, isSaved = false) {
  cancelTrackSwitch();
  markersDismissArmed = false;
  dismissGesture = null;
  const url = URL.createObjectURL(getTrackBlob(track));
  if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
  currentObjectUrl = url;
  currentTrackId = track.id;
  localStorage.setItem(LAST_TRACK_KEY, currentTrackId);
  playbackStartTime = startTime;
  currentFileName = track.name;
  activeInitialAudioHash = track.initialAudioHash || null;
  activeTrackIsSaved = isSaved;
  clearMarkerDraft();
  markerForm.open = false;
  audio.src = currentObjectUrl;
  audio.load();
  updateMediaSessionTrack(track);
  if (shouldPlay) {
    audio.play().catch(() => {
      // Браузер может потребовать отдельного нажатия Play.
    });
  }
  setDisplayedTrackName(track.name, track.displayName);
  renderMarkers();
  updatePlayPauseButton();
}

function refreshActiveInitialAudio(shouldPlay = !audio.paused) {
  const track = savedTracks.find((saved) => saved.id === currentTrackId);
  if (!currentObjectUrl || !activeTrackIsSaved || !track?.initialAudioHash) return false;
  if (track.initialAudioHash === activeInitialAudioHash) {
    currentFileName = track.name;
    setDisplayedTrackName(track.name, track.displayName);
    updateMediaSessionTrack(track);
    return false;
  }
  activateAudioTrack(track, shouldPlay, playbackStartTime || audio.currentTime, true);
  return true;
}

function setAudioFromTrack(track, shouldPlay = true, startTime = getResumePosition(track.id)) {
  trackSelectionVersion += 1;
  activateAudioTrack(track, shouldPlay, startTime, true);
  updateCachedTrack(track);
  renderSavedTracks(false);
}

async function restoreLastTrack() {
  if (!currentTrackId) {
    setDisplayedTrackName("");
    return;
  }

  try {
    const track = await getTrackFromDb(currentTrackId);

    if (!track) {
      setDisplayedTrackName("");
      currentTrackId = null;
      localStorage.removeItem(LAST_TRACK_KEY);
      return;
    }

    setAudioFromTrack(track, false);
  } catch {
    setDisplayedTrackName("");
  }
}

function renderMarkers() {
  const markers = getCurrentMarkers();
  markers.sort((a, b) => a.time - b.time);

  markersCount.textContent = `${markers.length} шт.`;
  markerList.innerHTML = "";

  if (!currentTrackId) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Нет выбранного трека.";
    markerList.appendChild(empty);
    return;
  }

  if (markers.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Нет меток.";
    markerList.appendChild(empty);
    return;
  }

  markers.forEach((marker) => {
    const row = document.createElement("div");
    row.className = "marker";
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.setAttribute("aria-label", `Перейти к метке ${marker.label}`);

    row.addEventListener("click", () => jumpTo(marker.time));

    row.addEventListener("keydown", (event) => {
      if (event.target === row && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        jumpTo(marker.time);
      }
    });

    const time = document.createElement("div");
    time.className = "marker-time";
    time.textContent = formatTime(marker.time);

    const label = document.createElement("div");
    label.className = "marker-label";
    label.title = marker.label;
    label.textContent = marker.label || "Без названия";

    const actions = createActionMenu("Изменить или удалить метку", [
      {
        label: "Изменить",
        className: "ghost",
        onClick: () => editMarker(marker)
      },
      {
        label: "Удалить",
        className: "danger",
        onClick: () => removeMarker(marker)
      }
    ]);

    row.append(time, label, actions.button, actions.menu);
    markerList.appendChild(row);
  });
}

function jumpTo(time) {
  if (!audio.src) {
    alert("Сначала выбери MP3-файл.");
    return;
  }

  audio.currentTime = Math.max(0, (Number(time) || 0) - preRollValue);

  audio.play().catch(() => {
    // На некоторых телефонах браузер может запретить автозапуск.
  });
}

function clearMarkerDraft() {
  editingMarker = null;
  markerDraftVersion += 1;
  markerLabel.value = "";
  markerTime.value = "";
  addMarker.textContent = "Добавить метку";
}

function findMarkerIndex(markers, marker) {
  return markers.findIndex((saved) => saved.label === marker.label && saved.time === marker.time && (!marker.id || saved.id === marker.id));
}

async function addOrUpdateMarker() {
  if (!currentTrackId) {
    alert("Сначала выбери MP3-файл, чтобы сохранить метку для конкретного трека.");
    return;
  }
  const trackId = currentTrackId;
  const draftVersion = markerDraftVersion;
  const edit = editingMarker;
  const label = markerLabel.value.trim() || "Без названия";
  const time = Number(markerTime.value);
  if (!Number.isFinite(time) || time < 0) {
    alert("Введи корректную секунду, например 72 или 72.5.");
    return;
  }
  const marker = {
    label,
    time: Number(time.toFixed(1)),
    id: edit?.marker.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()))
  };
  const controls = [addMarker, clearForm, markerLabel, markerTime, useCurrentTime];
  controls.forEach((control) => { control.disabled = true; });
  try {
    await updateMarkers((latest) => {
      const markers = latest[trackId] || [];
      if (edit) {
        const index = findMarkerIndex(markers, edit.marker);
        if (index < 0) throw new Error("Метка уже изменена или удалена. Открой её заново.");
        markers[index] = marker;
      } else {
        markers.push(marker);
      }
      latest[trackId] = markers;
      return latest;
    });
    if (currentTrackId === trackId && markerDraftVersion === draftVersion) clearMarkerDraft();
  } catch (error) {
    alert(`Не удалось сохранить метку. ${error.message}`);
  } finally {
    controls.forEach((control) => { control.disabled = false; });
  }
}

function editMarker(marker) {
  editingMarker = { trackId: currentTrackId, marker };
  markerDraftVersion += 1;
  markerLabel.value = marker.label;
  markerTime.value = marker.time;
  addMarker.textContent = "Сохранить метку";
  markerForm.open = true;
  markerLabel.focus();
}

async function removeMarker(marker) {
  const trackId = currentTrackId;
  try {
    await updateMarkers((latest) => {
      const markers = latest[trackId] || [];
      const index = findMarkerIndex(markers, marker);
      if (index >= 0) markers.splice(index, 1);
      latest[trackId] = markers;
      return latest;
    });
    if (editingMarker?.trackId === trackId && findMarkerIndex([marker], editingMarker.marker) >= 0) clearMarkerDraft();
  } catch {
    alert("Не удалось удалить метку. Попробуй ещё раз.");
  }
}

function seekToPercent(percent) {
  if (!audio.src || !Number.isFinite(audio.duration) || audio.duration <= 0) {
    return;
  }

  audio.currentTime = Math.max(0, Math.min(audio.duration, audio.duration * percent / 100));
  updatePlayerTime();
}

function seekToPointer(event) {
  if (event.pointerId !== seekPointerId) return;

  event.preventDefault();
  const rect = progressBar.getBoundingClientRect();
  seekToPercent((event.clientX - rect.left) / rect.width * 100);
}

function finishSeeking(event) {
  if (event.pointerId === seekPointerId) seekPointerId = null;
}

function updatePlayerTime() {
  currentTimeEl.textContent = formatTime(audio.currentTime);
  durationEl.textContent = formatTime(audio.duration);

  const canSeek = Boolean(audio.src) && Number.isFinite(audio.duration) && audio.duration > 0;
  const percent = canSeek ? Math.min(100, Math.max(0, audio.currentTime / audio.duration * 100)) : 0;

  progressBar.disabled = !canSeek;
  progressBar.value = String(percent);
  progressBar.style.setProperty("--progress", `${percent}%`);
  progressBar.setAttribute("aria-valuetext", `${currentTimeEl.textContent} из ${durationEl.textContent}`);
}

function updatePlayPauseButton() {
  const isPlaying = Boolean(audio.src) && !audio.paused;
  [playPauseButton, miniPlayPauseButton].forEach((button) => {
    button.classList.toggle("is-pause", isPlaying);
    button.setAttribute("aria-label", isPlaying ? "Пауза" : "Продолжить");
    button.title = isPlaying ? "Пауза" : "Продолжить";
  });
  miniPlayer.hidden = document.body.dataset.view !== "library" || !audio.src;
}

function togglePlayback() {
  if (!audio.src) {
    alert("Сначала выбери трек.");
    return;
  }

  if (audio.paused) {
    const source = currentObjectUrl;
    audio.play().catch((error) => {
      if (error.name !== "AbortError" && source === currentObjectUrl) {
        alert("Не удалось запустить трек. Попробуй нажать Play в плеере.");
      }
    });
  } else {
    audio.pause();
  }
}

function downloadFile(url, fileName) {
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function exportMarkersToJson() {
  markersByTrack = loadMarkersByTrack();
  const data = JSON.stringify({
    version: 2,
    currentTrackId,
    markersByTrack
  }, null, 2);

  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  downloadFile(url, "beatmarks-markers.json");
  URL.revokeObjectURL(url);
}

function importMarkersFromJson(file) {
  const targetTrackId = currentTrackId;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (Array.isArray(parsed)) {
        if (!targetTrackId || !isMarkerList(parsed)) throw new Error("Неверный формат меток.");
        await updateMarkers((latest) => {
          latest[targetTrackId] = parsed;
          return latest;
        });
      } else {
        if (!parsed || typeof parsed !== "object" || !isMarkersByTrack(parsed.markersByTrack)) throw new Error("Неверный формат JSON.");
        await updateMarkers(() => parsed.markersByTrack);
      }
    } catch {
      alert("Не удалось импортировать JSON. Проверь формат файла.");
    }
  };
  reader.onerror = () => alert("Не удалось прочитать JSON-файл.");
  reader.readAsText(file);
}

function updateSideMenu() {
  const trackIsOpen = document.body.dataset.view === "track";
  menuTitle.textContent = trackIsOpen ? "Меню трека" : "Библиотека";
  openMenu.setAttribute("aria-label", trackIsOpen ? "Открыть меню трека" : "Открыть меню библиотеки");
  librarySettings.hidden = trackIsOpen;
  trackSettings.hidden = !trackIsOpen;
  jsonActions.hidden = !trackIsOpen;
  const track = savedTracks.find((saved) => saved.id === currentTrackId);
  renameTrackName.value = track ? getTrackDisplayName(track) : "";
  renameTrackName.disabled = !track;
  saveTrackName.disabled = !track;
  deleteCurrentTrack.disabled = !track;
  downloadTrackButton.disabled = !currentObjectUrl || !currentFileName;
}

function setMenuBackgroundInert(inert) {
  document.querySelectorAll(".topbar, #libraryView, #trackView, #miniPlayer, #playerDock").forEach((element) => {
    element.inert = inert;
  });
}

function openSideMenu() {
  cancelTrackSwitch(true);
  dismissGesture = null;
  markersDismissArmed = false;
  updateSideMenu();
  sideMenu.inert = false;
  sideMenu.classList.add("open");
  menuBackdrop.classList.add("open");
  openMenu.setAttribute("aria-expanded", "true");
  closeMenu.focus({ preventScroll: true });
  setMenuBackgroundInert(true);
}

function closeSideMenu() {
  const wasOpen = sideMenu.classList.contains("open");
  sideMenu.classList.remove("open");
  menuBackdrop.classList.remove("open");
  openMenu.setAttribute("aria-expanded", "false");
  setMenuBackgroundInert(false);
  if (wasOpen) openMenu.focus({ preventScroll: true });
  sideMenu.inert = true;
}

function setTrackSwitchBusy(busy) {
  miniPlayer.setAttribute("aria-busy", String(busy));
  [miniPrevTrack, miniNextTrack, miniPlayPauseButton, openCurrentTrack, prevTrack, nextTrack].forEach((button) => {
    button.disabled = busy;
  });
}

function cancelTrackSwitch(resumePrevious = false) {
  const transition = pendingTrackSwitch;
  if (!transition) return;

  pendingTrackSwitch = null;
  miniSwipeGesture = null;
  delete miniTrackContent.dataset.switchPhase;
  miniTrackName.textContent = trackName.textContent;
  setTrackSwitchBusy(false);

  if (resumePrevious && transition.fromId === currentTrackId) {
    const refreshed = refreshActiveInitialAudio(transition.wasPlaying);
    if (!refreshed && transition.wasPlaying) {
      audio.play().catch(() => {
        // Оставляем возможность продолжить трек кнопкой воспроизведения.
      });
    }
  }
}

function completeTrackSwitch() {
  const transition = pendingTrackSwitch;
  if (!transition) return;

  const track = savedTracks.find((saved) => saved.id === transition.track.id);
  if (!track) {
    cancelTrackSwitch(true);
    return;
  }
  const startTime = track.initialAudioHash === transition.track.initialAudioHash ? transition.startTime : 0;
  setAudioFromTrack(track, true, startTime);
  clearTimeout(previousTrackTimer);
  const previous = savedTracks.find((saved) => saved.id === transition.fromId);
  if ((previous?.initialAudioHash || null) !== transition.fromAudioHash) {
    previousTrackPosition = null;
    return;
  }
  previousTrackPosition = {
    id: transition.fromId,
    time: transition.stopTime,
    expiresAt: Date.now() + TRACK_RETURN_WINDOW_MS
  };
  previousTrackTimer = setTimeout(() => {
    previousTrackPosition = null;
  }, TRACK_RETURN_WINDOW_MS);
}

function switchTrack(direction) {
  if (pendingTrackSwitch) return;
  trackSelectionVersion += 1;

  const transition = { fromId: currentTrackId, fromAudioHash: activeInitialAudioHash };
  pendingTrackSwitch = transition;
  setTrackSwitchBusy(true);

  try {
    const tracks = savedTracks;
    if (tracks.length === 0) {
      cancelTrackSwitch();
      alert("Сначала добавь трек.");
      return;
    }

    const currentIndex = Math.max(0, tracks.findIndex((track) => track.id === currentTrackId));
    transition.track = tracks[(currentIndex + direction + tracks.length) % tracks.length];
    if (transition.track.id === currentTrackId) {
      cancelTrackSwitch();
      return;
    }

    transition.startTime = getResumePosition(transition.track.id);
    transition.wasPlaying = !audio.paused;
    audio.pause();
    transition.stopTime = playbackStartTime || audio.currentTime;

    if (document.body.dataset.view === "library") {
      miniTrackContent.style.setProperty("--switch-direction", String(direction));
      miniTrackContent.dataset.switchPhase = "out";
    } else {
      completeTrackSwitch();
    }
  } catch (error) {
    cancelTrackSwitch(true);
    console.error("Ошибка переключения трека:", error);
    alert("Не удалось переключить трек. Попробуй ещё раз.");
  }
}

addTrackButton.addEventListener("click", () => {
  cancelTrackSwitch(true);
  audioFile.click();
});

audioFile.addEventListener("change", async () => {
  const file = audioFile.files && audioFile.files[0];
  if (!file) return;
  audioFile.value = "";
  const selectionVersion = ++trackSelectionVersion;
  const generation = libraryGeneration;
  setDisplayedTrackName("Сохраняю файл...");
  let track;
  try {
    track = await saveTrackToDb(file, generation);
  } catch (error) {
    console.error("Ошибка сохранения MP3:", error);
    if (selectionVersion !== trackSelectionVersion || generation !== libraryGeneration) return;
    alert(`Не удалось сохранить MP3 в браузере. Причина: ${error.message}`);
    const id = makeTrackId(file);
    const displayName = savedTracks.find((saved) => saved.id === id)?.displayName;
    activateAudioTrack({ id, name: file.name, displayName, blob: file }, true, 0);
    showView("track");
    return;
  }
  if (!track || generation !== libraryGeneration) return;
  updateCachedTrack(track);
  await renderSavedTracks(false);
  if (selectionVersion === trackSelectionVersion) {
    setAudioFromTrack(track, true);
    showView("track");
  }
});

audio.addEventListener("timeupdate", updatePlayerTime);
audio.addEventListener("loadedmetadata", () => {
  if (playbackStartTime > 0) {
    audio.currentTime = Math.min(playbackStartTime, audio.duration);
    playbackStartTime = 0;
  }
  updatePlayerTime();
});
audio.addEventListener("durationchange", updatePlayerTime);

audio.addEventListener("play", updatePlayPauseButton);
audio.addEventListener("pause", updatePlayPauseButton);
audio.addEventListener("ended", updatePlayPauseButton);

playPauseButton.addEventListener("click", togglePlayback);
miniPlayPauseButton.addEventListener("click", togglePlayback);
miniPrevTrack.addEventListener("click", () => switchTrack(-1));
miniNextTrack.addEventListener("click", () => switchTrack(1));

miniTrackContent.addEventListener("animationend", (event) => {
  if (event.target !== miniTrackContent || !pendingTrackSwitch) return;

  if (event.animationName === "switch-track-out" && miniTrackContent.dataset.switchPhase === "out") {
    const track = pendingTrackSwitch.track;
    miniTrackName.textContent = getTrackDisplayName(track);
    miniTrackContent.dataset.switchPhase = "in";
  } else if (event.animationName === "switch-track-in" && miniTrackContent.dataset.switchPhase === "in") {
    completeTrackSwitch();
  }
});

miniPlayer.addEventListener("touchstart", (event) => {
  miniSwipeGesture = null;
  if (miniPlayer.hidden || pendingTrackSwitch || sideMenu.classList.contains("open") || event.touches.length !== 1) return;

  const touch = event.touches[0];
  miniSwipeGesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
}, { passive: true });

miniPlayer.addEventListener("touchend", (event) => {
  const gesture = miniSwipeGesture;
  miniSwipeGesture = null;
  if (!gesture) return;

  const touch = Array.from(event.changedTouches).find((item) => item.identifier === gesture.id);
  if (!touch) return;

  const distanceX = touch.clientX - gesture.x;
  const distanceY = Math.abs(touch.clientY - gesture.y);
  if (Math.abs(distanceX) >= 48 && Math.abs(distanceX) > distanceY * 1.5) {
    event.preventDefault();
    switchTrack(distanceX < 0 ? 1 : -1);
  }
}, { passive: false });

miniPlayer.addEventListener("touchcancel", () => {
  miniSwipeGesture = null;
}, { passive: true });
openCurrentTrack.addEventListener("click", () => {
  trackSelectionVersion += 1;
  showView("track");
});
backToLibrary.addEventListener("click", dismissTrackView);

trackView.addEventListener("animationend", (event) => {
  if (event.target !== trackView) return;

  if (event.animationName === "reveal-track") {
    document.body.classList.remove("is-opening-track");
  } else if (event.animationName === "dismiss-track" && document.body.classList.contains("is-dismissing-track")) {
    showView("library");
  }
});

progressBar.addEventListener("input", () => {
  seekToPercent(progressBar.valueAsNumber);
});

progressBar.addEventListener("pointerdown", (event) => {
  if (progressBar.disabled || !event.isPrimary || event.button !== 0 || seekPointerId !== null) return;

  seekPointerId = event.pointerId;
  progressBar.focus({ preventScroll: true });
  progressBar.setPointerCapture(event.pointerId);
  seekToPointer(event);
});

progressBar.addEventListener("pointermove", seekToPointer);
progressBar.addEventListener("pointerup", (event) => {
  seekToPointer(event);
  finishSeeking(event);
});
progressBar.addEventListener("pointercancel", finishSeeking);
progressBar.addEventListener("lostpointercapture", finishSeeking);

useCurrentTime.addEventListener("click", () => {
  markerTime.value = Number(audio.currentTime || 0).toFixed(1);
});

addMarker.addEventListener("click", addOrUpdateMarker);

clearForm.addEventListener("click", clearMarkerDraft);

back5.addEventListener("click", () => {
  audio.currentTime = Math.max(0, (audio.currentTime || 0) - 5);
});

forward5.addEventListener("click", () => {
  audio.currentTime = Math.min(audio.duration || Infinity, (audio.currentTime || 0) + 5);
});

prevTrack.addEventListener("click", () => switchTrack(-1));
nextTrack.addEventListener("click", () => switchTrack(1));
openMenu.addEventListener("click", openSideMenu);
closeMenu.addEventListener("click", closeSideMenu);
menuBackdrop.addEventListener("click", closeSideMenu);

renameTrackForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const track = savedTracks.find((saved) => saved.id === currentTrackId);
  if (!track) return;

  saveTrackName.disabled = true;
  try {
    await renameSavedTrack(track, renameTrackName.value);
  } finally {
    saveTrackName.disabled = false;
  }
});

downloadTrackButton.addEventListener("click", () => {
  if (!currentObjectUrl || !currentFileName) return;

  const fileName = /\.[^/.]+$/.test(currentFileName) ? currentFileName : `${currentFileName}.mp3`;
  downloadFile(currentObjectUrl, fileName);
});

deleteCurrentTrack.addEventListener("click", async () => {
  const track = savedTracks.find((saved) => saved.id === currentTrackId);
  if (track) await confirmTrackDeletion(track);
});

resetTracksButton.addEventListener("click", resetTracksToDefaults);

preRollSeconds.addEventListener("input", () => {
  savePreRollValue(preRollSeconds.value);
});

emptyInitialTracksButton.addEventListener("click", initializeInitialTracks);
loadInitialTracksButton.addEventListener("click", initializeInitialTracks);

exportMarkers.addEventListener("click", exportMarkersToJson);

importMarkersButton.addEventListener("click", () => {
  importMarkersInput.click();
});

jsonFormatButton.addEventListener("click", () => {
  jsonFormatHelp.hidden = !jsonFormatHelp.hidden;
  jsonFormatButton.setAttribute("aria-expanded", String(!jsonFormatHelp.hidden));
});

importMarkersInput.addEventListener("change", () => {
  const file = importMarkersInput.files && importMarkersInput.files[0];

  if (file) importMarkersFromJson(file);

  importMarkersInput.value = "";
});

document.addEventListener("touchstart", (event) => {
  dismissGesture = null;
  if (document.body.dataset.view !== "track" || document.body.classList.contains("is-opening-track") || sideMenu.classList.contains("open") || event.touches.length !== 1) {
    markersDismissArmed = false;
    return;
  }

  const inMarkers = markersArea.contains(event.target);
  if (!inMarkers) markersDismissArmed = false;
  const touch = event.touches[0];
  dismissGesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY, inMarkers };
}, { passive: true });

document.addEventListener("touchend", (event) => {
  const gesture = dismissGesture;
  dismissGesture = null;
  if (!gesture) return;

  const touch = Array.from(event.changedTouches).find((item) => item.identifier === gesture.id);
  if (!touch) {
    markersDismissArmed = false;
    return;
  }

  const distanceX = Math.abs(touch.clientX - gesture.x);
  const distanceY = touch.clientY - gesture.y;
  if (distanceY >= 72 && distanceY > distanceX * 1.5) {
    if (gesture.inMarkers && !markersDismissArmed) {
      markersDismissArmed = true;
      return;
    }
    markersDismissArmed = false;
    dismissTrackView();
  } else {
    markersDismissArmed = false;
  }
}, { passive: true });

document.addEventListener("touchcancel", () => {
  dismissGesture = null;
  markersDismissArmed = false;
}, { passive: true });

document.addEventListener("click", closeAllActionMenus);

document.addEventListener("keydown", (event) => {
  if (event.key === "Tab" && sideMenu.classList.contains("open")) {
    const controls = [...sideMenu.querySelectorAll("button:not(:disabled), input:not(:disabled), [tabindex='0']")].filter((element) => element.getClientRects().length > 0);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!controls.includes(document.activeElement)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
  if (event.key === "Escape") {
    closeAllActionMenus();
    closeSideMenu();
  }
});

const markersScroll = document.querySelector(".markers-scroll");
if (markersScroll) {
  markersScroll.addEventListener("wheel", (event) => {
    const atTop = markersScroll.scrollTop <= 0;
    const atBottom = Math.ceil(markersScroll.scrollTop + markersScroll.clientHeight) >= markersScroll.scrollHeight;

    if ((event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom)) {
      event.preventDefault();
      window.scrollBy({ top: event.deltaY, left: 0, behavior: "auto" });
    }
  }, { passive: false });
}

async function refreshStoredInitialTracks() {
  await navigator.locks.request(MARKERS_STORAGE_KEY, async () => {
    const state = loadInitialSyncState();
    for (const [id, version] of Object.entries(state?.tracks || {})) {
      if (!version.audioHash || version.deleted) continue;
      const cached = savedTracks.find((track) => track.id === id);
      if (cached?.initialAudioHash === version.audioHash && cached?.initialMarkersHash === version.markersHash
        && cached?.name === version.name && cached?.initialDisplayName === version.initialDisplayName) continue;
      const track = await getTrackFromDb(id);
      if (track) {
        updateCachedTrack(track);
      }
    }
    markersByTrack = loadMarkersByTrack();
    if (!pendingTrackSwitch) refreshActiveInitialAudio();
    await renderSavedTracks(false);
    renderMarkers();
  });
}

window.addEventListener("storage", (event) => {
  if (event.key === MARKERS_STORAGE_KEY || event.key === INITIAL_TRACKS_SYNC_KEY || event.key === null) {
    refreshStoredInitialTracks().catch((error) => console.error("Не удалось обновить данные другой вкладки:", error));
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") syncInitialTracksOnReturn();
});

window.addEventListener("pageshow", (event) => {
  if (event.persisted) syncInitialTracksOnReturn();
});
