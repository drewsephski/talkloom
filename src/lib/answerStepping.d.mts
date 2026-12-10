export interface AnswerView { id: string; newestId: string }
export function isAnswerRow(msg: {
  role: string; text?: string; isStreaming?: boolean; hint?: unknown;
  note?: { alone?: boolean }; failure?: { partial?: boolean };
}): boolean;
export function answerAtTop(rows: { bottom: number }[], scrollTop: number): number;
export function stepAnswer(input: { total: number; current: number; direction: -1 | 1 }): number | null;
export function answerPosition(input: { ids: string[]; view: AnswerView | null }):
  { number: number; total: number; hasNew: boolean } | null;
