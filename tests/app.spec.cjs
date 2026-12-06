const path = require("node:path");
const { copyFile, readFile } = require("node:fs/promises");
const {
  test, expect, root, catalog, loadLibrary, trackTitle, trackRow, openTrack, readyAudio,
  pauseAudio, showLibrary, openJson, importJson, markerStorage, selectedId, seekPercent, swipe
} = require("./helpers.cjs");

const loco = "Loco.mp3";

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

async function savedResetState(page) {
  return page.evaluate(() => ({
    selectedId: localStorage.getItem("beatmarks-last-track-id"),
    markers: JSON.parse(localStorage.getItem("beatmarks-markers-v2") || "{}"),
    names: Array.from(document.querySelectorAll("#trackList > .track-row .marker-label"), (label) => label.textContent),
    preRoll: document.getElementById("preRollSeconds").value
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
  await openJson(page);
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
  await page.locator("#markerLabel").fill("Незавершённая метка");
  await page.locator("#markerTime").fill("18");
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

test("начальный набор не запрашивается до явной загрузки из пустой библиотеки", async ({ page }) => {
  const requests = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname.endsWith("/initial-tracks.json") || /\.mp3$/i.test(pathname)) requests.push(pathname);
  });
  await loadLibrary(page, { count: 0 });
  await expect(page.locator("#miniPlayer")).toBeHidden();
  await openJson(page);
  await expect(page.locator("#loadInitialTracksButton")).toBeVisible();
  await expect(page.locator("#resetTracksButton")).toBeVisible();
  await page.locator("#closeMenu").click();
  expect(requests).toEqual([]);
  await loadLibrary(page, { count: 0 });
  expect(requests).toEqual([]);
  await page.locator("#emptyInitialTracksButton").click();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length);
  await expect(page.locator("#initialTracksStatus")).toBeHidden();
  await expect(page.locator("#emptyInitialTracksButton")).toBeHidden();
  expect(requests.filter((name) => name.endsWith("/initial-tracks.json"))).toHaveLength(1);
  expect(requests.filter((name) => /\.mp3$/i.test(name))).toHaveLength(catalog.length);
  await openJson(page);
  await expect(page.locator("#loadInitialTracksButton")).toBeVisible();
});

test("контекстное меню переименовывает и удаляет открытый трек", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await expect(page.locator("#openMenu")).toHaveAttribute("aria-label", "Открыть меню библиотеки");
  await openJson(page);
  await expect(page.locator("#menuTitle")).toHaveText("Библиотека");
  await expect(page.locator("#librarySettings")).toBeVisible();
  await expect(page.locator("#resetTracksButton")).toBeVisible();
  await expect(page.locator("#loadInitialTracksButton")).toBeVisible();
  await expect(page.locator("#trackSettings")).toBeHidden();
  await expect(page.locator("#jsonActions")).toBeHidden();
  await page.locator("#closeMenu").click();
  await openTrack(page, loco);
  await pauseAudio(page);
  const id = await selectedId(page);
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe("Loco");
  await expect(page.locator("#openMenu")).toHaveAttribute("aria-label", "Открыть меню трека");
  await openJson(page);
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
  await openJson(page);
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
  const missingId = `${missing.name}__${missing.size}__${missing.lastModified}`;
  const restoredMarkers = JSON.parse(await readFile(path.join(root, missing.markers), "utf8"));
  await expect(page.locator("#emptyInitialTracksButton")).toBeHidden();
  await openJson(page);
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
  const firstId = `${first.name}__${first.size}__${first.lastModified}`;
  const expectedMarkers = Object.fromEntries(await Promise.all(catalog.map(async (preset) => [
    `${preset.name}__${preset.size}__${preset.lastModified}`,
    JSON.parse(await readFile(path.join(root, preset.markers), "utf8"))
  ])));
  await openJson(page);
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
    const lastId = `${last.name}__${last.size}__${last.lastModified}`;
    if (failure === "network") {
      await page.route(`**/${last.audio.replace(/^\.\//, "")}`, (route) => route.abort());
    } else if (failure === "abort") {
      await page.evaluate((lastId) => {
        const originalPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, ...args) {
          const request = originalPut.call(this, value, ...args);
          if (this.name === "initialTracks" && value.id === lastId) {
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

    await openJson(page);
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
      expect(written.selectedId).toBe(`${first.name}__${first.size}__${first.lastModified}`);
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
  await loadLibrary(page, { count: 0 });
  expect((await markerStorage(page))[firstId]).toBeUndefined();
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
  await loadLibrary(page, { count: catalog.length + 1 });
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
  await loadLibrary(page);
  await expect(trackRow(page, "Урок 1.2")).toHaveCount(0);
});

for (const preset of [
  catalog.find((track) => track.name === loco),
  catalog.find((track) => !/\.[^/.]+$/.test(track.name))
]) {
  test(`скачивание ${preset.name} сохраняет исходный файл и воспроизведение после переименования`, async ({ page }, testInfo) => {
    await loadLibrary(page, { seed: true });
    await openTrack(page, preset.name);
    await pauseAudio(page);
    await openJson(page);
    await page.locator("#renameTrackName").fill("Мой урок 1.2");
    await page.locator("#saveTrackName").click();
    await expect(page.locator("#trackName")).toHaveText("Мой урок 1.2");
    await expect(page.locator("#saveTrackName")).toBeEnabled();
    await page.locator("#closeMenu").click();
    await page.locator("#audio").evaluate((audio) => { audio.currentTime = 25; });
    await page.locator("#playPauseButton").click();
    await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.paused)).toBe(false);
    await openJson(page);
    const filename = /\.[^/.]+$/.test(preset.name) ? preset.name : `${preset.name}.mp3`;
    await expectAudioDownload(page, testInfo, filename, path.join(root, preset.audio));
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
  await openJson(page);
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
  await markerAction(page, "Новая метка", "Изменить");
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
  await openJson(page);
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

for (const value of ["{", JSON.stringify({ version: 2 })]) {
  test(`неверный JSON ${value} сохраняет текущие метки`, async ({ page }) => {
    await loadLibrary(page, { seed: true });
    await openTrack(page, loco);
    await pauseAudio(page);
    const saved = await markerStorage(page);
    await openJson(page);
    const dialogPromise = page.waitForEvent("dialog");
    const importing = importJson(page, value);
    const dialog = await dialogPromise;
    expect(dialog.message()).toContain("Не удалось импортировать JSON");
    await dialog.accept();
    await importing;
    expect(await markerStorage(page)).toEqual(saved);
  });
}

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
      await openJson(page);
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
  await openJson(page);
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
