const path = require("node:path");
const { readFileSync } = require("node:fs");
const { test: base, expect } = require("playwright/test");

const root = path.resolve(__dirname, "..");
const catalog = JSON.parse(readFileSync(path.join(root, "initial-tracks.json"), "utf8"));
const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    const observePage = (observedPage) => observedPage.on("pageerror", (error) => errors.push(error.message));
    observePage(page);
    page.context().on("page", observePage);
    await use(page);
    page.context().off("page", observePage);
    expect(errors, "Необработанные ошибки приложения").toEqual([]);
  }
});

async function loadLibrary(page, { count = catalog.length, seed = false } = {}) {
  await page.goto("/");
  await expect(page.locator("#libraryView")).toBeVisible();
  await expect(page.locator("#loadInitialTracksButton")).toBeEnabled();
  if (seed && count > 0) {
    await expect(page.locator("#trackList > .track-row")).toHaveCount(0);
    await page.locator("#emptyInitialTracksButton").click();
    await expect(page.locator("#loadInitialTracksButton")).toBeEnabled();
  }
  await expect(page.locator("#trackList > .track-row")).toHaveCount(count);
  await expect(page.locator("#initialTracksStatus")).toBeHidden();
  await expect(page.locator("#loadInitialTracksButton")).toBeEnabled();
  if (count === 0) await expect(page.locator("#emptyInitialTracksButton")).toBeVisible();
  else await expect(page.locator("#emptyInitialTracksButton")).toBeHidden();
}

function trackTitle(name) {
  const preset = catalog.find((track) => track.name === name);
  return preset?.displayName || name.replace(/\.mp3$/i, "");
}

function trackRow(page, name) {
  return page.locator("#trackList").getByRole("button", { name: `Открыть трек ${trackTitle(name)}`, exact: true });
}

async function openTrack(page, name) {
  await trackRow(page, name).click();
  await expect(page.locator("#trackView")).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await readyAudio(page);
}

async function readyAudio(page) {
  await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.duration)).toBeGreaterThan(0);
}

async function pauseAudio(page) {
  if (!await page.locator("#audio").evaluate((audio) => audio.paused)) {
    const button = await page.locator("#trackView").isVisible() ? "#playPauseButton" : "#miniPlayPauseButton";
    await page.locator(button).click();
  }
  await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.paused)).toBe(true);
}

async function showLibrary(page) {
  await page.locator("#backToLibrary").click();
  await expect(page.locator("#libraryView")).toBeVisible();
  await expect(page.locator("#trackView")).toBeHidden();
}

async function openSideMenu(page) {
  await page.locator("#openMenu").click();
  await expect(page.locator("#sideMenu")).toHaveClass(/open/);
}

async function importJson(page, value) {
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#importMarkersButton").click();
  await (await chooser).setFiles({
    name: "markers.json",
    mimeType: "application/json",
    buffer: Buffer.from(typeof value === "string" ? value : JSON.stringify(value))
  });
}

async function markerStorage(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("beatmarks-markers-v2") || "{}"));
}

async function selectedId(page) {
  return page.evaluate(() => localStorage.getItem("beatmarks-last-track-id"));
}

async function observeTrackReads(page) {
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.getAll;
    window.trackReads = 0;
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === "tracks") window.trackReads += 1;
      return original.apply(this, args);
    };
  });
}

async function seekPercent(page, percent) {
  const slider = page.locator("#progressBar");
  await expect(slider).toBeEnabled();
  const box = await slider.boundingBox();
  await page.mouse.click(box.x + box.width * percent / 100, box.y + box.height / 2);
}

async function swipe(page, selector, direction, { cancel = false } = {}) {
  const box = await page.locator(selector).boundingBox();
  const horizontal = direction === "left" || direction === "right";
  const startX = box.x + box.width * (direction === "left" ? 0.8 : direction === "right" ? 0.2 : 0.5);
  const startY = box.y + box.height / 2;
  const distanceX = horizontal ? box.width * (direction === "left" ? -0.6 : 0.6) : 0;
  const distanceY = horizontal ? 0 : direction === "up" ? -100 : 100;
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: startX, y: startY, id: 1 }]
  });
  for (let step = 1; step <= 6; step += 1) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: startX + distanceX * step / 6, y: startY + distanceY * step / 6, id: 1 }]
    });
  }
  await session.send("Input.dispatchTouchEvent", { type: cancel ? "touchCancel" : "touchEnd", touchPoints: [] });
  await session.detach();
}

module.exports = {
  test, expect, root, catalog, loadLibrary, trackTitle, trackRow, openTrack, readyAudio,
  pauseAudio, showLibrary, openSideMenu, importJson, markerStorage, selectedId, observeTrackReads, seekPercent, swipe
};
