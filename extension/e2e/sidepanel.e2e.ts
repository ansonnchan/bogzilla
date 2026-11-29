import type { Page } from "@playwright/test";
import { expect, savedBoards, test, wordshakePage } from "./extension";

const board = savedBoards()[0]!;

async function serveWordshake(page: Page, html: string, url = "https://wordshake.com/boggle") {
  await page.route("https://wordshake.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  await page.goto(url);
}

// The hinted word, read back from the panel: highlighted tiles in step order. Waits for the
// panel to draw one, since it renders asynchronously after opening.
async function hintedWord(panel: Page): Promise<string> {
  await expect(panel.locator(".tile.on").first()).toBeVisible();
  return panel.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".tile.on")]
      .sort((a, b) => Number(a.dataset.step) - Number(b.dataset.step))
      .map((t) => (t.textContent ?? "").toLowerCase())
      .join(""),
  );
}

test("shows the board and one hint with arrows", async ({ context, openPanel }) => {
  const game = await context.newPage();
  await serveWordshake(game, wordshakePage(board));
  const panel = await openPanel(game);

  await expect(panel.locator(".tile")).toHaveCount(16);
  await expect(panel.locator("#progress")).toHaveText(`0 / ${board.answers.length}`);
  const word = await hintedWord(panel);
  expect(board.answers).toContain(word);
  // One arrow per step between tiles.
  await expect(panel.locator("#arrows path")).toHaveCount(word.replace("qu", "q").length - 1);
});

test("finding the hinted word moves to the next hint", async ({ context, openPanel }) => {
  const game = await context.newPage();
  await serveWordshake(game, wordshakePage(board));
  const panel = await openPanel(game);
  const first = await hintedWord(panel);

  // What Wordshake does when a word is accepted: add it to the found list.
  await game.evaluate((w) => {
    document.querySelector(".word-columns")!.insertAdjacentHTML(
      "beforeend",
      `<div class="found-word"><span class="word-text">${w}</span></div>`,
    );
  }, first);

  await expect(panel.locator("#progress")).toHaveText(`1 / ${board.answers.length}`);
  await expect.poll(() => hintedWord(panel)).not.toBe(first);
  await expect(panel.locator("#found li")).toHaveText([first]);
});

test("the length filter picks a word of that length", async ({ context, openPanel }) => {
  const game = await context.newPage();
  await serveWordshake(game, wordshakePage(board));
  const panel = await openPanel(game);

  await panel.getByRole("button", { name: "5", exact: true }).click();
  await expect.poll(async () => (await hintedWord(panel)).length).toBe(5);
});

test("says so on a page that isn't Wordshake", async ({ context, openPanel }) => {
  const other = await context.newPage();
  await other.route("https://example.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Some other site</h1>" }),
  );
  await other.goto("https://example.com/");
  const panel = await openPanel(other);

  await expect(panel.locator("#notice-title")).toHaveText("Nothing to munch here");
  await expect(panel.getByRole("button", { name: "Open Wordshake Boggle" })).toBeVisible();
  await expect(panel.locator("#board-wrap")).toBeHidden();
  await expect(panel.locator("#controls")).toBeHidden();
  await expect(panel.locator("#found-section")).toBeHidden();
});

test("says so when Wordshake's board can't be read", async ({ context, openPanel }) => {
  const game = await context.newPage();
  await serveWordshake(game, wordshakePage(null));
  const panel = await openPanel(game);

  await expect(panel.locator("#notice-title")).toHaveText("This board tastes funny");
  await expect(panel.getByRole("button", { name: "Reload page" })).toBeVisible();
  await expect(panel.locator("#controls")).toBeHidden();
});

test("works on a daily puzzle page", async ({ context, openPanel }) => {
  const daily = savedBoards("wordshake_daily_boards.txt")[0]!;
  const game = await context.newPage();
  await serveWordshake(game, wordshakePage(daily), "https://wordshake.com/daily-wordshake/911");
  const panel = await openPanel(game);

  await expect(panel.locator("#progress")).toHaveText(`0 / ${daily.answers.length}`);
  expect(daily.answers).toContain(await hintedWord(panel));
});

test("the daily archive page has no board to hint on", async ({ context, openPanel }) => {
  const archive = await context.newPage();
  await serveWordshake(archive, "<h1>Daily Wordshakes</h1>", "https://wordshake.com/daily-wordshake");
  const panel = await openPanel(archive);

  await expect(panel.locator("#notice-title")).toHaveText("Nothing to munch here");
});

test("falls back to the dictionary when Wordshake has no answer list", async ({ context, openPanel }) => {
  const game = await context.newPage();
  await serveWordshake(game, wordshakePage(board, [], false));
  const panel = await openPanel(game);

  // Hints come from the ENABLE fallback instead, so there's a hint and a non-zero total.
  await hintedWord(panel);
  await expect(panel.locator("#progress")).toHaveText(/^0 \/ [1-9]\d*$/);
});

test("ignores Wordshake tabs in other windows", async ({ context, worker }) => {
  // Window 1: a Wordshake game.
  const game = await context.newPage();
  await serveWordshake(game, wordshakePage(board));

  // Window 2: the panel, opened like a real side panel (no ?tab hook), so it follows the
  // active tab of its own window, which has no game.
  const panelOpened = context.waitForEvent("page");
  await worker.evaluate(() => chrome.windows.create({ url: chrome.runtime.getURL("sidepanel.html") }));
  const panel = await panelOpened;
  await expect(panel.locator("#notice-title")).toHaveText("Nothing to munch here");

  // Window 1's game changes; its update must not take over window 2's panel.
  await game.evaluate(() => {
    document.querySelector(".word-columns")!.insertAdjacentHTML(
      "beforeend",
      '<div class="found-word"><span class="word-text">x</span></div>',
    );
  });
  await panel.waitForTimeout(1500);
  await expect(panel.locator("#notice")).toBeVisible();
  await expect(panel.locator("#notice-title")).toHaveText("Nothing to munch here");
  await expect(panel.locator("#board-wrap")).toBeHidden();
});
