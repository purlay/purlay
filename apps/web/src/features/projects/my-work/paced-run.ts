/**
 * My work's change of many rows, one request an item at the server's pace: ten at a time, a batch a second at most
 * (`WRITE_BUDGET`), with the run's progress said in a toast while it lasts and the page guarded against being left.
 */
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import { whileSending } from '../while-sending';

/** How many changes go at once, and how often a batch may start: the server's ten writes a second. */
const WRITES_PER_BATCH = 10;
const BATCH_EVERY_MS = 1_000;
/** How long the progress toast stays without news: each batch shows it again, the end takes its place. */
const PROGRESS_SHOWN_MS = 30_000;

/** Whether the server took an item's change; `stop` where it did not and the rest would fare no better: they are not sent. */
type SendEnd = boolean | 'stop';

/** A change refused because the session is over, or somebody else's by now: so is every one after it. */
export const sessionOver = (failure: unknown): boolean => codeOf(failure) === 'UNAUTHENTICATED';

/** Resolves with whether each was taken, one never sent not. `onBatch` hears how many are done after each batch but the last. */
const paced = async <T>(
  items: readonly T[],
  send: (item: T) => Promise<SendEnd>,
  onBatch: (done: number) => void,
): Promise<readonly boolean[]> => {
  const ends: SendEnd[] = [];
  for (let at = 0; at < items.length; at += WRITES_PER_BATCH) {
    const turn = new Promise<void>((resolve) => {
      window.setTimeout(resolve, BATCH_EVERY_MS);
    });
    ends.push(...(await Promise.all(items.slice(at, at + WRITES_PER_BATCH).map(send))));
    if (ends.includes('stop')) break;
    if (at + WRITES_PER_BATCH < items.length) {
      onBatch(ends.length);
      await turn;
    }
  }
  return items.map((_, at) => ends[at] === true);
};

/** Each run says its progress in one place. */
let runs = 0;

export const usePacedRun = (): (<T>(
  items: readonly T[],
  send: (item: T) => Promise<SendEnd>,
) => Promise<readonly boolean[]>) => {
  const { t } = useI18n();
  const { show, dismiss } = useWorkToast();
  return async (items, send) => {
    runs += 1;
    const tag = `mine-paced:${String(runs)}`;
    // The progress toast, once a batch has been said.
    const progress: number[] = [];
    const taken = await whileSending(() =>
      paced(items, send, (done) => {
        progress[0] = show({
          message: t('projects.bulk.progress', { done, total: items.length }),
          tag,
          durationMs: PROGRESS_SHOWN_MS,
        });
      }),
    );
    if (progress[0] !== undefined) dismiss(progress[0]);
    return taken;
  };
};
