/**
 * Shared "which deck rows are currently in the viewport?" state.
 *
 * Maintained by `GamePanel`'s IntersectionObserver (which is the only
 * thing that knows when a line scrolls in or out of view), and read by
 * any animation system that does per-shuffle DOM work:
 *
 *   • GamePanel's `is-bumped` score-flash → skip off-screen rows so
 *     we don't force a layout flush every time auto-shuffle ticks.
 *   • CashFly's cash pops → skip off-screen rows without paying
 *     for a `querySelector` + `getBoundingClientRect` per line per
 *     shuffle (which was the actual hot spot at 30+ lines).
 *
 * Module-level mutable Set is the simplest mechanism — only ONE
 * GamePanel instance ever exists (the panel mounts/unmounts based on
 * the active tab), so contention isn't a concern.
 */

const visibleIds = new Set<number>();

/** GamePanel calls this when a line scrolls into the viewport. */
export function markLineVisible(lineId: number): void {
  visibleIds.add(lineId);
}

/** GamePanel calls this when a line scrolls out of the viewport. */
export function markLineHidden(lineId: number): void {
  visibleIds.delete(lineId);
}

/** Read-only check — `true` if the row is currently in the viewport
 *  (or within the overscan margin GamePanel configured on its
 *  IntersectionObserver). Returns `false` for hidden lines. */
export function isLineVisible(lineId: number): boolean {
  return visibleIds.has(lineId);
}

/** Reset — used when the panel unmounts so a stale Set doesn't
 *  outlive a tab switch. */
export function clearLineVisibility(): void {
  visibleIds.clear();
}
