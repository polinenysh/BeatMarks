const path = require("node:path");
const { createHash } = require("node:crypto");
const { copyFile, readFile } = require("node:fs/promises");
const {
  test, expect, root, catalog, loadLibrary, trackTitle, trackRow, openTrack, readyAudio,
  pauseAudio, showLibrary, openSideMenu, importJson, markerStorage, selectedId, observeTrackReads, seekPercent, swipe
} = require("./helpers.cjs");

const loco = "Loco.mp3";
const initialSyncKey = "beatmarks-initial-tracks-sync-v1";
const rotate = catalog.find((track) => track.audio === "./tracks/rotate.mp3");

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

async function loadRotateVersion(page, variant = "current") {
  const [currentAudio, currentMarkers] = await Promise.all([
    readFile(path.join(root, rotate.audio)), readFile(path.join(root, rotate.markers))
  ]);
  let oldAudio = currentAudio;
  if (variant === "audio") {
    oldAudio = Buffer.from(currentAudio);
    oldAudio[oldAudio.length - 1] ^= 1;
  } else if (variant === "both") {
    oldAudio = await readFile(path.join(root, "tracks/loco.mp3"));
  }
  const oldMarkers = variant === "json" || variant === "both"
    ? Buffer.from(JSON.stringify([{ label: "начало", time: 12 }])) : currentMarkers;
  const entries = [rotate];
  await page.route("**/initial-tracks.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(entries) }));
  await page.route("**/tracks/rotate.mp3", (route) => route.fulfill({ contentType: "audio/mpeg", body: oldAudio }));
  await page.route("**/tracks/rotate.json", (route) => route.fulfill({ contentType: "application/json", body: oldMarkers }));
  const startupRequests = [];
  const observeRequest = (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname.endsWith("/initial-tracks.json") || pathname.startsWith("/tracks/")) startupRequests.push(pathname);
  };
  page.on("request", observeRequest);
  await loadLibrary(page, { count: 0 });
  expect(startupRequests).toEqual([]);
  page.off("request", observeRequest);
  await page.locator("#emptyInitialTracksButton").click();
  await expect(page.locator("#loadInitialTracksButton")).toBeEnabled();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(1);
  await expect(page.locator("#initialTracksStatus")).toBeHidden();
  await page.unroute("**/tracks/rotate.mp3");
  await page.unroute("**/tracks/rotate.json");
  return { entries, currentAudio, currentMarkers, oldAudio, oldMarkers };
}

async function expectCurrentAudio(page, expectedAudio) {
  await readyAudio(page);
  const actual = await page.locator("#audio").evaluate(async (audio) => {
    const data = await (await fetch(audio.getAttribute("src"))).arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", data);
    return {
      byteLength: data.byteLength,
      hash: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
    };
  });
  expect(actual).toEqual({ byteLength: expectedAudio.length, hash: sha256(expectedAudio) });
  expect(await page.locator("#audio").evaluate((audio) => audio.paused)).toBe(true);
}

async function runInitialTracksAction(page, button, count) {
  await openSideMenu(page);
  await page.locator(button).click();
  await expect(page.locator(button)).toBeEnabled();
  await expect(page.locator("#initialTracksStatus")).toBeHidden();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(count);
  await expect(page.locator("#sideMenu")).toHaveClass(/open/);
  await page.locator("#closeMenu").click();
}

async function addPersonalTrack(page) {
  await page.locator("#audioFile").setInputFiles({
    name: "Personal.mp3", mimeType: "audio/mpeg", buffer: await readFile(path.join(root, "tracks/loco.mp3"))
  });
  await expect(page.locator("#trackName")).toHaveText("Personal");
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await readyAudio(page);
  await pauseAudio(page);
  const id = await selectedId(page);
  const markers = [{ label: "Личная запись", time: 9 }];
  await openSideMenu(page);
  await importJson(page, markers);
  await expect.poll(async () => (await markerStorage(page))[id]).toEqual(markers);
  await page.locator("#closeMenu").click();
  await showLibrary(page);
  return { id, markers };
}

async function markerAction(page, label, action) {
  const row = page.locator("#markerList > .marker").filter({ has: page.locator(".marker-label", { hasText: label }) });
  await row.getByRole("button", { name: "Изменить или удалить метку" }).click();
  await row.getByRole("button", { name: action, exact: true }).click();
}

async function trackAction(page, name, action) {
  const row = trackRow(page, name);
  await row.getByRole("button", { name: "Действия с треком" }).click();
  await row.getByRole("button", { name: action, exact: true }).click();
}

async function expectAudioDownload(page, testInfo, filename, originalFile) {
  const audio = page.locator("#audio");
  const before = await audio.evaluate((audio) => ({
    source: audio.getAttribute("src"), time: audio.currentTime, paused: audio.paused
  }));
  const id = await selectedId(page);
  expect(before.paused).toBe(false);
  await expect(page.locator("#downloadTrackButton")).toBeEnabled();
  const downloading = page.waitForEvent("download");
  await page.locator("#downloadTrackButton").click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(filename);
  const output = testInfo.outputPath("downloaded-audio.mp3");
  await download.saveAs(output);
  const [downloaded, original] = await Promise.all([readFile(output), readFile(originalFile)]);
  expect(downloaded.equals(original)).toBe(true);
  expect(await selectedId(page)).toBe(id);
  expect(await audio.getAttribute("src")).toBe(before.source);
  expect(await audio.evaluate((audio) => audio.paused)).toBe(false);
  expect(await audio.evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(before.time);
}

async function deferAudioRead(page, fileName) {
  await page.evaluate((fileName) => {
    const original = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function (...args) {
      const reading = original.apply(this, args);
      if (this.name !== fileName) return reading;
      File.prototype.arrayBuffer = original;
      return reading.then((data) => new Promise((resolve) => {
        window.releaseAudioRead = () => resolve(data);
      }));
    };
  }, fileName);
}

async function storedTrackMetadata(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const opening = indexedDB.open("beatmarks-audio-db");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const request = db.transaction("tracks").objectStore("tracks").getAll();
      request.onerror = () => { db.close(); reject(request.error); };
      request.onsuccess = () => {
        db.close();
        resolve(request.result.map(({ id, name, displayName }) => ({ id, name, displayName })));
      };
    };
  }));
}

async function savedResetState(page) {
  return page.evaluate(() => ({
    selectedId: localStorage.getItem("beatmarks-last-track-id"),
    markers: JSON.parse(localStorage.getItem("beatmarks-markers-v2") || "{}"),
    names: Array.from(document.querySelectorAll("#trackList > .track-row .marker-label"), (label) => label.textContent),
    preRoll: document.getElementById("preRollSeconds").value,
    initialSync: JSON.parse(localStorage.getItem("beatmarks-initial-tracks-sync-v1") || "null")
  }));
}

async function customizeResetState(page) {
  await loadLibrary(page, { seed: true });
  await openTrack(page, loco);
  await pauseAudio(page);
  await markerAction(page, "1 часть", "Изменить");
  await page.locator("#markerLabel").fill("Изменённая метка перед сбросом");
  await page.locator("#markerTime").fill("44.4");
  await page.locator("#addMarker").click();
  await page.locator("#preRollSeconds").fill("3.5");
  await openSideMenu(page);
  await page.locator("#renameTrackName").fill("Настроенный трек 1.2");
  await page.locator("#saveTrackName").click();
  await expect(page.locator("#trackName")).toHaveText("Настроенный трек 1.2");
  await expect(page.locator("#saveTrackName")).toBeEnabled();
  await page.locator("#closeMenu").click();
  await showLibrary(page);
  await page.locator("#audioFile").setInputFiles({
    name: "Reset.Custom.mp3",
    mimeType: "audio/mpeg",
    buffer: await readFile(path.join(root, "tracks/loco.mp3"))
  });
  await expect(page.locator("#trackName")).toHaveText("Reset.Custom");
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await readyAudio(page);
  await pauseAudio(page);
  await showLibrary(page);
  page.once("dialog", (dialog) => dialog.accept());
  await trackAction(page, catalog[0].name, "Удалить");
  await expect(trackRow(page, catalog[0].name)).toHaveCount(0);
  await expect(trackRow(page, "Reset.Custom")).toBeVisible();
  return savedResetState(page);
}

