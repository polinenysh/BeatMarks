const path = require("node:path");
const { copyFile, readFile } = require("node:fs/promises");
const {
  test, expect, root, catalog, loadLibrary, trackRow, openTrack, readyAudio,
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

test("начальные треки и их метки доступны после обновления", async ({ page }) => {
  await loadLibrary(page);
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

test("повтор загрузки продолжает частичный результат и сохраняет удаление", async ({ page }) => {
  await page.route("**/tracks/loco.mp3", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("#retryInitialTracks")).toBeVisible();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(1);
  const firstId = await selectedId(page);
  expect((await markerStorage(page))[firstId]).toHaveLength(12);
  page.once("dialog", (dialog) => dialog.accept());
  await trackAction(page, catalog[0].name, "Удалить");
  await expect(page.locator("#trackList > .track-row")).toHaveCount(0);
  await page.unroute("**/tracks/loco.mp3");
  await page.locator("#retryInitialTracks").click();
  await expect(page.locator("#initialTracksStatus")).toBeHidden();
  await expect(page.locator("#trackList > .track-row")).toHaveCount(catalog.length - 1);
  await loadLibrary(page, catalog.length - 1);
  await expect(trackRow(page, catalog[0].name)).toHaveCount(0);
  expect((await markerStorage(page))[firstId]).toBeUndefined();
});

test("импорт MP3, переименование, повторный импорт и удаление", async ({ page }, testInfo) => {
  await loadLibrary(page);
  const file = testInfo.outputPath("Practice.Mix.mp3");
  await copyFile(path.join(root, "tracks/loco.mp3"), file);
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#addTrackButton").click();
  await (await chooser).setFiles(file);
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await expect(page.locator("#trackName")).toHaveText("Practice.Mix");
  await readyAudio(page);
  await pauseAudio(page);
  const id = await selectedId(page);
  await showLibrary(page);
  page.once("dialog", (dialog) => dialog.accept("Урок 1.2"));
  await trackAction(page, "Practice.Mix.mp3", "Переименовать");
  await expect(trackRow(page, "Урок 1.2")).toBeVisible();
  await expect(page.locator("#miniTrackName")).toHaveText("Урок 1.2");
  await loadLibrary(page, catalog.length + 1);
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

test("метки создаются, редактируются, запускаются с прероллом и удаляются", async ({ page }) => {
  await loadLibrary(page);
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
  await page.locator("#preRollSeconds").fill("3");
  await page.locator("#markerList").getByRole("button", { name: "Перейти к метке Изменённая метка", exact: true }).click();
  await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(41.3);
  await pauseAudio(page);
  expect(await page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeLessThan(43);
  await loadLibrary(page);
  await openTrack(page, loco);
  await pauseAudio(page);
  await expect(page.locator("#preRollSeconds")).toHaveValue("3");
  await expect(page.locator("#markerList > .marker")).toHaveCount(10);
  await markerAction(page, "Изменённая метка", "Удалить");
  await expect(page.locator("#markerList > .marker")).toHaveCount(9);
  const id = await selectedId(page);
  expect((await markerStorage(page))[id].some((marker) => marker.label === "Изменённая метка")).toBe(false);
});

test("отрицательное время метки отклоняется без записи", async ({ page }) => {
  await loadLibrary(page);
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
  await loadLibrary(page);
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
    await loadLibrary(page);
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
  await loadLibrary(page);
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
  await loadLibrary(page);
  await openTrack(page, loco);
  await pauseAudio(page);
  const source = await page.locator("#audio").getAttribute("src");
  await swipe(page, "#trackName", "down");
  await expect(page.locator("#libraryView")).toBeVisible();
  expect(await page.locator("#audio").getAttribute("src")).toBe(source);
  await expect(page.locator("#miniPlayer")).toBeVisible();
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
  await loadLibrary(page, catalog.length + 1);
  await expect(page.locator("#miniTrackName")).toHaveText("Legacy");
  await openTrack(page, "Legacy.mp3");
  await pauseAudio(page);
  await expect(page.locator("#markerList > .marker")).toHaveCount(1);
  expect((await markerStorage(page)).legacy).toEqual([{ label: "Старая метка", time: 22 }]);
});
