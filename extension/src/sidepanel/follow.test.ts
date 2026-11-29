import { describe, expect, it } from "vitest";
import { follows } from "./follow";

describe("follows", () => {
  it("follows the active tab of its own window", () => {
    expect(follows({ id: 1, active: true, windowId: 10 }, null, 10)).toBe(true);
  });

  it("ignores the active tab of another window", () => {
    expect(follows({ id: 2, active: true, windowId: 20 }, null, 10)).toBe(false);
  });

  it("ignores inactive tabs in its own window", () => {
    expect(follows({ id: 3, active: false, windowId: 10 }, null, 10)).toBe(false);
  });

  it("ignores everything until it knows its own window", () => {
    expect(follows({ id: 1, active: true, windowId: 10 }, null, null)).toBe(false);
  });

  it("follows only the pinned tab when pinned, in any window", () => {
    expect(follows({ id: 5, active: false, windowId: 20 }, 5, 10)).toBe(true);
    expect(follows({ id: 1, active: true, windowId: 10 }, 5, 10)).toBe(false);
  });

  it("ignores messages that didn't come from a tab", () => {
    expect(follows(undefined, null, 10)).toBe(false);
  });
});