for (const [saved, expected] of [
  [null, "3"], ["0", "0"], ["3.5", "3.5"], ["invalid", "3"],
  ["-1", "3"], ["Infinity", "3"], ["", "3"]
]) {
  test(`преролл ${JSON.stringify(saved)} читается как ${expected} без перезаписи настройки`, async ({ page }) => {
    await page.addInitScript((value) => {
      if (value === null) localStorage.removeItem("beatmarks-pre-roll-seconds");
      else localStorage.setItem("beatmarks-pre-roll-seconds", value);
    }, saved);
    await loadLibrary(page, { count: 0 });
    await expect(page.locator("#preRollSeconds")).toHaveValue(expected);
    expect(await page.evaluate(() => localStorage.getItem("beatmarks-pre-roll-seconds"))).toBe(saved);
  });
}

test("неверный URL получает 400 и не останавливает тестовый сервер", async ({ request }) => {
  expect((await request.get("/%E0%A4%A")).status()).toBe(400);
  expect((await request.get("/")).status()).toBe(200);
});

test("начальный набор не запрашивается до явной загрузки из пустой библиотеки", async ({ page }) => {
  const requests = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname.endsWith("/initial-tracks.json") || /\.mp3$/i.test(pathname)) requests.push(pathname);
  });
  await loadLibrary(page, { count: 0 });
  await expect(page.locator("#miniPlayer")).toBeHidden();
  await openSideMenu(page);
  await expect(page.locator("#loadInitialTracksButton")).toBeVisible();
  await expect(page.locator("#updateInitialTracksButton")).toBeVisible();
  await expect(page.locator("#resetTracksButton")).toBeVisible();
  await page.locator("#closeMenu").click();
  expect(requests).toEqual([]);
  await loadLibrary(page, { count: 0 });
  expect(requests).toEqual([]);
  await observeTrackReads(page);
  await page.locator("#emptyInitialTracksButton").click();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length);
  await expect(page.locator("#initialTracksStatus")).toBeHidden();
  await expect(page.locator("#emptyInitialTracksButton")).toBeHidden();
  expect(requests.filter((name) => name.endsWith("/initial-tracks.json"))).toHaveLength(1);
  expect(requests.filter((name) => /\.mp3$/i.test(name))).toHaveLength(catalog.length);
  expect(await page.evaluate(() => window.trackReads)).toBeLessThanOrEqual(1);
  await openSideMenu(page);
  await expect(page.locator("#loadInitialTracksButton")).toBeVisible();
});

for (const [variant, description] of [
  ["audio", "MP3 того же размера"], ["json", "JSON"], ["both", "MP3 и JSON"]
]) {
  test(`ручное обновление rotate: ${description} меняются под прежними путями без изменения ID`, async ({ page }) => {
    const { currentAudio, currentMarkers, oldAudio } = await loadRotateVersion(page, variant);
    await openTrack(page, rotate.name);
    await pauseAudio(page);
    await openSideMenu(page);
    await page.locator("#renameTrackName").fill("Мой rotate");
    await page.locator("#saveTrackName").click();
    await expect(page.locator("#saveTrackName")).toBeEnabled();
    await expect(page.locator("#trackName")).toHaveText("Мой rotate");
    const personalEdit = [{ label: "Правка начального трека", time: 30 }];
    await importJson(page, personalEdit);
    await expect.poll(async () => (await markerStorage(page))[rotate.id]).toEqual(personalEdit);
    await page.locator("#closeMenu").click();
    await showLibrary(page);
    const personal = await addPersonalTrack(page);
    await openTrack(page, "Мой rotate");
    await pauseAudio(page);
    await showLibrary(page);
    const previousSource = await page.locator("#audio").getAttribute("src");
    const requestedAssets = [];
    const observeAsset = (request) => {
      if (new URL(request.url()).pathname.startsWith("/tracks/")) requestedAssets.push(request.url());
    };
    page.on("request", observeAsset);
    await runInitialTracksAction(page, "#loadInitialTracksButton", 2);
    page.off("request", observeAsset);
    expect(requestedAssets).toEqual([]);
    expect((await markerStorage(page))[rotate.id]).toEqual(personalEdit);
    expect(await page.locator("#audio").getAttribute("src")).toBe(previousSource);
    await expectCurrentAudio(page, oldAudio);

    await runInitialTracksAction(page, "#updateInitialTracksButton", 2);
    expect(await selectedId(page)).toBe(rotate.id);
    await expect(page.locator("#miniTrackName")).toHaveText("Мой rotate");
    await expect(trackRow(page, "Мой rotate")).toHaveCount(1);
    await expect(trackRow(page, "Personal.mp3")).toBeVisible();
    const expectedMarkers = JSON.parse(currentMarkers.toString("utf8"));
    expect(expectedMarkers).toEqual([{ label: "начало", time: 14 }]);
    expect((await markerStorage(page))[rotate.id]).toEqual(expectedMarkers);
    expect((await markerStorage(page))[personal.id]).toEqual(personal.markers);
    await expectCurrentAudio(page, currentAudio);
    const state = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), initialSyncKey);
    expect(state).not.toHaveProperty("enabled");
    expect(state.tracks[rotate.id]).toMatchObject({ audioHash: sha256(currentAudio), markersHash: sha256(currentMarkers) });

    await openTrack(page, "Мой rotate");
    await openSideMenu(page);
    const laterEdit = [{ label: "Моя последующая правка", time: 33 }];
    await importJson(page, laterEdit);
    await expect.poll(async () => (await markerStorage(page))[rotate.id]).toEqual(laterEdit);
    await page.locator("#closeMenu").click();
    await showLibrary(page);
    await runInitialTracksAction(page, "#updateInitialTracksButton", 2);
    expect((await markerStorage(page))[rotate.id]).toEqual(laterEdit);
    expect((await markerStorage(page))[personal.id]).toEqual(personal.markers);
    await expect(page.locator("#miniTrackName")).toHaveText("Мой rotate");
  });
}

test("ручное обновление rotate: загрузка страницы и возврат не запрашивают каталог и не меняют сохранённый трек", async ({ page }) => {
  const { currentAudio, currentMarkers, oldAudio, oldMarkers } = await loadRotateVersion(page, "both");
  await readyAudio(page);
  const previousSource = await page.locator("#audio").getAttribute("src");
  const requests = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname.endsWith("/initial-tracks.json") || pathname.startsWith("/tracks/")) requests.push(pathname);
  });
  await page.evaluate(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    await new Promise(requestAnimationFrame);
  });
  expect(requests).toEqual([]);
  expect(await page.locator("#audio").getAttribute("src")).toBe(previousSource);
  expect((await markerStorage(page))[rotate.id]).toEqual(JSON.parse(oldMarkers.toString("utf8")));
  await loadLibrary(page, { count: 1 });
  expect(requests).toEqual([]);
  await expectCurrentAudio(page, oldAudio);
  expect((await markerStorage(page))[rotate.id]).toEqual(JSON.parse(oldMarkers.toString("utf8")));
  await runInitialTracksAction(page, "#updateInitialTracksButton", 1);
  await expectCurrentAudio(page, currentAudio);
  expect((await markerStorage(page))[rotate.id]).toEqual(JSON.parse(currentMarkers.toString("utf8")));
  const duration = await page.locator("#audio").evaluate((audio) => audio.duration);
  expect(duration).toBeGreaterThan(50);
  expect(duration).toBeLessThan(60);
});

