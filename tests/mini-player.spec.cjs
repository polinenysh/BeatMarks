const {
  test, expect, catalog, loadLibrary, trackTitle, trackRow, openTrack, readyAudio,
  pauseAudio, showLibrary, selectedId, observeTrackReads, swipe
} = require("./helpers.cjs");

const loco = "Loco";

async function trackOrder(page) {
  return page.locator("#trackList > .track-row .marker-label").allTextContents();
}

async function preparePlayer(page, time = 37.25) {
  await loadLibrary(page, { seed: true });
  await openTrack(page, loco);
  await pauseAudio(page);
  await page.locator("#audio").evaluate((audio, position) => { audio.currentTime = position; }, time);
  await showLibrary(page);
  const names = await trackOrder(page);
  return { id: await selectedId(page), next: names[(names.indexOf(loco) + 1) % names.length] };
}

async function switchMini(page, direction, name) {
  await page.locator(direction > 0 ? "#miniNextTrack" : "#miniPrevTrack").click();
  await expect(trackRow(page, name)).toHaveClass(/is-current/);
  await expect(page.locator("#miniPlayer")).toHaveAttribute("aria-busy", "false");
  await readyAudio(page);
}

async function playMini(page) {
  await page.locator("#miniPlayPauseButton").click();
  await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.paused)).toBe(false);
}

async function freezeSwitch(page) {
  await page.addStyleTag({ content: ".mini-track-content[data-switch-phase] { animation-play-state: paused !important; }" });
}

async function finishPhase(page, phase) {
  const content = page.locator("#miniTrackContent");
  await expect(content).toHaveAttribute("data-switch-phase", phase);
  await content.evaluate((element) => {
    for (const animation of element.getAnimations()) animation.finish();
  });
}

async function touchGesture(page, dx, dy, cancel = false) {
  const box = await page.locator("#miniPlayer").boundingBox();
  const x = box.x + 5;
  const y = box.y + box.height / 2;
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart", touchPoints: [{ x, y, id: 1 }]
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove", touchPoints: [{ x: x + dx, y: y + dy, id: 1 }]
  });
  await session.send("Input.dispatchTouchEvent", {
    type: cancel ? "touchCancel" : "touchEnd", touchPoints: []
  });
  await session.detach();
}

test("открытие трека использует анимацию, а фон приложения чёрный", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await page.addStyleTag({ content: ".is-opening-track .track-view { animation-play-state: paused !important; }" });
  await trackRow(page, loco).click();
  await expect(page.locator("body")).toHaveClass(/is-opening-track/);
  const animations = await page.locator("#trackView").evaluate((element) => element.getAnimations().map((animation) => animation.animationName));
  expect(animations).toContain("reveal-track");
  await expect(page.locator("#backToLibrary")).toHaveCSS("pointer-events", "none");
  await page.locator("#trackView").evaluate((element) => {
    element.getAnimations().find((animation) => animation.animationName === "reveal-track").finish();
  });
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await expect(page.locator("#trackName")).toHaveText("Loco");
  await expect(page.locator("#trackView")).toBeVisible();
});

test("кнопки мини-плеера переключают треки в обоих направлениях по кругу", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  const names = await trackOrder(page);
  await openTrack(page, names[names.length - 1]);
  await pauseAudio(page);
  await showLibrary(page);
  await switchMini(page, 1, names[0]);
  await expect(page.locator("#miniTrackName")).toHaveText(names[0]);
  expect(await page.locator("#audio").evaluate((audio) => audio.paused)).toBe(false);
  await switchMini(page, -1, names[names.length - 1]);
  await expect(page.locator("#libraryView")).toBeVisible();
});

test("новый источник и воспроизведение появляются только после обеих фаз анимации", async ({ page }) => {
  const previous = await preparePlayer(page);
  await playMini(page);
  const source = await page.locator("#audio").getAttribute("src");
  await freezeSwitch(page);
  await page.evaluate(() => {
    const audio = document.getElementById("audio");
    const content = document.getElementById("miniTrackContent");
    window.miniEvents = [];
    document.addEventListener("animationend", (event) => {
      if (event.target === content) {
        window.miniEvents.push({ kind: event.animationName, source: audio.getAttribute("src"), paused: audio.paused });
      }
    }, true);
    new MutationObserver(() => {
      window.miniEvents.push({ kind: "source", source: audio.getAttribute("src") });
    }).observe(audio, { attributes: true, attributeFilter: ["src"] });
    audio.addEventListener("play", () => {
      window.miniEvents.push({ kind: "play", source: audio.getAttribute("src"), title: navigator.mediaSession.metadata?.title });
    });
  });
  await page.locator("#miniNextTrack").click();
  await expect(page.locator("#miniTrackContent")).toHaveAttribute("data-switch-phase", "out");
  expect(await selectedId(page)).toBe(previous.id);
  expect(await page.locator("#audio").getAttribute("src")).toBe(source);
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe(loco);
  await finishPhase(page, "out");
  await expect(page.locator("#miniTrackContent")).toHaveAttribute("data-switch-phase", "in");
  await expect(page.locator("#miniTrackName")).toHaveText(previous.next);
  expect(await selectedId(page)).toBe(previous.id);
  expect(await page.locator("#audio").getAttribute("src")).toBe(source);
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe(loco);
  expect(await page.locator("#audio").evaluate((audio) => audio.paused)).toBe(true);
  expect((await page.evaluate(() => window.miniEvents)).map((event) => event.kind)).toEqual(["switch-track-out"]);
  await finishPhase(page, "in");
  await expect(trackRow(page, previous.next)).toHaveClass(/is-current/);
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe(previous.next);
  await expect.poll(() => page.evaluate(() => window.miniEvents.map((event) => event.kind))).toEqual([
    "switch-track-out", "switch-track-in", "source", "play"
  ]);
  const events = await page.evaluate(() => window.miniEvents);
  for (const event of events.slice(0, 2)) {
    expect(event.source).toBe(source);
    expect(event.paused).toBe(true);
  }
  expect(events[2].source).not.toBe(source);
  expect(events[3].source).toBe(events[2].source);
  expect(events[3].title).toBe(previous.next);
});

