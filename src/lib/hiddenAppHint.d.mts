export const HIDDEN_APP_HINT_KEY: string;
export function hiddenAppHint(input: { isMac: boolean; shortcut: string[] }): string;
export function hiddenAppHintClosed(storage: Pick<Storage, 'getItem'> | undefined): boolean;
