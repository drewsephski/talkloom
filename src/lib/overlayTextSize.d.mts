export const OVERLAY_TEXT_SIZE_KEY: string;
export const DEFAULT_OVERLAY_TEXT_SIZE: number;
export const OVERLAY_TEXT_SIZES: { value: number; label: string }[];
export function parseOverlayTextSize(stored: unknown): number;
export function readOverlayTextSize(storage?: { getItem(key: string): string | null }): number;
