/**
 * What My work publishes to the palette (D-420, `palette-actions.tsx`): the row whose focus it was, or the rows chosen with it,
 * else the rows chosen, and a row named by its key, each offered as the row's menu offers it (`useMineActions`), Move to going on
 * to the four sections as M's menu lists them.
 */
import { itemKeyOf, parseItemKey, type WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PaletteItem, PaletteStep } from '../../palette/rank';
import type { ItemAction } from '../item-actions';
import {
  headingOf,
  heldItemId,
  usePaletteActions,
  viewSubject,
  type ActionGroup,
} from '../palette-actions';
import { SectionMark } from './move-menu';
import type { MyWorkBulk } from './my-work-bulk';
import { useMineActions } from './my-work-context-menu';
import type { RowProject } from './my-work-data';
import type { RowActions } from './my-work-row';
import { SECTION_KEYS, type SectionKey } from './model';

const nothing = (): void => undefined;

/** What My work hands the palette: its rows, the rows chosen, and the runs its menu uses. */
interface MineInput {
  readonly itemOf: (itemId: string) => WorkItem | undefined;
  /** Its rows in the order drawn: an item named by its key is looked for among them. */
  readonly items: () => readonly WorkItem[];
  readonly chosen: ReadonlySet<string>;
  readonly canEdit: boolean;
  readonly projectOf: (item: WorkItem) => RowProject | undefined;
  readonly keyOf: (item: WorkItem) => string | null;
  /** How the heading names an item: its key, or its title quoted. */
  readonly nameOf: (item: WorkItem) => string;
  readonly actions: RowActions;
  readonly bulk: MyWorkBulk;
  readonly letGo: (itemIds: readonly string[]) => void;
  /** The person's sections; none in a list that has none (D-532), whose items have no Move to. */
  readonly sections?: MineSections;
}

interface MineSections {
  readonly of: (itemId: string) => SectionKey;
  readonly counts: Readonly<Record<SectionKey, number>>;
}

/** Move to…'s choices in My work, its menu's (`move-menu.tsx`): the four sections, the item's own checked, the rest counted. */
const useSectionStep = (): ((
  input: MineInput,
  sections: MineSections,
  item: WorkItem,
) => PaletteStep) => {
  const { t, format } = useI18n();
  return (input, sections, item) => {
    const title = t('projects.mine.moveTo');
    return {
      title,
      subject: input.nameOf(item),
      items: (): readonly PaletteItem[] => {
        const current = sections.of(item.id);
        // The menu's first line, said first here too: only the person sees where their items sit.
        const section = { id: 'step', label: t('projects.mine.moveNote') };
        return SECTION_KEYS.map((key): PaletteItem => ({
          id: `section:${key}`,
          group: 'actions',
          section,
          label: t(`projects.mine.section.${key}`),
          glyph: 'confirm',
          tile: <SectionMark section={key} />,
          recency: '',
          ...(key === current ? { checked: true } : { hint: format.number(sections.counts[key]) }),
          after: 'return',
          run: (): void => {
            if (key !== current) input.actions.move?.(item, key);
          },
        }));
      },
    };
  };
};

/** My work's: the row held or the rows chosen, and a row named by its key. */
export const useMineViewActions = (input: MineInput): void => {
  const { t } = useI18n();
  const actionsOf = useMineActions();
  const sectionStep = useSectionStep();
  usePaletteActions((ask) => {
    const groupOf = (
      items: readonly WorkItem[],
      weight: number,
      found: boolean,
    ): ActionGroup | null => {
      const [only] = items;
      if (only === undefined) return null;
      const { sections } = input;
      const actions: readonly ItemAction[] = actionsOf({
        items,
        canEdit: input.canEdit,
        projectOf: input.projectOf,
        keyOf: input.keyOf,
        actions: input.actions,
        bulk: input.bulk,
        // Its menu is the palette's second list here (`steps`).
        ...(sections === undefined ? {} : { askMove: nothing }),
        letGo: input.letGo,
      });
      return {
        id: items.length === 1 ? `${found ? 'found' : 'item'}:${only.id}` : 'chosen',
        heading: headingOf(t, items.map(input.nameOf)),
        weight,
        found,
        itemIds: items.map((item) => item.id),
        actions,
        steps:
          items.length === 1 && sections !== undefined
            ? { 'move-to-section': sectionStep(input, sections, only) }
            : {},
        ...(found ? { hints: { open: only.title } } : {}),
      };
    };
    const groups: ActionGroup[] = [];
    // A key alone: My work holds items of every project, so a number alone names none. Read as a project's screen reads it
    // (`parseItemKey`: only a-z raised, so a Turkish dotless ı is no i, and no leading zero).
    const key = parseItemKey(ask.query);
    const named =
      key === null
        ? undefined
        : input.items().find((item) => input.keyOf(item) === itemKeyOf(key.projectKey, key.number));
    const found = named === undefined ? null : groupOf([named], 0, true);
    if (found !== null) groups.push(found);
    const heldId = heldItemId(ask.from, 'data-item');
    const held = heldId !== null && input.itemOf(heldId) !== undefined ? heldId : null;
    const subject = viewSubject(held, input.chosen);
    if (subject === null) return groups;
    const chosen = subject.ids.flatMap((itemId) => input.itemOf(itemId) ?? []);
    const group = groupOf(chosen, subject.weight, false);
    if (group !== null) groups.push(group);
    return groups;
  });
};
