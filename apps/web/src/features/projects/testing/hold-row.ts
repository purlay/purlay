/** A finger held on a row for `ms`, lifted, and the click the browser sends after it (D-415). */
import { jest } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { settle } from './project-world';

export const holdRow = async (row: HTMLElement, ms: number): Promise<void> => {
  jest.useFakeTimers();
  fireEvent.pointerDown(row, { button: 0, pointerType: 'touch', clientX: 20, clientY: 20 });
  act(() => {
    jest.advanceTimersByTime(ms);
  });
  fireEvent.pointerUp(row, { pointerType: 'touch' });
  fireEvent.click(row);
  // The task a moved focus asks for runs on the page's clock: left waiting, it stops the real clock's next timer.
  act(() => {
    jest.advanceTimersByTime(1);
  });
  jest.useRealTimers();
  await settle();
};