for (const networkRecovery of [false, true]) {
  test(`ручное обновление rotate: старая запись без хэшей обновляется ${networkRecovery ? "при явном повторе после ошибки сети" : "только по кнопке"}`, async ({ page }) => {
    const { entries, currentAudio, currentMarkers, oldAudio } = await loadRotateVersion(page, "both");
    await page.evaluate(async ({ id, key, networkRecovery }) => {
      await new Promise((resolve, reject) => {
        const opening = indexedDB.open("beatmarks-audio-db");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          const tx = db.transaction("tracks", "readwrite");
          const store = tx.objectStore("tracks");
          const request = store.get(id);
          request.onsuccess = () => {
            const track = request.result;
            delete track.initialAudioHash;
            delete track.initialMarkersHash;
            delete track.initialDisplayName;
            track.name = "rotate loudness normalization.mp3";
            track.displayName = "Старый rotate";
            store.put(track);
          };
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onabort = () => { db.close(); reject(tx.error); };
        };
      });
      if (networkRecovery) localStorage.setItem(key, JSON.stringify({ enabled: false, tracks: {} }));
      else localStorage.removeItem(key);
    }, { id: rotate.id, key: initialSyncKey, networkRecovery });
    if (networkRecovery) await page.route("**/initial-tracks.json", (route) => route.abort());
    await loadLibrary(page, { count: 1 });
    await expectCurrentAudio(page, oldAudio);
    expect((await markerStorage(page))[rotate.id]).toEqual([{ label: "начало", time: 12 }]);
    if (networkRecovery) {
      await openSideMenu(page);
      await page.locator("#updateInitialTracksButton").click();
      await expect(page.locator("#updateInitialTracksButton")).toBeEnabled();
      await expect(page.locator("#initialTracksStatus")).toContainText("не завершено");
      await expect(page.locator("#sideMenu")).toHaveClass(/open/);
      await expectCurrentAudio(page, oldAudio);
      expect((await markerStorage(page))[rotate.id]).toEqual([{ label: "начало", time: 12 }]);
      await page.unroute("**/initial-tracks.json");
      await page.route("**/initial-tracks.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(entries) }));
      await page.locator("#closeMenu").click();
    }
    await runInitialTracksAction(page, "#updateInitialTracksButton", 1);
    expect(await selectedId(page)).toBe(rotate.id);
    await expect(page.locator("#miniTrackName")).toHaveText("Старый rotate");
    expect((await markerStorage(page))[rotate.id]).toEqual(JSON.parse(currentMarkers.toString("utf8")));
    await expectCurrentAudio(page, currentAudio);
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), initialSyncKey)).not.toHaveProperty("enabled");
  });
}

for (const initiallyEmpty of [false, true]) {
  test(`ручное обновление rotate: новый трек добавляется ${initiallyEmpty ? "в пустую библиотеку" : "к сохранённому набору"}`, async ({ page }) => {
    const { entries } = await loadRotateVersion(page);
    const added = catalog.find((track) => track.name === loco);
    if (initiallyEmpty) {
      page.once("dialog", (dialog) => dialog.accept());
      await trackAction(page, rotate.name, "Удалить");
      await expect(page.locator("#trackList > .track-row")).toHaveCount(0);
      await expect(page.locator("#audio")).not.toHaveAttribute("src");
      entries.splice(0, entries.length, added);
    } else {
      entries.push(added);
    }
    await runInitialTracksAction(page, "#updateInitialTracksButton", initiallyEmpty ? 1 : 2);
    if (initiallyEmpty) {
      expect(await selectedId(page)).toBe(added.id);
      await readyAudio(page);
      expect(await page.locator("#audio").evaluate((audio) => audio.paused)).toBe(true);
    } else {
      await expect(trackRow(page, rotate.name)).toBeVisible();
      expect(await selectedId(page)).toBe(rotate.id);
    }
    await expect(trackRow(page, added.name)).toBeVisible();
    expect((await markerStorage(page))[added.id]).toEqual(JSON.parse(await readFile(path.join(root, added.markers), "utf8")));
  });
}

test("ручное обновление rotate: метаданные обновляются в обеих вкладках без смены аудио", async ({ page }) => {
  const { entries } = await loadRotateVersion(page);
  await openTrack(page, rotate.name);
  await pauseAudio(page);
  await openSideMenu(page);
  const personalMarkers = [{ label: "Моя метка остаётся", time: 23 }];
  await importJson(page, personalMarkers);
  await expect.poll(async () => (await markerStorage(page))[rotate.id]).toEqual(personalMarkers);
  await page.locator("#closeMenu").click();
  await showLibrary(page);
  const second = await page.context().newPage();
  await loadLibrary(second, { count: 1 });
  await readyAudio(page);
  await readyAudio(second);
  const sources = await Promise.all([page.locator("#audio").getAttribute("src"), second.locator("#audio").getAttribute("src")]);
  const before = await markerStorage(page);
  await page.bringToFront();
  entries[0] = { ...rotate, name: "rotate renamed.mp3", displayName: "Обновлённый rotate" };
  await runInitialTracksAction(page, "#updateInitialTracksButton", 1);
  for (const [index, tab] of [page, second].entries()) {
    await expect(tab.locator("#miniTrackName")).toHaveText("Обновлённый rotate");
    await expect(trackRow(tab, "Обновлённый rotate")).toBeVisible();
    await expect(tab.locator("#trackList > .track-row")).toHaveCount(1);
    expect(await tab.locator("#audio").getAttribute("src")).toBe(sources[index]);
    expect(await markerStorage(tab)).toEqual(before);
  }
});

for (const button of ["#loadInitialTracksButton", "#updateInitialTracksButton"]) {
  test(`ручное обновление rotate: удалённый трек восстанавливается по ${button}`, async ({ page }) => {
    const { currentMarkers } = await loadRotateVersion(page);
    page.once("dialog", (dialog) => dialog.accept());
    await trackAction(page, rotate.name, "Удалить");
    await expect(page.locator("#trackList > .track-row")).toHaveCount(0);
    const requests = [];
    page.on("request", (request) => {
      const pathname = new URL(request.url()).pathname;
      if (pathname.endsWith("/initial-tracks.json") || pathname.startsWith("/tracks/")) requests.push(pathname);
    });
    await loadLibrary(page, { count: 0 });
    expect(requests).toEqual([]);
    await runInitialTracksAction(page, button, 1);
    expect((await markerStorage(page))[rotate.id]).toEqual(JSON.parse(currentMarkers.toString("utf8")));
    expect(await selectedId(page)).toBe(rotate.id);
  });
}

test("ручное обновление rotate: исключённый из каталога трек удаляется только после успешного обновления", async ({ page }) => {
  const { entries } = await loadRotateVersion(page);
  const retained = catalog.find((track) => track.name === loco);
  entries.push(retained);
  await runInitialTracksAction(page, "#loadInitialTracksButton", 2);
  const personal = await addPersonalTrack(page);
  await openTrack(page, rotate.name);
  await pauseAudio(page);
  await showLibrary(page);
  const previousSource = await page.locator("#audio").getAttribute("src");
  const previousMarkers = await markerStorage(page);
  entries.splice(0, 1);
  await page.route("**/tracks/loco.mp3", (route) => route.abort());
  await openSideMenu(page);
  await page.locator("#updateInitialTracksButton").click();
  await expect(page.locator("#updateInitialTracksButton")).toBeEnabled();
  await expect(page.locator("#initialTracksStatus")).toContainText("не завершено");
  await expect(page.locator("#sideMenu")).toHaveClass(/open/);
  await expect(page.locator("#trackList > .track-row")).toHaveCount(3);
  expect(await markerStorage(page)).toEqual(previousMarkers);
  expect(await page.locator("#audio").getAttribute("src")).toBe(previousSource);
  await page.unroute("**/tracks/loco.mp3");
  await page.locator("#updateInitialTracksButton").click();
  await expect(page.locator("#updateInitialTracksButton")).toBeEnabled();
  await expect(page.locator("#initialTracksStatus")).toBeHidden();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(2);
  await expect(trackRow(page, rotate.name)).toHaveCount(0);
  await expect(trackRow(page, retained.name)).toBeVisible();
  await expect(trackRow(page, "Personal.mp3")).toBeVisible();
  expect((await markerStorage(page))[rotate.id]).toBeUndefined();
  expect((await markerStorage(page))[retained.id]).toEqual(previousMarkers[retained.id]);
  expect((await markerStorage(page))[personal.id]).toEqual(personal.markers);
  expect(await selectedId(page)).toBeNull();
  await expect(page.locator("#audio")).not.toHaveAttribute("src");
  await expect(page.locator("#libraryView")).toBeVisible();
  await expect(page.locator("#miniPlayer")).toBeHidden();
});

