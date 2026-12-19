// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LAB_PAYLOAD_BYTES } from '../../shared/labPayload';
import { Lab } from './Lab';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FakeWindow = Window & { NDEFReader?: unknown };

/** Object.defineProperty, because a fake EventTarget is not assignable to typeof NDEFReader. */
function installFakeReader(): void {
  Object.defineProperty(window, 'NDEFReader', {
    configurable: true,
    writable: true,
    value: FakeReader,
  });
}

/** Stands in for a phone and a tag. Records what was written, and lets a test stall a write. */
class FakeReader extends EventTarget {
  static last: FakeReader | null = null;

  written: string[] = [];
  releaseWrite: (() => void) | null = null;

  constructor() {
    super();
    FakeReader.last = this;
  }

  async scan(): Promise<void> {}

  async write(message: NDEFMessageInit): Promise<void> {
    if (this.releaseWrite !== null) {
      await new Promise<void>((resolve) => {
        this.releaseWrite = resolve;
      });
    }
    const record = message.records[0];
    this.written.push(typeof record?.data === 'string' ? record.data : '');
  }
}

function readingEvent(serialNumber: string, text: string | null): Event {
  const event = new Event('reading');
  const records =
    text === null
      ? []
      : [
          {
            recordType: 'text',
            encoding: 'utf-8',
            data: new DataView(new TextEncoder().encode(text).buffer),
          },
        ];
  Object.assign(event, { serialNumber, message: { records } });
  return event;
}

let host: HTMLDivElement;
let root: Root;

function rowsText(): string {
  return host.textContent ?? '';
}

async function render(): Promise<void> {
  await act(async () => {
    root.render(<Lab />);
  });
}

async function clickStart(): Promise<void> {
  const start = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Start');
  if (!start) throw new Error('Start button not rendered');
  await act(async () => {
    start.click();
  });
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  FakeReader.last = null;
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  delete (window as FakeWindow).NDEFReader;
});

describe('Lab without Web NFC', () => {
  it('explains that Web NFC is missing instead of showing controls', async () => {
    await render();
    expect(rowsText()).toContain('Web NFC is not available');
    expect(host.querySelector('button')).toBeNull();
  });
});

describe('Lab with Web NFC', () => {
  beforeEach(() => {
    installFakeReader();
  });

  it('writes the payload after a read and counts a matching read-back as a pass', async () => {
    await render();
    await clickStart();

    await act(async () => {
      FakeReader.last?.dispatchEvent(readingEvent('04:a2:b3', 'old content'));
    });

    const reader = FakeReader.last;
    expect(reader?.written).toHaveLength(1);
    const payload = reader?.written[0] ?? '';
    expect(new TextEncoder().encode(payload).byteLength).toBe(LAB_PAYLOAD_BYTES);
    expect(rowsText()).toContain('04:a2:b3');

    await act(async () => {
      reader?.dispatchEvent(readingEvent('04:a2:b3', payload));
    });

    expect(rowsText()).toContain('Verify read: match');
    expect(rowsText()).toContain('Passed: 1');
    expect(rowsText()).toContain('Failed: 0');
  });

  it('counts a changed read-back as a failure', async () => {
    await render();
    await clickStart();

    await act(async () => {
      FakeReader.last?.dispatchEvent(readingEvent('04:a2:b3', 'old content'));
    });
    await act(async () => {
      FakeReader.last?.dispatchEvent(readingEvent('04:a2:b3', 'something else'));
    });

    expect(rowsText()).toContain('Verify read: mismatch');
    expect(rowsText()).toContain('Passed: 0');
    expect(rowsText()).toContain('Failed: 1');
  });

  it('ignores read events that arrive while a write is running', async () => {
    await render();
    await clickStart();

    // Any truthy value makes the next write stall until the test releases it.
    const reader = FakeReader.last;
    if (reader) reader.releaseWrite = () => {};

    await act(async () => {
      reader?.dispatchEvent(readingEvent('04:a2:b3', 'old content'));
    });
    expect(reader?.written).toHaveLength(0);

    await act(async () => {
      reader?.dispatchEvent(readingEvent('04:a2:b3', 'repeat tap'));
      reader?.dispatchEvent(readingEvent('04:a2:b3', 'repeat tap'));
    });

    expect(rowsText()).toContain('A write is still running.');
    expect(reader?.written).toHaveLength(0);

    await act(async () => {
      reader?.releaseWrite?.();
    });

    expect(reader?.written).toHaveLength(1);
    expect(rowsText()).toContain(`${LAB_PAYLOAD_BYTES}-byte JSON text record written`);
  });
});