test("свайпы влево и вправо переключают трек без открытия деталей", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "Реальные сенсорные события мобильного проекта");
  const previous = await preparePlayer(page);
  await swipe(page, "#miniPlayer", "left");
  await expect(trackRow(page, previous.next)).toHaveClass(/is-current/);
  await expect(page.locator("#miniPlayer")).toHaveAttribute("aria-busy", "false");
  await swipe(page, "#miniPlayer", "right");
  await expect(trackRow(page, loco)).toHaveClass(/is-current/);
  await expect(page.locator("#miniPlayer")).toHaveAttribute("aria-busy", "false");
  await expect(page.locator("#libraryView")).toBeVisible();
  await expect(page.locator("#trackView")).toBeHidden();
});

test("короткий, вертикальный и отменённый жест не переключают трек", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "Реальные сенсорные события мобильного проекта");
  const previous = await preparePlayer(page);
  const source = await page.locator("#audio").getAttribute("src");
  for (const [dx, dy, cancel] of [[35, 0, false], [0, -70, false], [100, 0, true]]) {
    await touchGesture(page, dx, dy, cancel);
    expect(await selectedId(page)).toBe(previous.id);
    expect(await page.locator("#audio").getAttribute("src")).toBe(source);
    await expect(page.locator("#miniTrackContent")).not.toHaveAttribute("data-switch-phase");
  }
});

for (const expired of [false, true]) {
  test(`возврат ${expired ? "после" : "до"} трёх секунд ${expired ? "начинает трек заново" : "сохраняет точную позицию"}`, async ({ page }) => {
    const previous = await preparePlayer(page);
    await switchMini(page, 1, previous.next);
    if (expired) await page.waitForTimeout(3100);
    await switchMini(page, -1, loco);
    const position = await page.locator("#audio").evaluate((audio) => audio.currentTime);
    if (expired) {
      expect(position).toBeLessThan(2);
    } else {
      expect(position).toBeGreaterThanOrEqual(37.2);
      expect(position).toBeLessThan(39);
    }
  });
}

test("повторные нажатия во время перехода не перескакивают через трек", async ({ page }) => {
  const previous = await preparePlayer(page);
  await freezeSwitch(page);
  await page.evaluate(() => {
    document.getElementById("miniNextTrack").click();
    document.getElementById("miniNextTrack").click();
    document.getElementById("miniPrevTrack").click();
  });
  await expect(page.locator("#miniNextTrack")).toBeDisabled();
  await expect(page.locator("#miniPrevTrack")).toBeDisabled();
  await expect(page.locator("#miniPlayPauseButton")).toBeDisabled();
  await finishPhase(page, "out");
  await finishPhase(page, "in");
  await expect(trackRow(page, previous.next)).toHaveClass(/is-current/);
  await expect(page.locator("#miniNextTrack")).toBeEnabled();
});

test("открытие текущей строки отменяет переход и игнорирует запоздавший конец анимации", async ({ page }) => {
  const previous = await preparePlayer(page);
  await playMini(page);
  const source = await page.locator("#audio").getAttribute("src");
  await freezeSwitch(page);
  await page.locator("#miniNextTrack").click();
  await finishPhase(page, "out");
  await expect(page.locator("#miniTrackContent")).toHaveAttribute("data-switch-phase", "in");
  await trackRow(page, loco).click();
  await expect(page.locator("#trackView")).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await page.locator("#miniTrackContent").evaluate((element) => {
    element.dispatchEvent(new AnimationEvent("animationend", { animationName: "switch-track-in", bubbles: true }));
  });
  expect(await selectedId(page)).toBe(previous.id);
  expect(await page.locator("#audio").getAttribute("src")).toBe(source);
  await expect(page.locator("#miniTrackName")).toHaveText("Loco");
  expect(await page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe(loco);
  await expect(page.locator("#miniPlayer")).toHaveAttribute("aria-busy", "false");
  await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.paused)).toBe(false);
});

