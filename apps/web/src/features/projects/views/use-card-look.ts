/** What a Board's card says beyond its own fields, and how it looks: its facts, its name, its project fields, its edge's colour. */
import { useCallback, useMemo } from 'react';
import { itemKeyOf, type SnapshotItem, type User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { fieldColumnOf } from '../fields/field-text';
import { placeKey } from '../fields/field-values';
import type { CardFacts } from '../parts/board-card';
import { dueState, useDueWords } from '../parts/card-due';
import { accentHue, shownAccent, type CardAccent } from '../parts/card-options';
import type { Hue } from '../parts/pill';
import { DEFAULT_HIDDEN_SET } from '../parts/view-fields';
import { isContainer } from '../project-work';
import { columnsSayOf, type BoardGrouping } from './board-lanes';
import { cardFieldWords, cardValuesOf, type CardField } from './card-values';
import type { ProjectWork, WorkView } from './project-views';
import { lookOf } from './row-parts';

const NO_CARD_FIELDS: readonly CardField[] = [];

export interface CardLook {
  /** Its key, what it is in, its sub-items, its assignee. */
  readonly factsOf: (card: SnapshotItem) => CardFacts;
  /** Its name: its key and title, its status, who has it and when it is due, as the card shows them (D-394). */
  readonly nameOf: (card: SnapshotItem, facts: CardFacts, chosen: boolean) => string;
  /** What it leaves out (the view's Fields) and its edge's colour (the person's card options). */
  readonly edgeOf: (card: SnapshotItem) => {
    readonly hiddenFields: ReadonlySet<string>;
    readonly accent: Hue | null;
  };
  /** Its line of the project's fields (F7), and whether it draws one. */
  readonly valuesOf: (card: SnapshotItem, fixed: boolean) => React.JSX.Element | null;
  readonly holdsValues: (card: SnapshotItem) => boolean;
}

const useFacts = (work: ProjectWork): ((item: SnapshotItem) => CardFacts) => {
  const { t } = useI18n();
  return useMemo(() => {
    const byId = new Map(work.items.map((item) => [item.id, item]));
    const children = new Map<string, SnapshotItem[]>();
    for (const item of work.items) {
      if (item.parentId === null) continue;
      const list = children.get(item.parentId) ?? [];
      list.push(item);
      children.set(item.parentId, list);
    }
    const keyOf = (item: SnapshotItem): string => itemKeyOf(work.project.key, item.number);
    return (item) => {
      const parent = item.parentId === null ? undefined : byId.get(item.parentId);
      const sub = parent !== undefined && !isContainer(work.project, parent);
      let stage: SnapshotItem | undefined = parent;
      while (stage !== undefined && !isContainer(work.project, stage)) {
        stage = stage.parentId === null ? undefined : byId.get(stage.parentId);
      }
      const kids = children.get(item.id) ?? [];
      const person =
        item.assigneeId === null
          ? undefined
          : work.members.find((member) => member.user.id === item.assigneeId)?.user;
      return {
        key: keyOf(item),
        within:
          parent === undefined
            ? null
            : sub
              ? t('projects.board.under', { key: keyOf(parent), title: parent.title })
              : (stage?.title ?? null),
        subItems:
          kids.length === 0
            ? null
            : { done: kids.filter((kid) => kid.state === 'done').length, total: kids.length },
        sub,
        assignee:
          person === undefined ? null : { name: person.displayName, username: person.username },
      };
    };
  }, [work.items, work.members, work.project, t]);
};

export const useCardLook = ({
  work,
  view,
  grouping,
  people,
  accent,
}: {
  readonly work: ProjectWork;
  readonly view: WorkView;
  readonly grouping: BoardGrouping;
  /** Everyone a card may name: the members, and the people the project names, whom a guest's list lacks. */
  readonly people: readonly User[];
  /** The person's own choice of the colour along a card's edge. */
  readonly accent: CardAccent;
}): CardLook => {
  const { t, locale } = useI18n();
  const dueWords = useDueWords();
  const factsOf = useFacts(work);
  // The project's fields its cards show (F7), in the project's order, each with its place, which the values are keyed by; the
  // field the columns are made of is not, its column saying it.
  const laneFieldId = grouping.kind === 'field' ? grouping.field.id : null;
  const cardFields = useMemo((): readonly CardField[] => {
    const shown = view.card;
    if (shown === undefined) return NO_CARD_FIELDS;
    return work.fields.flatMap((field, place) =>
      shown.has(fieldColumnOf(field)) && field.id !== laneFieldId ? [{ field, place }] : [],
    );
  }, [work.fields, view.card, laneFieldId]);
  const holdsValues = useCallback(
    (card: SnapshotItem): boolean =>
      cardFields.some(({ place }) => card.values?.[placeKey(place)] !== undefined),
    [cardFields],
  );
  // By priority, the columns say the priority: a card does not draw it again, whatever the view's Fields say (#2209). One set
  // for every card, so a card drawn again with the same fields is not drawn anew.
  const byPriority = grouping.kind === 'priority';
  const hiddenFields = useMemo((): ReadonlySet<string> => {
    const hidden = view.hidden ?? DEFAULT_HIDDEN_SET;
    return byPriority ? new Set([...hidden, 'priority']) : hidden;
  }, [view.hidden, byPriority]);
  return {
    factsOf,
    nameOf: (card, facts, chosen): string => {
      const shows = (field: string): boolean => !(view.hidden ?? DEFAULT_HIDDEN_SET).has(field);
      const parts = [
        t('projects.board.cardName', {
          key: facts.key,
          title: card.title,
          status: lookOf(work, card.statusId).name,
        }),
      ];
      if (facts.assignee !== null && shows('assignee'))
        parts.push(t('projects.board.cardAssignee', { name: facts.assignee.name }));
      // Chosen for the bar, said with the rest: its box is not its stop, the card is (D-416).
      if (chosen) parts.push(t('projects.board.cardSelected'));
      if (card.dueOn !== null && shows('due'))
        parts.push(
          t('projects.board.cardDue', {
            day: dueWords(card.dueOn, dueState(card.dueOn, work.today, card.state === 'open')).said,
          }),
        );
      parts.push(...cardFieldWords(t, locale, cardFields, card, people));
      return parts.join(', ');
    },
    edgeOf: (card) => ({
      hiddenFields,
      // By status or priority, the columns say it: that colour kept is drawn as none there (`shownAccent`); else it shows.
      accent: accentHue(
        shownAccent(accent, columnsSayOf(grouping)),
        card.priority,
        lookOf(work, card.statusId).hue,
      ),
    }),
    valuesOf: (card, fixed) => cardValuesOf(t, locale, cardFields, card, people, fixed),
    holdsValues,
  };
};
