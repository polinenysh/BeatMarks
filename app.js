const MARKERS_STORAGE_KEY = "beatmarks-markers-v2";
const TRACKS_DB_NAME = "beatmarks-audio-db";
const TRACKS_STORE_NAME = "tracks";
const INITIAL_TRACKS_STORE_NAME = "initialTracks";
const LAST_TRACK_KEY = "beatmarks-last-track-id";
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
let dbPromise = openTracksDb();

init();

async function init() {
  await restoreLastTrack();
  await renderSavedTracks();
  renderMarkers();
  updatePlayerTime();
  updatePlayPauseButton();
}

function showView(view) {
  cancelTrackSwitch(true);
  dismissGesture = null;
  markersDismissArmed = false;
  const trackIsOpen = view === "track";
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

function loadMarkersByTrack() {
  try {
    const raw = localStorage.getItem(MARKERS_STORAGE_KEY);
    if (!raw) return {};

    const parsed = JSON.parse(raw);

    if (Array.isArray(parsed)) {
      return { legacy: parsed };
    }

    if (!parsed || typeof parsed !== "object") return {};
    return parsed;
  } catch {
    return {};
  }
}

function saveMarkersByTrack() {
  localStorage.setItem(MARKERS_STORAGE_KEY, JSON.stringify(markersByTrack));
}

function openTracksDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(TRACKS_DB_NAME, 2);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(TRACKS_STORE_NAME)) {
        db.createObjectStore(TRACKS_STORE_NAME, { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains(INITIAL_TRACKS_STORE_NAME)) {
        db.createObjectStore(INITIAL_TRACKS_STORE_NAME, { keyPath: "id" });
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
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Не удалось загрузить ${url}.`);
  }
  return response;
}

async function loadInitialTrack(preset) {
  if (!preset || typeof preset.name !== "string" || !preset.name.trim() || !Number.isInteger(preset.size) || preset.size <= 0 || !Number.isFinite(preset.lastModified)) {
    throw new Error("Неверный формат каталога начальных треков.");
  }

  const [audioResponse, markersResponse] = await Promise.all([
    fetchInitialAsset(preset.audio),
    fetchInitialAsset(preset.markers)
  ]);
  const [data, markers] = await Promise.all([
    audioResponse.arrayBuffer(),
    markersResponse.json()
  ]);
  if (data.byteLength !== preset.size || !Array.isArray(markers) || markers.some((marker) => !marker || typeof marker.label !== "string" || !Number.isFinite(marker.time) || marker.time < 0)) {
    throw new Error("Неверный формат начального трека или меток.");
  }

  return {
    track: {
      id: makeTrackId(preset),
      name: preset.name,
      size: preset.size,
      type: "audio/mpeg",
      lastModified: preset.lastModified,
      savedAt: new Date().toISOString(),
      data
    },
    markers
  };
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
  [emptyInitialTracksButton, loadInitialTracksButton, resetTracksButton].forEach((button) => {
    button.disabled = busy;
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
    for (const preset of catalog) {
      const id = makeTrackId(preset);
      if (!await needsInitialTrack(id)) continue;

      const { track, markers } = await loadInitialTrack(preset);

      const addedTrack = await new Promise((resolve, reject) => {
        const tx = db.transaction([TRACKS_STORE_NAME, INITIAL_TRACKS_STORE_NAME], "readwrite");
        const tracks = tx.objectStore(TRACKS_STORE_NAME);
        const initialized = tx.objectStore(INITIAL_TRACKS_STORE_NAME);
        const request = tracks.getKey(id);
        let added = null;

        request.onsuccess = () => {
          if (request.result === undefined) {
            try {
              const savedMarkers = loadMarkersByTrack();
              if (!Object.hasOwn(savedMarkers, id)) {
                savedMarkers[id] = markers;
                localStorage.setItem(MARKERS_STORAGE_KEY, JSON.stringify(savedMarkers));
              }
            } catch {
              tx.abort();
              return;
            }

            added = track;
            tracks.add(added);
          }
          initialized.put({ id });
        };

        tx.oncomplete = () => resolve(added);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });

      markersByTrack = loadMarkersByTrack();
      if (addedTrack && !currentTrackId) {
        setAudioFromTrack(addedTrack, false);
      }
      await renderSavedTracks();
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

  setInitialTracksBusy(true);
  resetTracksButton.textContent = "Восстанавливаю…";
  try {
    const response = await fetchInitialAsset("./initial-tracks.json");
    const catalog = await response.json();
    if (!Array.isArray(catalog) || catalog.length === 0) {
      throw new Error("Начальный набор треков пуст или недоступен.");
    }

    const prepared = [];
    for (const preset of catalog) prepared.push(await loadInitialTrack(preset));
    const defaultMarkers = Object.fromEntries(prepared.map(({ track, markers }) => [track.id, markers]));
    if (Object.keys(defaultMarkers).length !== prepared.length) {
      throw new Error("В начальном наборе повторяются треки.");
    }

    const firstTrack = prepared[0].track;
    const serializedMarkers = JSON.stringify(defaultMarkers);
    const db = await dbPromise;
    const replacementStorage = [[MARKERS_STORAGE_KEY, serializedMarkers], [LAST_TRACK_KEY, firstTrack.id]];
    await new Promise((resolve, reject) => {
      const tx = db.transaction([TRACKS_STORE_NAME, INITIAL_TRACKS_STORE_NAME], "readwrite");
      let previousStorage = [];
      let failure = null;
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
        reject(failure || tx.error || new Error("Сброс треков отменён."));
      };

      try {
        const tracks = tx.objectStore(TRACKS_STORE_NAME);
        const initialized = tx.objectStore(INITIAL_TRACKS_STORE_NAME);
        tracks.clear();
        initialized.clear();
        let lastRequest;
        for (const { track } of prepared) {
          tracks.put(track);
          lastRequest = initialized.put({ id: track.id });
        }
        lastRequest.onsuccess = () => {
          try {
            previousStorage = replacementStorage.map(([key, value]) => [key, localStorage.getItem(key), value]);
            for (const [key, value] of replacementStorage) localStorage.setItem(key, value);
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
      } catch (error) {
        failure = error;
        tx.abort();
      }
    });

    audio.pause();
    clearTimeout(previousTrackTimer);
    previousTrackPosition = null;
    markersByTrack = defaultMarkers;
    savedTracks = prepared.map(({ track }) => track);
    markerForm.open = false;
    markerLabel.value = "";
    markerTime.value = "";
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

async function saveTrackToDb(file) {
  const db = await dbPromise;
  const fileBuffer = await file.arrayBuffer();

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

  return new Promise((resolve, reject) => {
    const tx = db.transaction([TRACKS_STORE_NAME, INITIAL_TRACKS_STORE_NAME], "readwrite");
    tx.objectStore(TRACKS_STORE_NAME).delete(trackId);
    tx.objectStore(INITIAL_TRACKS_STORE_NAME).put({ id: trackId });

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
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
    await renderSavedTracks();
  } catch {
    alert("Не удалось сохранить название трека. Попробуй ещё раз.");
  }
}

function updateCachedTrack(track) {
  const index = savedTracks.findIndex((saved) => saved.id === track.id);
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
    await deleteSavedTrack(track.id);
  }
}

async function deleteSavedTrack(trackId) {
  cancelTrackSwitch(trackId !== currentTrackId);
  await deleteTrackFromDb(trackId);
  savedTracks = savedTracks.filter((track) => track.id !== trackId);
  if (pendingTrackSwitch?.track?.id === trackId) cancelTrackSwitch(true);

  if (previousTrackPosition?.id === trackId) {
    clearTimeout(previousTrackTimer);
    previousTrackPosition = null;
  }

  delete markersByTrack[trackId];
  saveMarkersByTrack();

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

  await renderSavedTracks();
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

function setAudioFromTrack(track, shouldPlay = true, startTime = getResumePosition(track.id)) {
  cancelTrackSwitch();
  markersDismissArmed = false;
  dismissGesture = null;
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
  }

  currentObjectUrl = URL.createObjectURL(getTrackBlob(track));
  currentTrackId = track.id;
  localStorage.setItem(LAST_TRACK_KEY, currentTrackId);

  playbackStartTime = startTime;
  currentFileName = track.name;
  audio.src = currentObjectUrl;
  audio.load();
  updateMediaSessionTrack(track);

  if (shouldPlay) {
    audio.play().catch(() => {
      // Браузер может запретить автозапуск.
    });
  }

  updateCachedTrack(track);
  setDisplayedTrackName(track.name, track.displayName);

  if (!markersByTrack[currentTrackId]) {
    markersByTrack[currentTrackId] = [];
  }

  saveMarkersByTrack();
  renderMarkers();
  renderSavedTracks(false);
  updatePlayPauseButton();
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

  markers.forEach((marker, index) => {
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
        onClick: () => editMarker(index)
      },
      {
        label: "Удалить",
        className: "danger",
        onClick: () => removeMarker(index)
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

function addOrUpdateMarker() {
  if (!currentTrackId) {
    alert("Сначала выбери MP3-файл, чтобы сохранить метку для конкретного трека.");
    return;
  }

  const label = markerLabel.value.trim() || "Без названия";
  const time = Number(markerTime.value);

  if (!Number.isFinite(time) || time < 0) {
    alert("Введи корректную секунду, например 72 или 72.5.");
    return;
  }

  const markers = getCurrentMarkers();

  markers.push({
    label,
    time: Number(time.toFixed(1)),
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now())
  });

  markerLabel.value = "";
  markerTime.value = "";

  saveMarkersByTrack();
  renderMarkers();
}

function editMarker(index) {
  const markers = getCurrentMarkers();
  const marker = markers[index];

  if (!marker) return;

  markerLabel.value = marker.label;
  markerTime.value = marker.time;

  markers.splice(index, 1);

  saveMarkersByTrack();
  renderMarkers();
  markerForm.open = true;
  markerLabel.focus();
}

function removeMarker(index) {
  const markers = getCurrentMarkers();
  const marker = markers[index];

  if (!marker) return;
  markers.splice(index, 1);

  saveMarkersByTrack();
  renderMarkers();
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
    audio.play().catch(() => {
      alert("Не удалось запустить трек. Попробуй нажать Play в плеере.");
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
  const reader = new FileReader();

  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));

      if (Array.isArray(parsed)) {
        if (!currentTrackId) {
          alert("Сначала выбери MP3-файл, затем импортируй старый JSON со списком меток.");
          return;
        }

        markersByTrack[currentTrackId] = parsed;
      } else if (parsed && typeof parsed === "object" && parsed.markersByTrack) {
        markersByTrack = parsed.markersByTrack;
      } else {
        throw new Error("Неверный формат JSON.");
      }

      saveMarkersByTrack();
      renderMarkers();
    } catch {
      alert("Не удалось импортировать JSON. Проверь формат файла.");
    }
  };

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

function openSideMenu() {
  cancelTrackSwitch(true);
  dismissGesture = null;
  markersDismissArmed = false;
  updateSideMenu();
  sideMenu.classList.add("open");
  menuBackdrop.classList.add("open");
}

function closeSideMenu() {
  sideMenu.classList.remove("open");
  menuBackdrop.classList.remove("open");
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

  if (resumePrevious && transition.wasPlaying && transition.fromId === currentTrackId) {
    audio.play().catch(() => {
      // Оставляем возможность продолжить трек кнопкой воспроизведения.
    });
  }
}

function completeTrackSwitch() {
  const transition = pendingTrackSwitch;
  if (!transition) return;

  setAudioFromTrack(transition.track, true, transition.startTime);
  clearTimeout(previousTrackTimer);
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

  const transition = { fromId: currentTrackId };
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

  try {
    setDisplayedTrackName("Сохраняю файл...");

    const track = await saveTrackToDb(file);

    setAudioFromTrack(track, true);
    showView("track");
    await renderSavedTracks();
  } catch (error) {
    console.error("Ошибка сохранения MP3:", error);

    alert(`Не удалось сохранить MP3 в браузере. Причина: ${error && error.message ? error.message : "неизвестная ошибка"}`);

    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
    }

    currentObjectUrl = URL.createObjectURL(file);
    currentTrackId = makeTrackId(file);
    localStorage.setItem(LAST_TRACK_KEY, currentTrackId);

    cancelTrackSwitch();
    playbackStartTime = 0;
    currentFileName = file.name;
    audio.src = currentObjectUrl;
    audio.load();
    updateMediaSessionTrack({ name: file.name });

    audio.play().catch(() => {
      // Браузер может запретить автозапуск.
    });

    setDisplayedTrackName(file.name);
    showView("track");
    renderMarkers();
    await renderSavedTracks();
    updatePlayPauseButton();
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
openCurrentTrack.addEventListener("click", () => showView("track"));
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

clearForm.addEventListener("click", () => {
  markerLabel.value = "";
  markerTime.value = "";
});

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
