/**
 * A change of many items at once, from the List's bar (design §6.34, G1.8): one change per item through the screen's optimistic
 * helper, sent ten at a time and a batch a second at most (the server's ten writes a second, `WRITE_BUDGET`), so twelve items are
 * twelve requests and never one refused for the pace. What the server or the rules refuse is listed with its reason where it is
 * known; the rest are kept. One toast says what was done, with one Undo, which puts back what each kept item had before.
 *
 * No endpoint changes many items: each is its own `PATCH`, and so its own lock path (workspace → project → items).
 */
import { useRef } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import type { ItemChange, ProjectWork, WorkActions } from './project-views';

/** How many changes go at once, and how often a batch may start: the server's ten writes a second. */
export const WRITES_PER_BATCH = 10;
const BATCH_EVERY_MS = 1_000;
/** How many refused items the toast names before it counts the rest. */
const NAMED_MAX = 3;

type Shown = Parameters<ItemChange>[1];
type Request = Parameters<ItemChange>[2];

/** What one item is to become, and what puts it back; or why it is not changed at all. */
export type BulkStep =
  | {
      readonly kind: 'change';
      readonly shown: Shown;
      readonly request: Request;
      readonly back: { readonly shown: Shown; readonly request: Request };
    }
  | { readonly kind: 'skip' }
  | { readonly kind: 'refuse'; readonly reason: string };

/** Sends `send` for each item, ten at a time, a batch a second at most; resolves with whether each was taken. */
export const paced = async <T>(
  items: readonly T[],
  send: (item: T) => Promise<boolean>,
  wait: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => {
      window.setTimeout(resolve, ms);
    }),
): Promise<readonly boolean[]> => {
  const taken: boolean[] = [];
  for (let at = 0; at < items.length; at += WRITES_PER_BATCH) {
    const turn = wait(BATCH_EVERY_MS);
    taken.push(...(await Promise.all(items.slice(at, at + WRITES_PER_BATCH).map(send))));
    if (at + WRITES_PER_BATCH < items.length) await turn;
  }
  return taken;
};

/** The bar's way of changing the chosen items, said once with one Undo. */
export const useBulkChange = (
  work: ProjectWork,
  actions: WorkActions,
): ((
  items: readonly SnapshotItem[],
  step: (item: SnapshotItem) => BulkStep,
  said: (count: number) => string,
) => Promise<void>) => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  // The project as it is when Undo is pressed, which may be long after the change.
  const latest = useRef(work);
  latest.current = work;
  const changed = (item: SnapshotItem, shown: Shown, request: Request): Promise<boolean> =>
    new Promise((resolve) => {
      actions.change(item, shown, request, (end) => {
        resolve(end === 'accepted');
      });
    });
  const keyOf = (item: SnapshotItem): string => itemKeyOf(work.project.key, item.number);
  return async (items, step, said) => {
    const planned = items.map((item) => ({ item, step: step(item) }));
    const sent = planned.flatMap((each) =>
      each.step.kind === 'change' ? [{ item: each.item, step: each.step }] : [],
    );
    const taken = await paced(sent, (each) =>
      changed(each.item, each.step.shown, each.step.request),
    );
    const kept = sent.filter((_, at) => taken[at] === true);
    const refused = [
      ...planned.flatMap((each) =>
        each.step.kind === 'refuse'
          ? [t('projects.bulk.refusedOne', { key: keyOf(each.item), reason: each.step.reason })]
          : [],
      ),
      ...sent.filter((_, at) => taken[at] !== true).map((each) => keyOf(each.item)),
    ];
    if (kept.length === 0 && refused.length === 0) return;
    const named = new Intl.ListFormat(locale, { type: 'conjunction' }).format(
      refused.length > NAMED_MAX
        ? [
            ...refused.slice(0, NAMED_MAX),
            t('projects.bulk.more', { count: refused.length - NAMED_MAX }),
          ]
        : refused,
    );
    show({
      ...(kept.length === 0 ? { tone: 'error' as const } : { glyph: 'check' as const }),
      message: kept.length === 0 ? t('projects.bulk.noneChanged') : said(kept.length),
      ...(refused.length === 0 ? {} : { detail: t('projects.bulk.refused', { items: named }) }),
      ...(kept.length === 0
        ? {}
        : {
            actionLabel: t('projects.board.undo'),
            onAction: (): void => {
              const now = latest.current;
              const all = new Map((now.allItems ?? now.items).map((each) => [each.id, each]));
              void paced(kept, (each) =>
                changed(
                  // As the item is now, its change shown: what Undo takes back is the change, not a later one's base.
                  { ...(all.get(each.item.id) ?? each.item), ...each.step.shown },
                  each.step.back.shown,
                  each.step.back.request,
                ),
              );
            },
          }),
    });
  };
};
