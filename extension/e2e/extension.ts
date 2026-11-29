import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, test as base, type BrowserContext, type Page, type Worker } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, "../dist");

export interface Board {
  tiles: string[];
  answers: string[];
}

// Real boards saved from Wordshake: tests/fixtures/wordshake_boards.txt (Boggle mode) or
// wordshake_daily_boards.txt (daily puzzles).
export function savedBoards(name = "wordshake_boards.txt"): Board[] {
  const file = path.resolve(here, "../../tests/fixtures", name);
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const [tiles, answers] = line.split("|");
      return { tiles: tiles!.split(","), answers: answers!.split(" ") };
    });
}

// Just enough of Wordshake's markup for the content script (selectors in ARCHITECTURE.md).
// withAnswers: false leaves out the hidden answer list, as if Wordshake dropped it.
export function wordshakePage(board: Board | null, found: string[] = [], withAnswers = true): string {
  const tiles = (board?.tiles ?? [])
    .map((t, i) => `<div class="letter in-play"><span data-square="${i}">${t}</span></div>`)
    .join("");
  const words = (list: string[], cls: string) =>
    list.map((w) => `<span class="${cls}"><span class="word-text">${w}</span></span>`).join("");
  const letterBoard = board ? `<div id="letter-board">${tiles}</div>` : "<p>No board here</p>";
  return `<!doctype html><html><body>
    <div id="game-wrap">
      ${letterBoard}
      <div class="word-columns">${words(found, "found-word")}</div>
      ${withAnswers ? `<div class="all-the-words" style="display:none">${words(board?.answers ?? [], "game-word")}</div>` : ""}
    </div></body></html>`;
}

type Fixtures = {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
  // Opens the side panel page in a tab, pointed at `target` (tests can't open the real panel).
  openPanel: (target: Page) => Promise<Page>;
};

export const test = base.extend<Fixtures>({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    });
    await use(context);
    await context.close();
  },
  worker: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    await use(worker);
  },
  extensionId: async ({ worker }, use) => {
    await use(new URL(worker.url()).host);
  },
  openPanel: async ({ context, worker, extensionId }, use) => {
    await use(async (target) => {
      await target.bringToFront();
      const tabId = await worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        return tab!.id!;
      });
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tab=${tabId}`);
      return panel;
    });
  },
});

export { expect } from "@playwright/test";
