/**
 * Settings › Overlay › Text size: how large the overlay's chat is drawn.
 *
 * Kept in localStorage like the overlay's opacity, which every window shares,
 * so a change in Settings reaches a running meeting through the `storage`
 * event. The overlay puts it on its root as a CSS variable and the chat rows
 * zoom by it (index.css), so text, code and spacing keep their proportions.
 */
export const OVERLAY_TEXT_SIZE_KEY = 'natively_overlay_text_size';
export const DEFAULT_OVERLAY_TEXT_SIZE = 1;

export const OVERLAY_TEXT_SIZES = [
  { value: 0.87, label: 'Small' },
  { value: 1, label: 'Default' },
  { value: 1.2, label: 'Large' },
  { value: 1.4, label: 'Largest' },
];

/** The stored value as one of the sizes above; anything else is the default. */
export function parseOverlayTextSize(stored) {
  const value = Number(stored);
  return OVERLAY_TEXT_SIZES.some((s) => s.value === value) ? value : DEFAULT_OVERLAY_TEXT_SIZE;
}

/** @param {{ getItem(key: string): string | null }} [storage] */
export function readOverlayTextSize(storage = globalThis.localStorage) {
  try {
    return parseOverlayTextSize(storage.getItem(OVERLAY_TEXT_SIZE_KEY));
  } catch {
    return DEFAULT_OVERLAY_TEXT_SIZE;
  }
}