test("боковое меню удерживает фокус и возвращает его после Escape", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await expect(page.locator("#sideMenu")).toHaveJSProperty("inert", true);
  await page.locator("#openMenu").focus();
  await page.locator("#openMenu").press("Enter");
  await expect(page.locator("#closeMenu")).toBeFocused();
  await expect(page.locator("#libraryView")).toHaveJSProperty("inert", true);
  await page.locator("#closeMenu").press("Shift+Tab");
  await expect(page.locator("#resetTracksButton")).toBeFocused();
  await page.locator("#resetTracksButton").press("Tab");
  await expect(page.locator("#closeMenu")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#openMenu")).toBeFocused();
  await expect(page.locator("#sideMenu")).toHaveJSProperty("inert", true);
  await expect(page.locator("#libraryView")).toHaveJSProperty("inert", false);
  await page.keyboard.press("Tab");
  expect(await page.locator("#sideMenu").evaluate((menu) => menu.contains(document.activeElement))).toBe(false);
});

test("контекстное меню переименовывает и удаляет открытый трек", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await expect(page.locator("#openMenu")).toHaveAttribute("aria-label", "Открыть меню библиотеки");
  await openSideMenu(page);
  await expect(page.locator("#menuTitle")).toHaveText("Библиотека");
  await expect(page.locator("#librarySettings")).toBeVisible();
  await expect(page.locator("#resetTracksButton")).toBeVisible();
  await expect(page.locator("#loadInitialTracksButton")).toBeVisible();
  await expect(page.locator("#updateInitialTracksButton")).toBeVisible();
  await expect(page.locator("#trackSettings")).toBeHidden();
  await expect(page.locator("#jsonActions")).toBeHidden();
  await page.locator("#closeMenu").click();
  await openTrack(page, loco);
  await pauseAudio(page);
  const id = await selectedId(page);
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe("Loco");
  await expect(page.locator("#openMenu")).toHaveAttribute("aria-label", "Открыть меню трека");
  await openSideMenu(page);
  await expect(page.locator("#menuTitle")).toHaveText("Меню трека");
  await expect(page.locator("#librarySettings")).toBeHidden();
  await expect(page.locator("#trackSettings")).toBeVisible();
  await expect(page.locator("#jsonActions")).toBeVisible();
  await expect(page.locator("#renameTrackName")).toHaveValue("Loco");
  await page.locator("#renameTrackName").fill("Урок 1.2");
  await page.locator("#saveTrackName").click();
  await expect(page.locator("#trackName")).toHaveText("Урок 1.2");
  await expect(page.locator("#saveTrackName")).toBeEnabled();
  await expect(page.locator("#miniTrackName")).toHaveText("Урок 1.2");
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe("Урок 1.2");
  expect(await selectedId(page)).toBe(id);
  const record = await page.evaluate((trackId) => new Promise((resolve, reject) => {
    const request = indexedDB.open("beatmarks-audio-db");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const stored = db.transaction("tracks").objectStore("tracks").get(trackId);
      stored.onerror = () => { db.close(); reject(stored.error); };
      stored.onsuccess = () => {
        const { id, name, displayName } = stored.result;
        db.close();
        resolve({ id, name, displayName });
      };
    };
  }), id);
  expect(record).toEqual({ id, name: loco, displayName: "Урок 1.2" });
  await loadLibrary(page);
  await readyAudio(page);
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe("Урок 1.2");
  expect(await page.locator("#audio").evaluate((audio) => audio.paused)).toBe(true);
  await openTrack(page, "Урок 1.2");
  await openSideMenu(page);
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#deleteCurrentTrack").click();
  await expect(page.locator("#libraryView")).toBeVisible();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length - 1);
  await expect(page.locator("#miniPlayer")).toBeHidden();
  expect(await page.evaluate(() => navigator.mediaSession.metadata)).toBeNull();
  expect((await markerStorage(page))[id]).toBeUndefined();
  await loadLibrary(page, { count: catalog.length - 1 });
  await expect(trackRow(page, "Урок 1.2")).toHaveCount(0);
});

test("ручная загрузка дополняет библиотеку и сохраняет пользовательские изменения", async ({ page }) => {
  const before = await customizeResetState(page);
  const source = await page.locator("#audio").getAttribute("src");
  const missing = catalog[0];
  const missingId = missing.id;
  const restoredMarkers = JSON.parse(await readFile(path.join(root, missing.markers), "utf8"));
  await expect(page.locator("#emptyInitialTracksButton")).toBeHidden();
  await openSideMenu(page);
  await page.locator("#loadInitialTracksButton").click();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length + 1);
  await expect(page.locator("#initialTracksStatus")).toBeHidden();
  const after = await savedResetState(page);
  expect(after.selectedId).toBe(before.selectedId);
  expect(after.preRoll).toBe(before.preRoll);
  expect(after.names.sort()).toEqual([...before.names, trackTitle(missing.name)].sort());
  expect(after.markers).toEqual({ ...before.markers, [missingId]: restoredMarkers });
  expect(await page.locator("#audio").getAttribute("src")).toBe(source);
  await expect(page.locator("#emptyInitialTracksButton")).toBeHidden();
  await loadLibrary(page, { count: catalog.length + 1 });
  const persisted = await savedResetState(page);
  expect(persisted.selectedId).toBe(after.selectedId);
  expect(persisted.markers).toEqual(after.markers);
  expect(persisted.names.sort()).toEqual(after.names);
});

test("сброс восстанавливает весь начальный набор и сохраняет преролл", async ({ page }) => {
  await customizeResetState(page);
  const first = catalog[0];
  const firstId = first.id;
  const expectedMarkers = Object.fromEntries(await Promise.all(catalog.map(async (preset) => [
    preset.id,
    JSON.parse(await readFile(path.join(root, preset.markers), "utf8"))
  ])));
  await openSideMenu(page);
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#resetTracksButton").click();
  await expect.poll(() => selectedId(page)).toBe(firstId);
  await expect(page.locator("#libraryView")).toBeVisible();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length);
  await expect(page.locator("#miniTrackName")).toHaveText(trackTitle(first.name));
  expect((await savedResetState(page)).names.sort()).toEqual(catalog.map((preset) => trackTitle(preset.name)).sort());
  expect(await markerStorage(page)).toEqual(expectedMarkers);
  await expect(page.locator("#preRollSeconds")).toHaveValue("3.5");
  await expect(page.locator("#markerForm")).not.toHaveAttribute("open");
  await expect(page.locator("#markerLabel")).toHaveValue("");
  await expect(page.locator("#markerTime")).toHaveValue("");
  await readyAudio(page);
  expect(await page.locator("#audio").evaluate((audio) => audio.paused)).toBe(true);
  await loadLibrary(page);
  expect(await markerStorage(page)).toEqual(expectedMarkers);
  await expect(page.locator("#preRollSeconds")).toHaveValue("3.5");
  await expect(trackRow(page, "Reset.Custom")).toHaveCount(0);
  await expect(trackRow(page, "Настроенный трек 1.2")).toHaveCount(0);
});

