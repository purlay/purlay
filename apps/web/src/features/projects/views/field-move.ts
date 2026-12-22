/**
 * A card carried to another option's column on a Board grouped by a single-select field (D-457, F7): its value set to that option
 * (Empty's clears it), shown at once, sent through the screen's one change, as a List cell's value is (`valueSave`), and said
 * with Undo once the server takes it, as a move of status or assignee is. A refusal, and a conflict with someone's change since,
 * are the screen's to say, as for those.
 */
import { useRef } from 'react';
import { itemKeyOf, type ProjectField, type SnapshotItem, type User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import { fieldColumnOf } from '../fields/field-text';
import { placeKey } from '../fields/field-values';
import { useWorkToast } from '../parts/work-toast';
import type { BoardLane } from './board-lanes';
import type { BulkStep } from './bulk-changes';
import { valueSave } from './cell-saves';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';

/**
 * Each of many cards carried together to an option's column (`useCarryMany`): its value set as one card's is, one already there
 * (or whose field or option is gone since) skipped, and back to the value it held.
 */
export const fieldStep =
  (
    t: Translate,
    locale: Locale,
    to: Extract<BoardLane, { readonly kind: 'option' }>,
    fields: readonly ProjectField[],
    people: readonly User[],
  ) =>
  (item: SnapshotItem): BulkStep => {
    const save = valueSave(
      t,
      locale,
      item,
      { column: fieldColumnOf(to.field), value: to.option?.id ?? null },
      fields,
      people,
    );
    return save === null
      ? { kind: 'skip' }
      : {
          kind: 'change',
          shown: save.shown,
          request: save.sent,
          back: { shown: save.back, request: save.sentBack },
        };
  };

export type FieldMove = (
  item: SnapshotItem,
  to: Extract<BoardLane, { readonly kind: 'option' }>,
  then?: (end: ChangeEnd) => void,
) => void;

export const useFieldMove = (
  work: ProjectWork,
  actions: WorkActions,
  people: readonly User[],
): FieldMove => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  // The items as they are now, for an Undo pressed after later changes.
  const latest = useRef(work);
  latest.current = work;
  return (item, to, then) => {
    const { fields } = latest.current;
    const save = valueSave(
      t,
      locale,
      item,
      { column: fieldColumnOf(to.field), value: to.option?.id ?? null },
      fields,
      people,
    );
    // The value it holds already, or a field or option gone since: nothing to send, the card settles back.
    if (save === null) {
      then?.('refused');
      return;
    }
    const key = itemKeyOf(latest.current.project.key, item.number);
    const place = placeKey(fields.findIndex((field) => field.id === to.field.id));
    const moved = save.shown.values?.[place] ?? null;
    actions.change(item, save.shown, save.sent, (end) => {
      then?.(end);
      if (end !== 'accepted') return;
      show({
        glyph: 'check',
        message: save.said(key),
        tag: `field:${item.id}`,
        actionLabel: t('projects.board.undo'),
        onAction: (): void => {
          const items = latest.current.allItems ?? latest.current.items;
          const now = items.find((each) => each.id === item.id);
          // Moved on since: this Undo no longer says where it stands, so it takes nothing back.
          if (now === undefined || (now.values?.[place] ?? null) !== moved) return;
          actions.change(now, save.back, save.sentBack);
        },
      });
    });
  };
};
