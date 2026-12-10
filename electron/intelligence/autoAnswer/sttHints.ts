/**
 * Speech recognisers that send words while the person is still talking, so a
 * local "they stopped" signal arrives with the words already here.
 *
 * The others (Groq, OpenAI, Azure, IBM Watson and the on-device models) are
 * given a finished recording when the speech ends and send their text after
 * it. For those the stop is a hint about the text that FOLLOWS.
 */
const STREAMING_STT = new Set(['natively', 'deepgram', 'soniox', 'qwen', 'elevenlabs', 'nvidia_nim', 'google']);

export function acceptsLocalSpeechEndHint(sttProvider: string): boolean {
    return STREAMING_STT.has(String(sttProvider ?? '').toLowerCase());
}
