export type RowPointerState = {
  x: number;
  y: number;
};

const DRAG_THRESHOLD_PX = 4;

/** Overlays portaled from inside a row still bubble through the React tree to that row. */
const OVERLAY_ROW_CLICK_SELECTOR = [
  "[data-stop-row-click]",
  '[role="dialog"]',
  '[role="alertdialog"]',
  "[data-radix-dialog-overlay]",
  "[data-radix-popper-content-wrapper]",
  "[data-radix-menu-content]",
  "[data-radix-select-content]",
  "[data-radix-popover-content]",
].join(",");

export function createRowPointerState(clientX: number, clientY: number): RowPointerState {
  return { x: clientX, y: clientY };
}

export function didPointerMove(
  state: RowPointerState | null,
  clientX: number,
  clientY: number,
): boolean {
  if (!state) return false;
  return (
    Math.abs(clientX - state.x) > DRAG_THRESHOLD_PX ||
    Math.abs(clientY - state.y) > DRAG_THRESHOLD_PX
  );
}

export function hasTextSelection(): boolean {
  const selection = typeof window !== "undefined" ? window.getSelection() : null;
  return Boolean(selection && selection.type === "Range" && selection.toString().length > 0);
}

/** True when the event target lives in a dialog/menu/popover (including React portals). */
export function isOverlayRowClickTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false;
  return Boolean((target as Element).closest(OVERLAY_ROW_CLICK_SELECTOR));
}

export function shouldIgnoreRowClick(
  pointerState: RowPointerState | null,
  clientX: number,
  clientY: number,
  target: EventTarget | null,
): boolean {
  if (isOverlayRowClickTarget(target)) return true;
  if (hasTextSelection()) return true;
  if (didPointerMove(pointerState, clientX, clientY)) return true;
  return false;
}