for (const failure of ["cancel", "network", "abort"]) {
  test(`сброс ${failure} сохраняет пользовательские треки, метки и источник`, async ({ page }) => {
    const before = await customizeResetState(page);
    const source = await page.locator("#audio").getAttribute("src");
    let catalogRequests = 0;
    await page.route("**/initial-tracks.json", (route) => {
      catalogRequests += 1;
      return route.continue();
    });
    const last = catalog[catalog.length - 1];
    const lastId = last.id;
    if (failure === "network") {
      await page.route(`**/${last.audio.replace(/^\.\//, "")}`, (route) => route.abort());
    } else if (failure === "abort") {
      await page.evaluate((lastId) => {
        const originalPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, ...args) {
          const request = originalPut.call(this, value, ...args);
          if (this.name === "tracks" && value.id === lastId) {
            IDBObjectStore.prototype.put = originalPut;
            const tx = this.transaction;
            queueMicrotask(() => request.addEventListener("success", () => {
              window.resetAbortStorage = {
                selectedId: localStorage.getItem("beatmarks-last-track-id"),
                markers: JSON.parse(localStorage.getItem("beatmarks-markers-v2") || "{}")
              };
              tx.abort();
            }, { once: true }));
          }
          return request;
        };
      }, lastId);
    }

    await openSideMenu(page);
    const confirmation = page.waitForEvent("dialog", { predicate: (dialog) => dialog.type() === "confirm" });
    const alert = failure === "cancel" ? null : page.waitForEvent("dialog", { predicate: (dialog) => dialog.type() === "alert" });
    const resetting = page.locator("#resetTracksButton").click();
    const dialog = await confirmation;
    expect(catalogRequests).toBe(0);
    if (failure === "cancel") await dialog.dismiss();
    else await dialog.accept();
    if (alert) await (await alert).accept();
    await resetting;
    await expect(page.locator("#resetTracksButton")).toBeEnabled();
    expect(await savedResetState(page)).toEqual(before);
    expect(await page.locator("#audio").getAttribute("src")).toBe(source);
    if (failure === "cancel") expect(catalogRequests).toBe(0);
    if (failure === "abort") {
      const written = await page.evaluate(() => window.resetAbortStorage);
      const first = catalog[0];
      expect(written.selectedId).toBe(first.id);
      expect(written.markers).not.toEqual(before.markers);
    }
    await loadLibrary(page);
    expect(await savedResetState(page)).toEqual(before);
  });
}

test("начальные треки и их метки доступны после обновления", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  for (const preset of catalog) {
    await openTrack(page, preset.name);
    await pauseAudio(page);
    const expected = JSON.parse(await readFile(path.join(root, preset.markers), "utf8"));
    const id = await selectedId(page);
    expect((await markerStorage(page))[id]).toEqual(expected);
    await expect(page.locator("#markerList > .marker")).toHaveCount(expected.length);
    await showLibrary(page);
  }
  const saved = await markerStorage(page);
  await loadLibrary(page);
  expect(await markerStorage(page)).toEqual(saved);
  await expect(page.locator("#miniPlayer")).toBeVisible();
  await expect(page.locator("#trackView")).toBeHidden();
});

test("повтор ручной загрузки продолжает частичный результат и возвращает удалённый default", async ({ page }) => {
  await page.route("**/tracks/loco.mp3", (route) => route.abort());
  await loadLibrary(page, { count: 0 });
  await page.locator("#emptyInitialTracksButton").click();
  await expect(page.locator("#initialTracksStatus")).toContainText("Не удалось");
  await expect(page.locator("#trackList > .track-row")).toHaveCount(1);
  await expect(page.locator("#emptyInitialTracksButton")).toBeHidden();
  const firstId = await selectedId(page);
  expect((await markerStorage(page))[firstId]).toHaveLength(12);
  page.once("dialog", (dialog) => dialog.accept());
  await trackAction(page, catalog[0].name, "Удалить");
  await expect(page.locator("#trackList > .track-row")).toHaveCount(0);
  await expect(page.locator("#emptyInitialTracksButton")).toBeVisible();
  expect((await markerStorage(page))[firstId]).toBeUndefined();
  await loadLibrary(page, { count: 0 });
  await page.unroute("**/tracks/loco.mp3");
  await page.locator("#emptyInitialTracksButton").click();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length);
  await expect(page.locator("#initialTracksStatus")).toBeHidden();
  await loadLibrary(page);
  await expect(trackRow(page, catalog[0].name)).toBeVisible();
  expect((await markerStorage(page))[firstId]).toHaveLength(12);
});

test("импорт MP3, переименование, повторный импорт и удаление", async ({ page }, testInfo) => {
  await loadLibrary(page, { seed: true });
  await observeTrackReads(page);
  const previousTitle = await page.evaluate(() => navigator.mediaSession.metadata?.title);
  await page.locator("#audioFile").evaluate((input) => {
    input.addEventListener("change", () => {
      window.pendingImportMetadata = {
        displayedName: document.getElementById("trackName").textContent,
        title: navigator.mediaSession.metadata?.title
      };
    }, { once: true });
  });
  const file = testInfo.outputPath("Practice.Mix.mp3");
  await copyFile(path.join(root, "tracks/loco.mp3"), file);
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#addTrackButton").click();
  await (await chooser).setFiles(file);
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await expect(page.locator("#trackName")).toHaveText("Practice.Mix");
  expect(await page.evaluate(() => window.pendingImportMetadata)).toEqual({
    displayedName: "Сохраняю файл...", title: previousTitle
  });
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe("Practice.Mix");
  await readyAudio(page);
  await pauseAudio(page);
  const id = await selectedId(page);
  await showLibrary(page);
  await expect(trackRow(page, "Practice.Mix.mp3").locator(".marker-label")).toHaveText("Practice.Mix");
  page.once("dialog", (dialog) => dialog.accept("Урок 1.2"));
  await trackAction(page, "Practice.Mix.mp3", "Переименовать");
  await expect(trackRow(page, "Урок 1.2")).toBeVisible();
  await expect(page.locator("#miniTrackName")).toHaveText("Урок 1.2");
  await expect(page.locator("#audioFile")).toHaveValue("");
  await expect(trackRow(page, "Урок 1.2")).toBeVisible();
  await page.locator("#audioFile").setInputFiles(file);
  await expect(page.locator("#trackView")).toBeVisible();
  await expect(page.locator("#trackName")).toHaveText("Урок 1.2");
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await pauseAudio(page);
  expect(await selectedId(page)).toBe(id);
  await showLibrary(page);
  page.once("dialog", (dialog) => dialog.accept());
  await trackAction(page, "Урок 1.2", "Удалить");
  await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length);
  await expect(page.locator("#miniPlayer")).toBeHidden();
  expect(await page.evaluate(() => window.trackReads)).toBe(0);
  await loadLibrary(page);
  await expect(trackRow(page, "Урок 1.2")).toHaveCount(0);
});

for (const sameTrack of [false, true]) {
  test(`запоздавший импорт не отменяет выбор ${sameTrack ? "текущего" : "другого"} трека`, async ({ page }) => {
    await loadLibrary(page, { seed: true });
    await deferAudioRead(page, "Delayed.mp3");
    await page.locator("#audioFile").setInputFiles({
      name: "Delayed.mp3", mimeType: "audio/mpeg", buffer: await readFile(path.join(root, "tracks/loco.mp3"))
    });
    await expect.poll(() => page.evaluate(() => typeof window.releaseAudioRead)).toBe("function");
    await expect(page.locator("#audioFile")).toHaveValue("");
    const chosen = sameTrack ? catalog[0] : catalog.find((track) => track.name === loco);
    await openTrack(page, chosen.name);
    await pauseAudio(page);
    const source = await page.locator("#audio").getAttribute("src");
    await page.evaluate(() => window.releaseAudioRead());
    await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length + 1);
    expect(await selectedId(page)).toBe(chosen.id);
    expect(await page.locator("#audio").getAttribute("src")).toBe(source);
    await expect(page.locator("#trackName")).toHaveText(trackTitle(chosen.name));
    await showLibrary(page);
    await expect(trackRow(page, "Delayed.mp3")).toBeVisible();
    await loadLibrary(page, { count: catalog.length + 1 });
    expect(await selectedId(page)).toBe(chosen.id);
  });
}

