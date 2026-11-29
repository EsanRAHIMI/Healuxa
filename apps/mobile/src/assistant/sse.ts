/**
 * Server-Sent Events for the assistant (ai.openapi.yaml postAiMessage, `Accept: text/event-stream`):
 * `turn`, any number of `status` ({tool}) and `delta` ({text}), at most one `replace` ({text}), then
 * exactly one terminal `done` ({turn}) or `error` ({code}). Same parser as the web chat.
 */
export interface SseEvent {
  event: string;
  data: Record<string, unknown>;
}

export function parseSseChunk(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (!data.length) continue;
    try {
      events.push({ event, data: JSON.parse(data.join('\n')) as Record<string, unknown> });
    } catch {
      // A malformed event is skipped rather than ending the conversation.
    }
  }
  return { events, rest };
}

export interface StreamHandlers {
  /** a tool is running (e.g. `search_services`) */
  onStatus?(tool: string): void;
  /** the full text streamed so far (deltas appended; a guardrail `replace` resets it) */
  onText?(text: string): void;
}
