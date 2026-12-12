/**
 * A message the server refused for the items it refers to (D-393, D-391): `400 VALIDATION_FAILED` on its words (an item the
 * author may no longer refer to, or too many) or `409 REFERENCED_ITEM_BUSY` (an item being changed at that moment). Its words
 * come back into the composer they were sent from, if that is still empty, and the composer says why under it: the keys that
 * can no longer be referred to, or, for a busy item, Send again. With other words written meanwhile, the failed message stays
 * in the feed with its own Retry, and nothing written is replaced.
 */
import { itemReferencesOf, parseMarkdown, plainItemReferences } from '@purlay/markdown';
import { ITEM_REFERENCES_PER_TEXT_MAX } from '@purlay/types';
import { useEffect, useRef } from 'react';
import { useApi } from '../../../data/api-provider';
import { useI18n } from '../../../i18n/i18n-provider';
import { useEngine, usePending } from '../../../realtime/realtime-provider';

/** What the composer says of a refused message, and whether it may be sent again as it is. */
export interface ReferenceRefusal {
  readonly message: string;
  readonly again: boolean;
}

const REFUSED_FOR_REFERENCES: ReadonlySet<string> = new Set([
  'VALIDATION_FAILED',
  'REFERENCED_ITEM_BUSY',
]);

export interface ReferenceRefusals {
  /** A message just sent with these words: watched until it is delivered or refused. */
  readonly watch: (id: string, content: string) => void;
}

export const useReferenceRefusals = ({
  workspaceId,
  isEmpty,
  restore,
  onRefused,
}: {
  readonly workspaceId: string;
  /** Whether nothing is written now: only then do the words come back. */
  readonly isEmpty: () => boolean;
  readonly restore: (content: string) => void;
  readonly onRefused: (refusal: ReferenceRefusal) => void;
}): ReferenceRefusals => {
  const { t } = useI18n();
  const api = useApi();
  const engine = useEngine();
  const pending = usePending();
  const watched = useRef(new Map<string, string>());
  const latest = useRef({ isEmpty, restore, onRefused });
  latest.current = { isEmpty, restore, onRefused };

  useEffect(() => {
    for (const [id, content] of watched.current) {
      const message = pending.find((each) => each.id === id);
      if (message === undefined) {
        // Delivered, or discarded by the person: nothing more to watch.
        watched.current.delete(id);
        continue;
      }
      if (message.delivery !== 'failed') continue;
      watched.current.delete(id);
      if (message.reason === null || !REFUSED_FOR_REFERENCES.has(message.reason)) continue;
      if (!latest.current.isEmpty()) continue;
      engine.discard(id);
      latest.current.restore(content);
      if (message.reason === 'REFERENCED_ITEM_BUSY') {
        latest.current.onRefused({ message: t('reference.send.busy'), again: true });
        continue;
      }
      const ids = itemReferencesOf(parseMarkdown(content));
      // The labels as written, where a label has no Markdown character escaped in it.
      const labels = new Map(plainItemReferences(content).map((each) => [each.id, each.label]));
      if (ids.length > ITEM_REFERENCES_PER_TEXT_MAX) {
        latest.current.onRefused({
          message: t('reference.send.tooMany', { max: ITEM_REFERENCES_PER_TEXT_MAX }),
          again: false,
        });
        continue;
      }
      // Which of them the author may no longer refer to: those the server leaves out of the resolve.
      void api.referencedItems(workspaceId, ids).then(
        (seen) => {
          const there = new Set(seen.map((item) => item.id));
          const missing = ids.filter((each) => !there.has(each));
          const gone = missing.flatMap((each) => {
            const label = labels.get(each);
            return label === undefined ? [] : [label];
          });
          latest.current.onRefused({
            message:
              gone.length === 0 || gone.length !== missing.length
                ? t('reference.send.refusedSome')
                : t('reference.send.refused', { keys: gone.join(', ') }),
            again: false,
          });
        },
        () => {
          latest.current.onRefused({ message: t('reference.send.refusedSome'), again: false });
        },
      );
    }
  }, [pending, engine, api, workspaceId, t]);

  return {
    watch: (id, content): void => {
      if (itemReferencesOf(parseMarkdown(content)).length > 0) watched.current.set(id, content);
    },
  };
};