test("сброс отменяет запись ещё читающегося импортируемого файла", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await deferAudioRead(page, "Cancelled.mp3");
  await page.locator("#audioFile").setInputFiles({
    name: "Cancelled.mp3", mimeType: "audio/mpeg", buffer: await readFile(path.join(root, "tracks/loco.mp3"))
  });
  await expect.poll(() => page.evaluate(() => typeof window.releaseAudioRead)).toBe("function");
  await openSideMenu(page);
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#resetTracksButton").click();
  await expect(page.locator("#resetTracksButton")).toBeEnabled();
  await expect(page.locator("#miniTrackName")).toHaveText(trackTitle(catalog[0].name));
  await page.evaluate(() => window.releaseAudioRead());
  const saved = await storedTrackMetadata(page);
  expect(saved).toHaveLength(catalog.length);
  expect(saved.some((track) => track.name === "Cancelled.mp3")).toBe(false);
  await expect(trackRow(page, "Cancelled.mp3")).toHaveCount(0);
});

for (const fileName of [loco, "WithoutExtension"]) {
  test(`скачивание ${fileName} сохраняет исходный файл и воспроизведение после переименования`, async ({ page }, testInfo) => {
    if (fileName === loco) {
      await loadLibrary(page, { seed: true });
      await openTrack(page, loco);
    } else {
      await loadLibrary(page, { count: 0 });
      await page.locator("#audioFile").setInputFiles({
        name: fileName, mimeType: "audio/mpeg", buffer: await readFile(path.join(root, "tracks/loco.mp3"))
      });
      await expect(page.locator("#trackName")).toHaveText(fileName);
      await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
      await readyAudio(page);
    }
    await pauseAudio(page);
    await openSideMenu(page);
    await page.locator("#renameTrackName").fill("Мой урок 1.2");
    await page.locator("#saveTrackName").click();
    await expect(page.locator("#trackName")).toHaveText("Мой урок 1.2");
    await expect(page.locator("#saveTrackName")).toBeEnabled();
    await page.locator("#closeMenu").click();
    await page.locator("#audio").evaluate((audio) => { audio.currentTime = 25; });
    await page.locator("#playPauseButton").click();
    await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.paused)).toBe(false);
    await openSideMenu(page);
    await expectAudioDownload(page, testInfo, fileName === loco ? loco : `${fileName}.mp3`, path.join(root, "tracks/loco.mp3"));
  });
}

test("скачивание доступно для файла в памяти после отказа сохранения", async ({ page }, testInfo) => {
  await loadLibrary(page, { count: 0 });
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...args) {
      const request = originalPut.call(this, value, ...args);
      if (this.name === "tracks") {
        IDBObjectStore.prototype.put = originalPut;
        const tx = this.transaction;
        request.addEventListener("success", () => tx.abort(), { once: true });
      }
      return request;
    };
  });
  const originalFile = path.join(root, "tracks/loco.mp3");
  const dialogPromise = page.waitForEvent("dialog");
  const importing = page.locator("#audioFile").setInputFiles({
    name: "Unsaved.File.mp3", mimeType: "audio/mpeg", buffer: await readFile(originalFile)
  });
  const dialog = await dialogPromise;
  expect(dialog.message()).toContain("Не удалось сохранить MP3");
  await dialog.accept();
  await importing;
  await expect(page.locator("#trackName")).toHaveText("Unsaved.File");
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await expect(page.locator("#trackList > .track-row")).toHaveCount(0);
  await readyAudio(page);
  await pauseAudio(page);
  await page.locator("#audio").evaluate((audio) => { audio.currentTime = 25; });
  await page.locator("#playPauseButton").click();
  await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.paused)).toBe(false);
  await openSideMenu(page);
  await expectAudioDownload(page, testInfo, "Unsaved.File.mp3", originalFile);
});

test("метки создаются, редактируются, запускаются с прероллом и удаляются", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await openTrack(page, loco);
  await pauseAudio(page);
  await expect(page.locator("#markerForm")).not.toHaveAttribute("open");
  await page.locator("#markerForm > summary").click();
  const currentTime = await page.locator("#audio").evaluate((audio) => audio.currentTime);
  await page.locator("#useCurrentTime").click();
  await expect(page.locator("#markerTime")).toHaveValue(currentTime.toFixed(1));
  await page.locator("#markerLabel").fill("Черновик");
  await page.locator("#clearForm").click();
  await expect(page.locator("#markerLabel")).toHaveValue("");
  await expect(page.locator("#markerTime")).toHaveValue("");
  await page.locator("#markerLabel").fill("Новая метка");
  await page.locator("#markerTime").fill("31.5");
  await page.locator("#addMarker").click();
  await expect(page.locator("#markerList > .marker")).toHaveCount(10);
  await page.locator("#markerForm > summary").click();
  const beforeEdit = await markerStorage(page);
  await markerAction(page, "Новая метка", "Изменить");
  expect(await markerStorage(page)).toEqual(beforeEdit);
  await expect(page.locator("#markerList > .marker")).toHaveCount(10);
  await expect(page.locator("#addMarker")).toHaveText("Сохранить метку");
  await expect(page.locator("#markerForm")).toHaveAttribute("open", "");
  await expect(page.locator("#markerTime")).toHaveValue("31.5");
  await page.locator("#markerLabel").fill("Изменённая метка");
  await page.locator("#markerTime").fill("44.4");
  await page.locator("#addMarker").click();
  await page.locator("#preRollSeconds").fill("2.5");
  await page.locator("#markerList").getByRole("button", { name: "Перейти к метке Изменённая метка", exact: true }).click();
  await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(41.8);
  await pauseAudio(page);
  expect(await page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeLessThan(43);
  await loadLibrary(page);
  await openTrack(page, loco);
  await pauseAudio(page);
  await expect(page.locator("#preRollSeconds")).toHaveValue("2.5");
  await expect(page.locator("#markerList > .marker")).toHaveCount(10);
  await markerAction(page, "Изменённая метка", "Удалить");
  await expect(page.locator("#markerList > .marker")).toHaveCount(9);
  const id = await selectedId(page);
  expect((await markerStorage(page))[id].some((marker) => marker.label === "Изменённая метка")).toBe(false);
});

for (const action of ["clear", "source", "library"]) {
  test(`отмена редактирования через ${action} сохраняет исходную метку`, async ({ page }) => {
    await loadLibrary(page, { seed: true });
    await openTrack(page, loco);
    await pauseAudio(page);
    const saved = await markerStorage(page);
    await markerAction(page, "1 часть", "Изменить");
    await page.locator("#markerLabel").fill("Несохранённое изменение");
    await page.locator("#markerTime").fill("44.4");
    if (action === "clear") {
      await page.locator("#clearForm").click();
      await expect(page.locator("#markerForm")).toHaveAttribute("open", "");
    } else if (action === "source") {
      const id = await selectedId(page);
      await page.locator("#nextTrack").click();
      await expect.poll(() => selectedId(page)).not.toBe(id);
      await expect(page.locator("#markerForm")).not.toHaveAttribute("open");
    } else {
      await showLibrary(page);
    }
    await expect(page.locator("#markerLabel")).toHaveValue("");
    await expect(page.locator("#markerTime")).toHaveValue("");
    await expect(page.locator("#addMarker")).toHaveText("Добавить метку");
    expect(await markerStorage(page)).toEqual(saved);
    if (action === "clear") {
      await page.locator("#markerLabel").fill("Новая после отмены");
      await page.locator("#markerTime").fill("5");
      await page.locator("#addMarker").click();
      await expect(page.locator("#markerList > .marker")).toHaveCount(10);
      expect((await markerStorage(page))[catalog.find((track) => track.name === loco).id]).toEqual(expect.arrayContaining(saved[catalog.find((track) => track.name === loco).id]));
    }
  });
}

test("отрицательное время метки отклоняется без записи", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await openTrack(page, loco);
  await pauseAudio(page);
  const saved = await markerStorage(page);
  await page.locator("#markerForm > summary").click();
  await page.locator("#markerLabel").fill("Некорректная метка");
  await page.locator("#markerTime").fill("-1");
  const dialog = page.waitForEvent("dialog");
  const click = page.locator("#addMarker").click();
  const alert = await dialog;
  expect(alert.message()).toContain("Введи корректную секунду");
  await alert.accept();
  await click;
  expect(await markerStorage(page)).toEqual(saved);
});

