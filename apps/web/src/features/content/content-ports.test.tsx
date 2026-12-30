/**
 * The browser's copy port. Outside a secure context `navigator.clipboard` is absent, so the call
 * would throw before it could reject; the callers read a refusal from the promise, so that is what
 * the port gives them.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { renderHook } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { ContentPortsContext, useContentPorts } from './content-ports';

installDom();

const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
afterEach(() => {
  if (clipboard === undefined) Reflect.deleteProperty(navigator, 'clipboard');
  else Object.defineProperty(navigator, 'clipboard', clipboard);
});

describe('copying to the browser’s clipboard', () => {
  test('hands the text over', async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string): Promise<void> => {
          written.push(text);
          return Promise.resolve();
        },
      },
    });
    const { result } = renderHook(() => useContentPorts());
    await result.current.copy('hello');
    expect(written).toEqual(['hello']);
  });

  test('a text still being read is handed over at once, as a promise, where the browser takes one', async () => {
    const written: ClipboardItem[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: ([item]: ClipboardItem[]): Promise<void> => {
          if (item !== undefined) written.push(item);
          return Promise.resolve();
        },
      },
    });
    const items = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem');
    class Held {
      private readonly parts: Record<string, Promise<Blob>>;
      constructor(parts: Record<string, Promise<Blob>>) {
        this.parts = parts;
      }
      async getType(type: string): Promise<Blob> {
        const part = this.parts[type];
        if (part === undefined) throw new Error(`no ${type}`);
        return await part;
      }
    }
    Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: Held });
    const { result } = renderHook(() => useContentPorts());
    const reading = Promise.withResolvers<string>();
    const copying = result.current.copyWhenRead(reading.promise);
    // Within the press: the words are not there yet.
    expect(written).toHaveLength(1);
    reading.resolve('read');
    await copying;
    expect(await (await written[0]?.getType('text/plain'))?.text()).toBe('read');
    if (items === undefined) Reflect.deleteProperty(globalThis, 'ClipboardItem');
    else Object.defineProperty(globalThis, 'ClipboardItem', items);
  });

  test('a text still being read is written once it is there, where the browser takes no promise or a page brings its own clipboard', async () => {
    const written: string[] = [];
    const writeText = (text: string): Promise<void> => {
      written.push(text);
      return Promise.resolve();
    };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { result } = renderHook(() => useContentPorts());
    await result.current.copyWhenRead(Promise.resolve('browser'));
    const own = renderHook(() => useContentPorts(), {
      wrapper: ({ children }: { readonly children: React.ReactNode }) => (
        <ContentPortsContext value={{ highlight: () => Promise.resolve(null), copy: writeText }}>
          {children}
        </ContentPortsContext>
      ),
    });
    await own.result.current.copyWhenRead(Promise.resolve('own'));
    expect(written).toEqual(['browser', 'own']);
  });

  test('a browser with no clipboard refuses by rejecting, not by throwing', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    const { result } = renderHook(() => useContentPorts());
    let returned: Promise<void> | undefined;
    expect(() => {
      returned = result.current.copy('hello');
    }).not.toThrow();
    expect(returned).toBeDefined();
    let refused = false;
    await returned?.catch(() => {
      refused = true;
    });
    expect(refused).toBe(true);
  });
});
