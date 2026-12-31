/**
 * One list of a project's shape in Edit project — its types or its statuses — added to, renamed, reordered by buttons, its rows
 * moving to their new place (FLIP), an entry removed, and saved whole.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { WorkItemState } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { Checkbox } from '../../ui/checkbox';
import { cn } from '../../ui/cn';
import { PRESS_AREA } from '../../ui/press-area';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../ui/flip';
import { useReducedMotion } from '../../ui/reduced-motion';
import type { ShapeKind } from './edit-project-form';
import type { ShapeRow } from './edit-project-merge';
import { FieldError } from './parts/work-field';
import { WorkButton, WorkIconButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { WorkMenu, WorkMenuChoice } from './parts/work-menu';

/** A status's kind, in words. */
const CATEGORY_WORD = {
  open: 'projects.edit.category.open',
  done: 'projects.edit.category.done',
} as const satisfies Readonly<Record<WorkItemState, string>>;

/** A key no row of `list` has: a list brought back may hold rows added before it was closed. */
const newRowKey = (list: readonly ShapeRow[]): string => {
  const taken = new Set(list.map((row) => row.key));
  let made = 1;
  while (taken.has(`new-${String(made)}`)) made += 1;
  return `new-${String(made)}`;
};

/** A status's kind, chosen from the Projects menu, not the browser's select, so it reads as one of the row's controls (G0a audit B3). */
const CategoryMenu = ({
  category: chosen,
  onChange,
}: {
  readonly category: WorkItemState | undefined;
  readonly onChange: (category: WorkItemState) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const word = t(CATEGORY_WORD[chosen ?? 'open']);
  return (
    <WorkMenu
      align="end"
      label={t('projects.panel.status')}
      trigger={
        <WorkButton
          aria-label={`${t('projects.panel.status')}: ${word}`}
          className="max-narrow:h-touch"
        >
          {word}
          <WorkGlyph name="chevron" size="xs" className="text-ink-tertiary" />
        </WorkButton>
      }
    >
      {(['open', 'done'] as const).map((category) => (
        <WorkMenuChoice
          key={category}
          checked={chosen === category}
          onSelect={() => {
            onChange(category);
          }}
        >
          {t(CATEGORY_WORD[category])}
        </WorkMenuChoice>
      ))}
    </WorkMenu>
  );
};

/** One entry: its name, its kind or whether it contains others, and its places and removal. */
const ShapeListRow = ({
  row,
  title,
  kind,
  isFirst,
  isLast,
  element,
  onChange,
  onMove,
  onRemove,
}: {
  readonly row: ShapeRow;
  readonly title: string;
  readonly kind: ShapeKind;
  readonly isFirst: boolean;
  readonly isLast: boolean;
  readonly element: React.RefCallback<HTMLLIElement>;
  readonly onChange: (patch: Partial<ShapeRow>) => void;
  readonly onMove: (by: -1 | 1) => void;
  readonly onRemove: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <li
      ref={element}
      // A type's "contains other items" choice takes a line of its own under the name, so the name keeps the row
      // however long the choice reads in the screen's language (Turkish: "Başka işleri içerir (bir kapı)").
      className="flex min-h-10 flex-wrap items-center gap-x-2 border-b-hairline border-table-divider px-1"
    >
      <input
        aria-label={title}
        value={row.name}
        onChange={(event) => {
          onChange({ name: event.target.value });
        }}
        className="h-control min-w-0 flex-1 rounded-segment bg-transparent px-2 text-row text-ink transition duration-hover ease-standard hover:bg-table-hover focus:bg-table-surface focus:shadow-title-focus focus:outline-none max-narrow:h-touch"
      />
      {kind === 'statuses' ? (
        <CategoryMenu
          category={row.category}
          onChange={(category) => {
            onChange({ category });
          }}
        />
      ) : (
        <label
          className={cn(
            PRESS_AREA,
            'order-last flex basis-full items-center gap-2 pb-2 pl-2 text-meta text-ink-tertiary',
          )}
        >
          <Checkbox
            checked={row.contains === true}
            onChange={(event) => {
              onChange({ contains: event.target.checked });
            }}
          />
          {t('projects.edit.contains')}
        </label>
      )}
      <WorkIconButton
        label={t('projects.edit.up', { name: row.name })}
        glyph="chevron-up"
        disabled={isFirst}
        onClick={() => {
          onMove(-1);
        }}
      />
      <WorkIconButton
        label={t('projects.edit.down', { name: row.name })}
        glyph="chevron"
        disabled={isLast}
        onClick={() => {
          onMove(1);
        }}
      />
      <WorkIconButton
        label={t('projects.edit.remove', { name: row.name })}
        glyph="trash"
        disabled={isFirst && isLast}
        onClick={onRemove}
      />
    </li>
  );
};

export const ShapeList = ({
  title,
  rows: list,
  changed,
  kind,
  onChange,
  refusal,
  onSave,
}: {
  readonly title: string;
  /** The list as the person has it. */
  readonly rows: readonly ShapeRow[];
  /** Whether that is other than what is saved. */
  readonly changed: boolean;
  readonly kind: ShapeKind;
  readonly onChange: (rows: readonly ShapeRow[]) => void;
  /** Why the list was not saved. */
  readonly refusal: string | undefined;
  /** Saves this list alone; the dialog's Save saves it with the project, never dropped as the dialog closes (G0 re-check). */
  readonly onSave: () => Promise<void>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const elements = useRef(new Map<string, HTMLElement>());
  const first = useRef<Boxes | null>(null);
  useLayoutEffect(() => {
    if (first.current === null) return;
    playFlip(first.current, layoutMotion(reduced));
    first.current = null;
  });
  const move = (at: number, by: -1 | 1): void => {
    const to = at + by;
    if (to < 0 || to >= list.length) return;
    first.current = captureBoxes(elements.current.values());
    const next = [...list];
    const [row] = next.splice(at, 1);
    if (row !== undefined) next.splice(to, 0, row);
    onChange(next);
  };
  const saveList = (): void => {
    const rest = (): void => {
      setBusy(false);
    };
    setBusy(true);
    // Refused, its reason is `refusal`.
    onSave().then(rest, rest);
  };
  return (
    <section className="flex flex-col">
      <h3 className="m-0 mb-2 text-control font-semibold text-ink">{title}</h3>
      <ul className="flex flex-col border-t-hairline border-table-divider">
        {list.map((row, at) => (
          <ShapeListRow
            key={row.key}
            row={row}
            title={title}
            kind={kind}
            isFirst={at === 0}
            isLast={at === list.length - 1}
            element={(element) => {
              if (element === null) elements.current.delete(row.key);
              else elements.current.set(row.key, element);
            }}
            onChange={(patch) => {
              onChange(list.map((each) => (each.key === row.key ? { ...each, ...patch } : each)));
            }}
            onMove={(by) => {
              move(at, by);
            }}
            onRemove={() => {
              onChange(list.filter((each) => each.key !== row.key));
            }}
          />
        ))}
      </ul>
      {refusal !== undefined && <FieldError>{refusal}</FieldError>}
      <div className="mt-2 flex justify-between gap-2">
        <WorkButton
          tier="ghost"
          height="small"
          press="grown"
          glyph="plus"
          onClick={() => {
            const key = newRowKey(list);
            onChange([
              ...list,
              kind === 'types'
                ? { key, name: t('projects.edit.newType'), glyph: 'task', contains: false }
                : { key, name: t('projects.edit.newStatus'), category: 'open' },
            ]);
          }}
        >
          {t('projects.edit.add')}
        </WorkButton>
        {changed && (
          <WorkButton
            height="small"
            press="grown"
            aria-busy={busy || undefined}
            disabled={busy}
            onClick={saveList}
          >
            {t('projects.edit.saveShape')}
          </WorkButton>
        )}
      </div>
    </section>
  );
};
