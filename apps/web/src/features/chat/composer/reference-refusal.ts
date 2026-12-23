/**
 * A message the server refused for the items it refers to (D-393, D-391): `400 VALIDATION_FAILED` on its words that names an item the
 * author may no longer refer to (too many is refused before sending; any other refusal of the words is the feed's) or `409 REFERENCED_ITEM_BUSY` (an item being changed at that moment). Its words
 * come back into the composer they were sent from, if that is still empty, and the composer says why under it: the keys that
 * can no longer be referred to, or, for a busy item, Send again. With other words written meanwhile, the failed message stays
 * in the feed with its own Retry, and nothing written is replaced.
 *
 * A message with a word the workspace does not allow (`400 FORBIDDEN_WORD`, D-480) comes back the same way, the word named.
 */
import { itemReferencesOf, parseMarkdown, plainItemReferences } from '@purlay/markdown';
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
      if (message === undefined || message.delivery === 'sent') {
        // Delivered, or discarded by the person: nothing more to watch.
        watched.current.delete(id);
        continue;
      }
      if (message.delivery !== 'failed') continue;
      watched.current.delete(id);
      if (message.reason === 'FORBIDDEN_WORD') {
        // With files it stays the feed's: the words alone would come back, and the files go with the discarded message.
        if (!latest.current.isEmpty() || message.attachments.length > 0) continue;
        engine.discard(id);
        latest.current.restore(content);
        latest.current.onRefused({
          message:
            message.forbiddenWord === undefined
              ? t('failure.forbiddenWord')
              : t('failure.forbiddenWordNamed', { word: message.forbiddenWord }),
          again: false,
        });
        continue;
      }
      if (message.reason === null || !REFUSED_FOR_REFERENCES.has(message.reason)) continue;
      if (!latest.current.isEmpty()) continue;
      if (message.reason === 'REFERENCED_ITEM_BUSY') {
        engine.discard(id);
        latest.current.restore(content);
        latest.current.onRefused({ message: t('reference.send.busy'), again: true });
        continue;
      }
      const ids = itemReferencesOf(parseMarkdown(content));
      if (ids.length === 0) continue;
      // The labels as written, where a label has no Markdown character escaped in it.
      const labels = new Map(plainItemReferences(content).map((each) => [each.id, each.label]));
      // The refusal carries no more than the field it names (`content`), which other rules of the words share: it is the
      // references' only if an item is left out of the resolve, those the author may no longer refer to. Otherwise
      // the message stays failed in the feed with its own Retry.
      const refuse = (text: string): void => {
        if (!latest.current.isEmpty()) return;
        engine.discard(id);
        latest.current.restore(content);
        latest.current.onRefused({ message: text, again: false });
      };
      void api.referencedItems(workspaceId, ids).then(
        (seen) => {
          const there = new Set(seen.map((item) => item.id));
          const missing = ids.filter((each) => !there.has(each));
          if (missing.length === 0) return;
          const gone = missing.flatMap((each) => {
            const label = labels.get(each);
            return label === undefined ? [] : [label];
          });
          refuse(
            gone.length !== missing.length
              ? t('reference.send.refusedSome')
              : t('reference.send.refused', { keys: gone.join(', ') }),
          );
        },
        () => {
          // Not known which rule refused the words: nothing is claimed of the items, the message stays the feed's.
        },
      );
    }
  }, [pending, engine, api, workspaceId, t]);

  return {
    watch: (id, content): void => {
      watched.current.set(id, content);
    },
  };
};
