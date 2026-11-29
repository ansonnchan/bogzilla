export interface TabInfo {
  id?: number;
  active?: boolean;
  windowId?: number;
}

// Whether the side panel should take updates from `tab`. Chrome gives each window its own side
// panel, so a panel follows the active tab of its own window only; otherwise a Wordshake game in
// another window would overwrite it. The ?tab= test hook pins it to one tab instead.
export function follows(
  tab: TabInfo | undefined,
  pinnedTab: number | null,
  ownWindow: number | null,
): boolean {
  if (!tab) return false;
  if (pinnedTab !== null) return tab.id === pinnedTab;
  return tab.active === true && ownWindow !== null && tab.windowId === ownWindow;
}