test("полный плеер переключает источник синхронно без чтения БД и сохраняет возврат", async ({ page }) => {
  const previous = await preparePlayer(page);
  await page.locator("#openCurrentTrack").click();
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await observeTrackReads(page);
  await page.evaluate(() => {
    const audio = document.getElementById("audio");
    const source = audio.getAttribute("src");
    document.getElementById("nextTrack").addEventListener("click", () => {
      window.fullPlayerSwitch = {
        previousSource: source,
        source: audio.getAttribute("src"),
        selectedId: localStorage.getItem("beatmarks-last-track-id"),
        phase: document.getElementById("miniTrackContent").dataset.switchPhase,
        reads: window.trackReads
      };
    }, { once: true });
  });
  await page.locator("#nextTrack").click();
  const result = await page.evaluate(() => window.fullPlayerSwitch);
  expect(result.source).not.toBe(result.previousSource);
  expect(result.selectedId).not.toBe(previous.id);
  expect(result.phase).toBeUndefined();
  expect(result.reads).toBe(0);
  await expect(page.locator("#trackName")).toHaveText(previous.next);
  await readyAudio(page);
  await pauseAudio(page);
  await page.locator("#prevTrack").click();
  expect(await selectedId(page)).toBe(previous.id);
  await readyAudio(page);
  await expect.poll(() => page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(37.2);
  expect(await page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeLessThan(39);
  expect(await page.evaluate(() => window.trackReads)).toBe(0);
});

test("единственный трек не перезапускается кнопками переключения", async ({ page }) => {
  await loadLibrary(page, { seed: true });
  await readyAudio(page);
  const currentName = await page.locator("#trackList > .track-row.is-current .marker-label").textContent();
  for (const preset of catalog.filter((track) => trackTitle(track.name) !== currentName)) {
    const row = trackRow(page, preset.name);
    await row.getByRole("button", { name: "Действия с треком" }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await row.getByRole("button", { name: "Удалить", exact: true }).click();
    await expect(row).toHaveCount(0);
  }
  const id = await selectedId(page);
  const source = await page.locator("#audio").getAttribute("src");
  await page.locator("#audio").evaluate((audio) => { audio.currentTime = 25; });
  for (const selector of ["#miniNextTrack", "#miniPrevTrack"]) {
    await page.locator(selector).click();
    await expect(page.locator("#miniPlayer")).toHaveAttribute("aria-busy", "false");
    expect(await selectedId(page)).toBe(id);
    expect(await page.locator("#audio").getAttribute("src")).toBe(source);
    expect(await page.locator("#audio").evaluate((audio) => audio.currentTime)).toBe(25);
    expect(await page.locator("#audio").evaluate((audio) => audio.paused)).toBe(true);
  }
});

for (const [errorName, changeSource] of [
  ["AbortError", false], ["NotAllowedError", true], ["NotAllowedError", false]
]) {
  test(`ошибка play ${errorName} ${changeSource ? "прежнего" : "текущего"} источника ${errorName === "NotAllowedError" && !changeSource ? "показывает предупреждение" : "игнорируется"}`, async ({ page }) => {
    await loadLibrary(page, { seed: true });
    await readyAudio(page);
    await pauseAudio(page);
    const dialogs = [];
    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());
      await dialog.accept();
    });
    await page.evaluate((errorName) => {
      const originalPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        HTMLMediaElement.prototype.play = originalPlay;
        return new Promise((resolve, reject) => {
          window.rejectPendingPlay = () => reject(new DOMException("Тестовый отказ play", errorName));
        });
      };
    }, errorName);
    await page.locator("#miniPlayPauseButton").click();
    await expect.poll(() => page.evaluate(() => typeof window.rejectPendingPlay)).toBe("function");
    if (changeSource) await openTrack(page, loco);
    const source = await page.locator("#audio").getAttribute("src");
    await page.evaluate(() => window.rejectPendingPlay());
    await page.evaluate(() => new Promise(requestAnimationFrame));
    if (errorName === "NotAllowedError" && !changeSource) {
      expect(dialogs).toHaveLength(1);
      expect(dialogs[0]).toContain("Не удалось запустить трек");
    } else {
      expect(dialogs).toEqual([]);
    }
    expect(await page.locator("#audio").getAttribute("src")).toBe(source);
  });
}

test("уменьшенная анимация сохраняет открытие, переключение и возврат", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const previous = await preparePlayer(page);
  await switchMini(page, 1, previous.next);
  await switchMini(page, -1, loco);
  expect(await page.locator("#audio").evaluate((audio) => audio.currentTime)).toBeGreaterThanOrEqual(37.2);
  await page.locator("#openCurrentTrack").click();
  await expect(page.locator("body")).not.toHaveClass(/is-opening-track/);
  await expect(page.locator("#trackView")).toBeVisible();
});
