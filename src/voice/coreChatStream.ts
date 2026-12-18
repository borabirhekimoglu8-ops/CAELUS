/**
 * Reads a CAELUS Core chat reply (Prompt 19, task 3). The server answers `{ stream: true }`
 * with Server-Sent Events (`status`, `token`, `done`); older deployments and error paths
 * answer plain JSON. Either way the caller gets the HTTP status and the JSON payload, and
 * `handlers` see the tool status lines and the answer text as it is written.
 */
export interface CoreChatStreamHandlers {
  /** A short line such as "Liman aranıyor…" while a tool runs. */
  onStatus?: (text: string, tool: string) => void;
  /** The answer text so far, growing word by word. */
  onText?: (textSoFar: string) => void;
}

export interface CoreChatReply {
  status: number;
  data: Record<string, unknown> | null;
}

function parseBlock(block: string): { event: string; data: Record<string, unknown> | null } {
  let event = 'message';
  const dataLines: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
  }
  if (dataLines.length === 0) return { event, data: null };
  try {
    return { event, data: JSON.parse(dataLines.join('\n')) as Record<string, unknown> };
  } catch {
    return { event, data: null };
  }
}

export async function readCoreChatReply(resp: Response, handlers?: CoreChatStreamHandlers): Promise<CoreChatReply> {
  const type = resp.headers.get('content-type') ?? '';
  if (!type.includes('text/event-stream') || !resp.body) {
    const data = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    return { status: resp.status, data };
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let done: CoreChatReply | null = null;

  const handle = (block: string) => {
    const { event, data } = parseBlock(block);
    if (!data) return;
    if (event === 'status' && typeof data.text === 'string') {
      handlers?.onStatus?.(data.text, String(data.tool ?? ''));
    } else if (event === 'token' && typeof data.text === 'string') {
      text += data.text;
      handlers?.onText?.(text);
    } else if (event === 'done') {
      const { status, ...payload } = data;
      done = { status: typeof status === 'number' ? status : 200, data: payload };
    }
  };

  for (;;) {
    const { value, done: finished } = await reader.read();
    if (finished) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';
    blocks.forEach(handle);
  }
  if (buffer.trim()) handle(buffer);

  // A stream cut before `done` keeps whatever text arrived, marked as an incomplete reply.
  return done ?? { status: 502, data: { ok: false, error: 'CORE_STREAM_INCOMPLETE', partialText: text } };
}
