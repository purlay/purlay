/**
 * The image viewer comes with the deferred chunk (`image-viewer-door.tsx`), which the first test of a file to open it loads
 * from disk. `settle()` waits a few turns of the event loop and not for that: with several processes at once the viewer was
 * sometimes not there yet (#2636). This waits for the chunk itself, so it needs no time limit, and "no viewer opened" is
 * said of one that could have.
 */
import { act } from '@testing-library/react';
import { settle } from './channel-harness';

export const viewerSettled = async (): Promise<void> => {
  await act(async () => {
    await import('../app/deferred');
  });
  await settle();
};