test("массив JSON заменяет метки выбранного трека, экспорт восстанавливает набор", async ({ page }, testInfo) => {
  await loadLibrary(page, { seed: true });
  await openTrack(page, loco);
  await pauseAudio(page);
  const id = await selectedId(page);
  const saved = await markerStorage(page);
  await openSideMenu(page);
  await page.locator("#jsonFormatButton").click();
  await expect(page.locator("#jsonFormatHelp")).toBeVisible();
  const example = JSON.parse(await page.locator("#jsonFormatHelp code").textContent());
  expect(example[1]).toEqual({ label: "Припев", time: 72.5 });
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#exportMarkers").click();
  const download = await downloadPromise;
  const file = testInfo.outputPath("markers.json");
  await download.saveAs(file);
  const exported = JSON.parse(await readFile(file, "utf8"));
  expect(exported).toEqual({ version: 2, currentTrackId: id, markersByTrack: saved });
  const replacement = [{ label: "Импортированная метка", time: 12.5 }];
  await importJson(page, replacement);
  await expect.poll(async () => (await markerStorage(page))[id]).toEqual(replacement);
  for (const otherId of Object.keys(saved).filter((key) => key !== id)) {
    expect((await markerStorage(page))[otherId]).toEqual(saved[otherId]);
  }
  await page.locator("#importMarkersInput").setInputFiles(file);
  await expect.poll(() => markerStorage(page)).toEqual(saved);
  await loadLibrary(page);
  expect(await markerStorage(page)).toEqual(saved);
});

for (const value of [
  "{", { version: 2 }, [null], [{ label: 7, time: 1 }],
  [{ label: "Строка вместо числа", time: "1" }], [{ label: "Отрицательное время", time: -1 }],
  [{ label: "Некорректный ID", time: 1, id: 7 }],
  { markersByTrack: "invalid" }, { markersByTrack: [] }, { markersByTrack: { other: [null] } }
]) {
  test(`неверный JSON ${JSON.stringify(value)} сохраняет текущие метки`, async ({ page }) => {
    await loadLibrary(page, { seed: true });
    await openTrack(page, loco);
    await pauseAudio(page);
    const saved = await markerStorage(page);
    await openSideMenu(page);
    const dialogPromise = page.waitForEvent("dialog");
    const importing = importJson(page, value);
    const dialog = await dialogPromise;
    expect(dialog.message()).toContain("Не удалось импортировать JSON");
    await dialog.accept();
    await importing;
    expect(await markerStorage(page)).toEqual(saved);
    await expect(page.locator("#markerList > .marker")).toHaveCount(saved[catalog.find((track) => track.name === loco).id].length);
    await loadLibrary(page);
    expect(await markerStorage(page)).toEqual(saved);
  });
}

test("JSON-массив применяется к треку выбранному до начала чтения", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await openTrack(page, loco);
  await pauseAudio(page);
  const targetId = catalog.find((track) => track.name === loco).id;
  const before = await markerStorage(page);
  await page.evaluate(() => {
    const original = FileReader.prototype.readAsText;
    FileReader.prototype.readAsText = function (file, ...args) {
      FileReader.prototype.readAsText = original;
      window.releaseMarkerRead = () => original.call(this, file, ...args);
    };
  });
  await openSideMenu(page);
  const imported = [{ label: "Только для прежнего трека", time: 12.5 }];
  await importJson(page, imported);
  await expect.poll(() => page.evaluate(() => typeof window.releaseMarkerRead)).toBe("function");
  await page.locator("#closeMenu").click();
  await showLibrary(page);
  await openTrack(page, catalog[0].name);
  await pauseAudio(page);
  await page.evaluate(() => window.releaseMarkerRead());
  await expect.poll(async () => (await markerStorage(page))[targetId]).toEqual(imported);
  expect((await markerStorage(page))[catalog[0].id]).toEqual(before[catalog[0].id]);
  expect(await selectedId(page)).toBe(catalog[0].id);
  await expect(page.locator("#trackName")).toHaveText(trackTitle(catalog[0].name));
});

test("две вкладки сохраняют независимые изменения меток и чтение не перезаписывает данные", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await openTrack(page, loco);
  await pauseAudio(page);
  const second = await page.context().newPage();
  await loadLibrary(second);
  await openTrack(second, catalog[0].name);
  await pauseAudio(second);
  const targetId = catalog.find((track) => track.name === loco).id;
  await page.locator("#markerForm > summary").click();
  await page.locator("#markerLabel").fill("Из первой вкладки");
  await page.locator("#markerTime").fill("15");
  await page.locator("#addMarker").click();
  await expect.poll(async () => (await markerStorage(page))[targetId].some((marker) => marker.label === "Из первой вкладки")).toBe(true);
  await showLibrary(second);
  await openTrack(second, catalog[2].name);
  await pauseAudio(second);
  expect((await markerStorage(second))[targetId].some((marker) => marker.label === "Из первой вкладки")).toBe(true);
  await second.locator("#markerForm > summary").click();
  await second.locator("#markerLabel").fill("Из второй вкладки");
  await second.locator("#markerTime").fill("18");
  await second.locator("#addMarker").click();
  await expect.poll(async () => (await markerStorage(second))[catalog[2].id].some((marker) => marker.label === "Из второй вкладки")).toBe(true);
  const saved = await markerStorage(page);
  expect(saved[targetId].some((marker) => marker.label === "Из первой вкладки")).toBe(true);
  expect(saved[catalog[2].id].some((marker) => marker.label === "Из второй вкладки")).toBe(true);
  await expect(page.locator("#markerList > .marker")).toHaveCount(saved[targetId].length);
  await loadLibrary(page);
  expect(await markerStorage(page)).toEqual(saved);
});

test("мини-плеер и детали сохраняют playback, перемотка работает по всей полосе", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await readyAudio(page);
  await page.locator("#miniPlayPauseButton").click();
  await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeGreaterThan(0);
  const source = await page.locator("#audio").getAttribute("src");
  await page.locator("#openCurrentTrack").click();
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  expect(await page.locator("#audio").getAttribute("src")).toBe(source);
  expect(await page.locator("#audio").evaluate((audio) => audio.paused)).toBe(false);
  await pauseAudio(page);
  const duration = await page.locator("#audio").evaluate((audio) => audio.duration);
  await seekPercent(page, 25);
  const position = await page.locator("#audio").evaluate((audio) => audio.currentTime);
  expect(position).toBeCloseTo(duration * 0.25, 0);
  await page.locator("#back5").click();
  expect(await page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeCloseTo(position - 5, 0);
  await page.locator("#forward5").click();
  expect(await page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeCloseTo(position, 0);
  const slider = page.locator("#progressBar");
  await slider.press("Home");
  await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeLessThan(0.1);
  await page.locator("#back5").click();
  expect(await page.locator("#audio").evaluate((audio) => audio.currentTime)).toBe(0);
  await page.locator("#forward5").click();
  expect(await page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeCloseTo(5, 0);
  await slider.press("End");
  await expect.poll(() => page.locator("#audio").evaluate((audio) => Math.abs(audio.duration - audio.currentTime))).toBeLessThan(0.5);
  await page.locator("#forward5").click();
  await expect.poll(() => page.locator("#audio").evaluate((audio) => Math.abs(audio.duration - audio.currentTime))).toBeLessThan(0.5);
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 30, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  expect(await page.locator("#audio").evaluate((audio) => audio.currentTime)).toBe(0);
  await showLibrary(page);
  expect(await page.locator("#audio").getAttribute("src")).toBe(source);
  expect(await page.locator("#audio").evaluate((audio) => audio.paused)).toBe(true);
});

test("детали закрываются свайпом вниз из области содержимого", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "Сенсорный сценарий мобильного проекта");
  await loadLibrary(page, { seed: true });
  await openTrack(page, loco);
  await pauseAudio(page);
  const source = await page.locator("#audio").getAttribute("src");
  await swipe(page, "#trackName", "down");
  await expect(page.locator("#libraryView")).toBeVisible();
  expect(await page.locator("#audio").getAttribute("src")).toBe(source);
  await expect(page.locator("#miniPlayer")).toBeVisible();
});

