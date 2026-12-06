import { act } from '@testing-library/react';
import { ACTION_TIMING } from '../parts/action-cycle';

/** Waits out the hold an action button gives "Created" before the dialog it sits in closes (real timers). */
export const settleHold = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ACTION_TIMING.closeHoldMs + 50));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};
