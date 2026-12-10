/**
 * Previous / next answer (the chat:previousAnswer and chat:nextAnswer
 * shortcuts). The overlay is one scrolling chat, so a step is a jump between
 * answers in it. Pure; NativelyInterface applies the result to the DOM.
 */

/** Chat rows that hold an answer: not a hint, a lone notice or a plain failure. */
export function isAnswerRow(msg) {
  if (msg?.role !== 'system' || msg.hint || msg.note?.alone) return false;
  if (msg.failure && !msg.failure.partial) return false;
  return msg.isStreaming === true || (typeof msg.text === 'string' && msg.text.trim().length > 0);
}

/**
 * The answer being read when the user scrolled by hand: the first one that
 * reaches below the top edge.
 * @param {{ bottom: number }[]} rows in order, in the scroller's coordinates
 */
export function answerAtTop(rows, scrollTop) {
  const i = rows.findIndex((r) => r.bottom > scrollTop + 1);
  return i === -1 ? rows.length - 1 : i;
}

/**
 * Where a press goes from answer `current` of `total`: an index, or null when
 * there is nothing that way.
 */
export function stepAnswer({ total, current, direction }) {
  const to = current + direction;
  return to >= 0 && to < total ? to : null;
}

/**
 * What the indicator says, or null when there is nothing to say (the newest
 * answer is on screen and followed).
 * @param {{ ids: string[], view: { id: string, newestId: string } | null }} input
 *   `newestId` is the newest answer there was when the reader stepped back.
 */
export function answerPosition({ ids, view }) {
  if (!view) return null;
  const at = ids.indexOf(view.id);
  if (at === -1) return null;
  return { number: at + 1, total: ids.length, hasNew: ids[ids.length - 1] !== view.newestId };
}