test("первый свайп по меткам прокручивает список, повторный закрывает детали", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "Сенсорный сценарий мобильного проекта");
  await loadLibrary(page, { seed: true });
  await openTrack(page, loco);
  await pauseAudio(page);
  const source = await page.locator("#audio").getAttribute("src");
  const scroll = page.locator(".markers-scroll");
  const initialScroll = await scroll.evaluate((element) => {
    element.scrollTop = 180;
    return element.scrollTop;
  });
  expect(initialScroll).toBeGreaterThan(0);
  await swipe(page, ".markers-scroll", "down");
  await expect(page.locator("#trackView")).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/is-dismissing-track/);
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeLessThan(initialScroll);
  await swipe(page, ".markers-scroll", "down");
  await expect(page.locator("#libraryView")).toBeVisible();
  expect(await page.locator("#audio").getAttribute("src")).toBe(source);
});

for (const reset of ["up", "left", "cancel", "tap", "menu"]) {
  test(`жест ${reset} сбрасывает повторное закрытие области меток`, async ({ page }, testInfo) => {
    test.skip(!testInfo.project.use.hasTouch, "Сенсорный сценарий мобильного проекта");
    await loadLibrary(page, { seed: true });
    await openTrack(page, loco);
    await pauseAudio(page);
    await swipe(page, ".markers-stage-header", "down");
    await expect(page.locator("#trackView")).toBeVisible();

    if (reset === "menu") {
      await openSideMenu(page);
      await page.locator("#closeMenu").click();
      expect(await page.locator("#sideMenu").evaluate((menu) => getComputedStyle(menu).pointerEvents)).toBe("none");
    } else if (reset === "tap") {
      const box = await page.locator(".markers-stage-header").boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    } else {
      await swipe(page, ".markers-stage-header", reset === "cancel" ? "down" : reset, { cancel: reset === "cancel" });
    }

    await swipe(page, ".markers-stage-header", "down");
    await expect(page.locator("#trackView")).toBeVisible();
    await expect(page.locator("body")).not.toHaveClass(/is-dismissing-track/);
    await swipe(page, ".markers-stage-header", "down");
    await expect(page.locator("#libraryView")).toBeVisible();
  });
}

test("смена источника и повторное открытие сбрасывают первый свайп по меткам", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "Сенсорный сценарий мобильного проекта");
  await loadLibrary(page, { seed: true });
  await openTrack(page, loco);
  await pauseAudio(page);
  const previous = await selectedId(page);
  await swipe(page, ".markers-stage-header", "down");
  await expect(page.locator("#trackView")).toBeVisible();
  await page.locator("#nextTrack").click();
  await expect.poll(() => selectedId(page)).not.toBe(previous);
  await readyAudio(page);
  await pauseAudio(page);
  await swipe(page, ".markers-stage-header", "down");
  await expect(page.locator("#trackView")).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/is-dismissing-track/);
  await showLibrary(page);
  await page.locator("#openCurrentTrack").click();
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await swipe(page, ".markers-stage-header", "down");
  await expect(page.locator("#trackView")).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/is-dismissing-track/);
  await swipe(page, ".markers-stage-header", "down");
  await expect(page.locator("#libraryView")).toBeVisible();
});

for (const [duplicate, canonicalSelected] of [[false, false], [true, false], [true, true]]) {
  test(`ручная миграция старого ID ${duplicate ? "объединяет дубликаты" : "сохраняет запись"} при выборе ${canonicalSelected ? "канонической" : "старой"} записи`, async ({ page }) => {
    const preset = catalog.find((track) => track.legacyIds?.length);
    const legacyId = preset.legacyIds[0];
    const legacyMarkers = [{ label: "Общая", time: 12 }, { label: "Из старой записи", time: 24 }];
    const canonicalMarkers = [{ label: "Общая", time: 12 }, { label: "Из новой записи", time: 36 }];
    await page.route("**/app.js", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
    await page.goto("/");
    await page.evaluate(async ({ preset, duplicate, canonicalSelected, legacyMarkers, canonicalMarkers }) => {
      const data = await (await fetch(preset.audio)).arrayBuffer();
      const legacyId = preset.legacyIds[0];
      await new Promise((resolve, reject) => {
        const opening = indexedDB.open("beatmarks-audio-db", 2);
        opening.onupgradeneeded = () => opening.result.createObjectStore("tracks", { keyPath: "id" });
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          const tx = db.transaction("tracks", "readwrite");
          const store = tx.objectStore("tracks");
          store.put({ id: legacyId, name: preset.name, displayName: "Мой старый трек", lastModified: preset.lastModified, savedAt: "2026-01-01", data });
          if (duplicate) store.put({ id: preset.id, name: canonicalSelected ? preset.name : preset.displayName, displayName: canonicalSelected ? preset.displayName : "Каноническое название", lastModified: preset.lastModified, savedAt: "2026-01-02", data });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
      localStorage.setItem("beatmarks-last-track-id", canonicalSelected ? preset.id : legacyId);
      localStorage.setItem("beatmarks-markers-v2", JSON.stringify({
        [legacyId]: legacyMarkers, ...(duplicate ? { [preset.id]: canonicalMarkers } : {})
      }));
    }, { preset, duplicate, canonicalSelected, legacyMarkers, canonicalMarkers });
    await page.unroute("**/app.js");
    await loadLibrary(page, { count: duplicate ? 2 : 1 });
    expect(await selectedId(page)).toBe(canonicalSelected ? preset.id : legacyId);
    await openSideMenu(page);
    await page.locator("#loadInitialTracksButton").click();
    await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length);
    await expect(page.locator("#initialTracksStatus")).toBeHidden();
    expect(await selectedId(page)).toBe(preset.id);
    await expect(page.locator("#miniTrackName")).toHaveText("Мой старый трек");
    const saved = await markerStorage(page);
    expect(saved[legacyId]).toBeUndefined();
    expect(saved[preset.id].map(({ label, time }) => ({ label, time })).sort((a, b) => a.time - b.time)).toEqual(duplicate ? [...legacyMarkers, canonicalMarkers[1]] : legacyMarkers);
    const records = await storedTrackMetadata(page);
    expect(records.some((track) => track.id === legacyId)).toBe(false);
    expect(records.find((track) => track.id === preset.id)).toEqual({ id: preset.id, name: preset.name, displayName: "Мой старый трек" });
    await loadLibrary(page);
    expect(await selectedId(page)).toBe(preset.id);
    expect(await markerStorage(page)).toEqual(saved);
  });
}

test("версия 1 с Blob и сохранёнными метками мигрирует без потери данных", async ({ page }) => {
  await page.route("**/app.js", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async () => {
    const blob = await (await fetch("./tracks/loco.mp3")).blob();
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("beatmarks-audio-db", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("tracks", { keyPath: "id" });
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("tracks", "readwrite");
        tx.objectStore("tracks").put({ id: "legacy", name: "Legacy.mp3", size: blob.size, blob, savedAt: "2026-01-01" });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
    localStorage.setItem("beatmarks-last-track-id", "legacy");
    localStorage.setItem("beatmarks-markers-v2", JSON.stringify({ legacy: [{ label: "Старая метка", time: 22 }] }));
  });
  await page.unroute("**/app.js");
  await loadLibrary(page, { count: 1 });
  await expect(page.locator("#miniTrackName")).toHaveText("Legacy");
  const source = await page.locator("#audio").getAttribute("src");
  await openSideMenu(page);
  await page.locator("#loadInitialTracksButton").click();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length + 1);
  await expect(page.locator("#initialTracksStatus")).toBeHidden();
  expect(await selectedId(page)).toBe("legacy");
  expect(await page.locator("#audio").getAttribute("src")).toBe(source);
  await page.locator("#closeMenu").click();
  await openTrack(page, "Legacy.mp3");
  await pauseAudio(page);
  await expect(page.locator("#markerList > .marker")).toHaveCount(1);
  expect((await markerStorage(page)).legacy).toEqual([{ label: "Старая метка", time: 22 }]);
});
