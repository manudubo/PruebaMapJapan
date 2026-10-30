/**
 * A small Server-Sent Events parser (WHATWG "event stream" format), written for the provider streams
 * of the AI planner. It is incremental: feed it decoded text as it arrives, cut anywhere (inside a
 * line, between "\r" and "\n"; splitting inside a UTF-8 character is the caller's job, via
 * TextDecoder with `stream: true`).
 *
 *  - lines end with \n, \r or \r\n; a blank line ends an event;
 *  - lines starting with ":" are comments (keep-alives such as OpenRouter's ": OPENROUTER PROCESSING");
 *  - several `data:` lines of one event are joined with "\n";
 *  - one leading space after the colon is dropped; unknown fields (id, retry) are ignored;
 *  - the pending, not yet terminated, text is bounded so a stream with no newline cannot grow forever.
 *
 * No DOM, no network: text in, events out.
 */

export interface SseEvent {
  /** The `event:` name, '' when the stream gave none. */
  event: string;
  /** The joined `data:` lines. */
  data: string;
}

export class SseOverflowError extends Error {
  constructor() {
    super('sse_overflow');
    this.name = 'SseOverflowError';
    Object.setPrototypeOf(this, SseOverflowError.prototype);
  }
}

export class SseParser {
  private buf = '';
  private data: string[] = [];
  private event = '';
  private first = true;

  /** @param maxPending most characters kept while waiting for a line to end. */
  constructor(private readonly maxPending: number = 1_000_000) {}

  /** Feed a decoded chunk; returns the events it completed. */
  push(chunk: string): SseEvent[] {
    this.buf += chunk;
    if (this.first && this.buf.length > 0) {
      if (this.buf.charCodeAt(0) === 0xfeff) this.buf = this.buf.slice(1);
      this.first = false;
    }
    const out: SseEvent[] = [];
    let i = 0;
    for (;;) {
      let j = i;
      while (j < this.buf.length && this.buf[j] !== '\n' && this.buf[j] !== '\r') j++;
      if (j >= this.buf.length) break; // no line end yet
      if (this.buf[j] === '\r' && j === this.buf.length - 1) break; // maybe "\r\n" split across chunks
      const line = this.buf.slice(i, j);
      i = j + (this.buf[j] === '\r' && this.buf[j + 1] === '\n' ? 2 : 1);
      this.line(line, out);
    }
    this.buf = this.buf.slice(i);
    if (this.buf.length > this.maxPending) throw new SseOverflowError();
    return out;
  }

  /** End of stream: an unterminated last event is delivered (providers sometimes omit the final blank line). */
  finish(): SseEvent[] {
    const out: SseEvent[] = [];
    if (this.buf !== '') {
      const rest = this.buf.endsWith('\r') ? this.buf.slice(0, -1) : this.buf;
      this.buf = '';
      this.line(rest, out);
    }
    this.dispatch(out);
    return out;
  }

  private line(line: string, out: SseEvent[]): void {
    if (line === '') {
      this.dispatch(out);
      return;
    }
    if (line.startsWith(':')) return; // comment / keep-alive
    const c = line.indexOf(':');
    const field = c === -1 ? line : line.slice(0, c);
    let value = c === -1 ? '' : line.slice(c + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') this.data.push(value);
    else if (field === 'event') this.event = value;
  }

  private dispatch(out: SseEvent[]): void {
    if (this.data.length > 0) out.push({ event: this.event, data: this.data.join('\n') });
    this.data = [];
    this.event = '';
  }
}
