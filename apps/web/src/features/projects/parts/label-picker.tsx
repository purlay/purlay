/**
 * The labels an item wears, chosen in place (D-439, spec §7): the menu's card with a field to find a label by a few letters or
 * to make one, and the project's labels as a list of boxes to tick, several at once.
 *
 * - **Found as names are compared**: by the one folding of a project's names (`savedViewNameKey`), so `ist` finds "İstanbul"
 *   and "ISTANBUL" is the label "İstanbul" already, never a second one.
 * - **In order**: the project's order; what is ticked keeps the item's order and a new tick goes last, the first one being the
 *   label the item is grouped under (marked).
 * - **At most `LABELS_PER_ITEM_MAX`**: past it the boxes not ticked are off, and the card says why.
 * - **Create label "…"**: where nothing has the typed name. It is made at once (a label is the project's, not the item's), then
 *   ticked; the item's labels are saved with the rest.
 * - **Manage labels…**, last while nothing is typed, for whoever may (D-528): what is ticked is saved, then their dialog opens.
 * - **Keys**: the field holds the focus; the arrows walk the list, Enter ticks or makes one, Mod+Enter and Done save, Tab saves
 *   and walks on, Escape leaves the item as it was. A press outside saves. A combobox over a multi-select listbox.
 */
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  LABEL_NAME_MAX,
  LABELS_PER_ITEM_MAX,
  LABELS_PER_PROJECT_MAX,
  savedViewName,
  savedViewNameKey,
  type ProjectLabel,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { pointerMoved } from '../../../ui/pointer-moved';
import { Kbd } from '../../../ui/kbd';
import { ariaKeyShortcuts } from '../../../ui/keys';
import { useOutsidePress } from '../../../ui/use-outside-press';
import { sameValue } from '../same-value';
import { CELL_EDITOR } from '../../../ui/grid-focus';
import type { EditEnd } from '../views/cell-edit';
import { useSaidCount } from '../fields/use-said-count';
import { useActiveOption } from '../../../ui/active-option';
import { LabelDot } from './label-chip';
import { hueOfTone } from './pill';
import { WorkButton } from './work-button';
import { WorkGlyph } from './work-glyph';
import { useWorkMenuContentClasses, workMenuItemClasses, workMenuSearchClasses } from './work-menu';

/** One row of the list: a label of the project's, the typed name to make one of, or the way to all of them. */
type Choice =
  | { readonly kind: 'label'; readonly label: ProjectLabel }
  | { readonly kind: 'create'; readonly name: string }
  | { readonly kind: 'manage' };

/** What making a label came to, said under the list. */
export type MakeFailure = 'taken' | 'projectFull' | 'unsent' | 'refused';

/** What the picker asks to make: the label, or why it was not made. */
export type MakeLabel = (
  name: string,
) => Promise<{ readonly made: ProjectLabel } | { readonly failed: MakeFailure }>;

interface LabelPickerProps {
  /** What is chosen, the editor's name: "Labels of OM-12". */
  readonly label: string;
  readonly trigger: React.ReactElement;
  /** The project's labels, in its order, as they are now: one just made among them. */
  readonly labels: readonly ProjectLabel[];
  /** The labels the item wears when the picker opens, in its order. */
  readonly worn: readonly string[];
  /** Makes a label; none where this person may not. */
  readonly make?: MakeLabel;
  /** Opens the project's labels, offered last while nothing is typed (D-528); none where this person may not manage them. */
  readonly onManage?: () => void;
  /** The picker closed: the labels ticked, in order, unless Escape left them as they were (`escape`), and how it ended. */
  readonly onEnd: (chosen: readonly string[], how: EditEnd) => void;
  /**
   * What it picks where it is no item's labels: a multi-select field's options (D-457), which are found by their own words, as
   * many ticked as the field holds, the first one no more than any other.
   */
  readonly choices?: {
    readonly find: string;
    readonly none: string;
    /** What is said where the words find none. */
    readonly noMatch: string;
    readonly most: number;
  };
}

/** A tick in a box, as the List's boxes draw one: the accent filled once ticked. */
const Tick = ({ ticked }: { readonly ticked: boolean }): React.JSX.Element => (
  <span
    aria-hidden="true"
    className={cn(
      'inline-grid size-check shrink-0 place-items-center rounded-check border-check text-on-accent',
      ticked ? 'border-check-fill bg-check-fill' : 'border-check-edge bg-table-surface',
    )}
  >
    {ticked ? <WorkGlyph name="check" size="xs" /> : null}
  </span>
);

/** What a row of the list shows: a label's box, dot and name; else what Enter does there. */
const ChoiceWords = ({
  choice,
  ticked,
  isFirst,
}: {
  readonly choice: Choice;
  readonly ticked: boolean;
  /** The label the item stands under in the List's groups, said where it wears others too. */
  readonly isFirst: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (choice.kind === 'label')
    return (
      <>
        <Tick ticked={ticked} />
        <LabelDot hue={hueOfTone(choice.label.tone)} />
        <span className="min-w-0 flex-1 truncate">{choice.label.name}</span>
        {isFirst ? (
          <span className="shrink-0 text-pill-small text-ink-tertiary">
            {t('projects.labels.first')}
          </span>
        ) : null}
      </>
    );
  const makes = choice.kind === 'create';
  return (
    <>
      <WorkGlyph name={makes ? 'plus' : 'edit'} className="text-ink-tertiary" />
      <span className="min-w-0 flex-1 truncate">
        {makes ? t('projects.labels.create', { name: choice.name }) : t('projects.labels.manage')}
      </span>
    </>
  );
};

/**
 * How the picker's end is told: once, by its closing, or by its being taken away open with a tick changed (its row scrolled
 * out of the window, another screen opened), which saves what is ticked as a press outside would.
 */
const useToldOnce = (
  chosen: readonly string[],
  worn: readonly string[],
  onEnd: LabelPickerProps['onEnd'],
): {
  readonly tell: (how: EditEnd) => void;
  /** False once the picker has gone. */
  readonly mounted: React.RefObject<boolean>;
} => {
  const chosenNow = useRef(chosen);
  chosenNow.current = chosen;
  const onEndNow = useRef(onEnd);
  onEndNow.current = onEnd;
  const told = useRef(false);
  const tell = (how: EditEnd): void => {
    if (told.current) return;
    told.current = true;
    onEndNow.current(chosenNow.current, how);
  };
  // A make answered after the picker went is not ticked: the item's labels were saved without it.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return (): void => {
      mounted.current = false;
      if (!sameValue(chosenNow.current, worn)) tell('away');
    };
  }, []);
  return { tell, mounted };
};

export const LabelPicker = ({
  label,
  trigger,
  labels,
  worn,
  make,
  onManage,
  onEnd,
  choices: picks,
}: LabelPickerProps): React.JSX.Element => {
  const { t } = useI18n();
  const most = picks?.most ?? LABELS_PER_ITEM_MAX;
  const menuCard = useWorkMenuContentClasses();
  const listId = useId();
  const sayId = useId();
  const alertId = useId();
  const [open, setOpen] = useState(true);
  const [typed, setTyped] = useState('');
  const [held, setChosen] = useState<readonly string[]>(worn);
  // A field's option can be deleted while its picker is open (#2179): its tick goes with it. A label made here is ticked before
  // the list holds it, so the labels' own picker keeps what was ticked.
  const chosen =
    picks === undefined ? held : held.filter((id) => labels.some((each) => each.id === id));
  const [making, setMaking] = useState<string | null>(null);
  const [said, setSaid] = useState<{ readonly words: string; readonly alert: boolean } | null>(
    null,
  );
  // How it ended, told once it has closed: a press outside unless a key or Done said otherwise.
  const ended = useRef<EditEnd>('away');
  const thenManage = useRef(false);
  const { tell, mounted } = useToldOnce(chosen, worn, onEnd);

  const name = savedViewName(typed);
  const key = savedViewNameKey(name);
  const manages = onManage !== undefined;
  const choices = useMemo((): readonly Choice[] => {
    const found = labels
      .filter((each) => key === '' || savedViewNameKey(each.name).includes(key))
      .map((each) => ({ kind: 'label', label: each }) as const);
    const named = key !== '' && labels.some((each) => savedViewNameKey(each.name) === key);
    if (name === '') return manages ? [...found, { kind: 'manage' }] : found;
    return make === undefined || named ? found : [...found, { kind: 'create', name }];
  }, [labels, key, name, make, manages]);
  const optionId = (at: number): string => `${listId}-${String(at)}`;
  const { active, activeId, setActive, watchField, walk } = useActiveOption({
    count: choices.length,
    idOf: optionId,
    keyOf: (at) => {
      const choice = choices[at];
      return choice?.kind === 'label' ? choice.label.id : (choice?.kind ?? '');
    },
  });
  // A field's options say how many the words leave, as the searched select does (#2179).
  useSaidCount(picks === undefined ? '' : typed.trim(), choices.length);

  const full = chosen.length >= most;
  /** Why a choice is off, or null where it may be taken. */
  const offWhy = (choice: Choice): string | null => {
    if (choice.kind === 'label') {
      return full && !chosen.includes(choice.label.id)
        ? t('projects.labels.full', { count: most })
        : null;
    }
    if (choice.kind === 'manage') return null;
    if (making !== null) return t('projects.labels.making', { name: making });
    if (choice.name.length > LABEL_NAME_MAX)
      return t('projects.labels.tooLong', { count: LABEL_NAME_MAX });
    if (labels.length >= LABELS_PER_PROJECT_MAX)
      return t('projects.labels.projectFull', { count: LABELS_PER_PROJECT_MAX });
    if (full) return t('projects.labels.full', { count: LABELS_PER_ITEM_MAX });
    return null;
  };

  /** Closes it; while a label is being made only Escape does, so the item's labels are never saved without the one asked for. */
  const close = (how: EditEnd): void => {
    if (making !== null && how !== 'escape') return;
    ended.current = how;
    setOpen(false);
  };
  const tick = (id: string): void => {
    setChosen((was) => {
      if (was.includes(id)) return was.filter((each) => each !== id);
      return was.length >= most ? was : [...was, id];
    });
  };
  const create = async (made: string): Promise<void> => {
    if (make === undefined) return;
    setMaking(made);
    setSaid({ words: t('projects.labels.making', { name: made }), alert: false });
    const answer = await make(made);
    if (!mounted.current) return;
    setMaking(null);
    if ('failed' in answer) {
      setSaid({
        words:
          answer.failed === 'taken'
            ? t('projects.labels.taken', { name: made })
            : answer.failed === 'projectFull'
              ? t('projects.labels.projectFull', { count: LABELS_PER_PROJECT_MAX })
              : answer.failed === 'unsent'
                ? t('projects.labels.unsent')
                : t('projects.labels.refused'),
        alert: true,
      });
      return;
    }
    setTyped('');
    setActive(0);
    setChosen((was) =>
      was.includes(answer.made.id) || was.length >= LABELS_PER_ITEM_MAX
        ? was
        : [...was, answer.made.id],
    );
    setSaid({ words: t('projects.labels.made', { name: answer.made.name }), alert: false });
  };
  const take = (choice: Choice): void => {
    if (offWhy(choice) !== null) return;
    if (choice.kind === 'label') tick(choice.label.id);
    else if (choice.kind === 'create') void create(choice.name);
    else {
      // What is ticked is given first, as by Done; the dialog takes the focus once the picker has handed it back.
      thenManage.current = true;
      close('enter');
    }
  };

  // Closed by the press itself, before what it does, and where the pressed part stops it.
  const card = useRef<HTMLDivElement>(null);
  useOutsidePress(open, card, (onItsButton) => {
    if (!onItsButton) close(ended.current);
  });

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (walk(event)) return;
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) close('enter');
    else if (event.key === 'Enter') {
      const choice = choices[active];
      if (choice !== undefined) take(choice);
    } else if (event.key === 'Tab') {
      // A cell's picker has one place for the focus: Tab saves and leaves it, to the cell the List walks to next (spec §5).
      close(event.shiftKey ? 'shift-tab' : 'tab');
    } else return;
    event.preventDefault();
  };
  useEffect(() => {
    if (open) return;
    tell(ended.current);
    if (thenManage.current) onManage?.();
  }, [open]);

  const firstId = chosen[0];
  const activeChoice = choices[active];
  const failed = said?.alert === true ? said.words : '';
  const noted =
    said !== null && !said.alert
      ? said.words
      : ((activeChoice === undefined ? null : offWhy(activeChoice)) ??
        (full ? t('projects.labels.full', { count: most }) : ''));
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) close(ended.current);
      }}
    >
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          side="bottom"
          sideOffset={4}
          collisionPadding={8}
          ref={card}
          aria-label={label}
          {...{ [CELL_EDITOR]: '' }}
          onEscapeKeyDown={() => {
            ended.current = 'escape';
          }}
          onInteractOutside={(event) => {
            if (making !== null) event.preventDefault();
          }}
          // The List puts the focus back on the cell (or where the person pressed), never on the anchor.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
          className={cn(menuCard, 'flex w-tip flex-col')}
        >
          <input
            ref={watchField}
            type="text"
            role="combobox"
            aria-label={label}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-describedby={`${sayId} ${alertId}`}
            aria-activedescendant={activeId}
            placeholder={picks?.find ?? t('projects.labels.find')}
            value={typed}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setTyped(event.target.value);
              setActive(0);
              // What was said of the last name stands until another is typed; a make under way keeps its words.
              if (making === null) setSaid(null);
            }}
            onKeyDown={onKeyDown}
            className={workMenuSearchClasses}
          />
          <div className="mx-2 mb-1 h-hair bg-table-divider" />
          <ul
            id={listId}
            role="listbox"
            aria-label={label}
            aria-multiselectable="true"
            className="m-0 max-h-palette-list list-none overflow-y-auto p-0"
          >
            {choices.map((choice, at) => {
              const why = offWhy(choice);
              const ticked = choice.kind === 'label' && chosen.includes(choice.label.id);
              return (
                <li
                  key={choice.kind === 'label' ? choice.label.id : choice.kind}
                  id={optionId(at)}
                  role="option"
                  aria-selected={choice.kind === 'label' ? ticked : undefined}
                  aria-disabled={why === null ? undefined : true}
                  data-disabled={why === null ? undefined : ''}
                  data-highlighted={at === active ? '' : undefined}
                  {...(why === null ? {} : { title: why })}
                  onPointerMove={(event) => {
                    if (at !== active && pointerMoved(event)) setActive(at);
                  }}
                  // The field keeps the focus: a press ticks without taking it.
                  onPointerDown={(event) => {
                    event.preventDefault();
                  }}
                  onClick={() => {
                    take(choice);
                  }}
                  className={cn(workMenuItemClasses, why === null && 'text-ink')}
                >
                  <ChoiceWords
                    choice={choice}
                    ticked={ticked}
                    isFirst={
                      picks === undefined &&
                      choice.kind === 'label' &&
                      choice.label.id === firstId &&
                      chosen.length > 1
                    }
                  />
                </li>
              );
            })}
          </ul>
          {choices.length === 0 ? (
            <p className="m-0 px-3 py-2 text-control text-ink-tertiary">
              {labels.length === 0
                ? (picks?.none ?? t('projects.labels.none'))
                : (picks?.noMatch ?? t('projects.picker.none'))}
            </p>
          ) : null}
          {/*
            Two lines kept in the page, read with the field: a role that changes on a node already there is not reliably said.
            The status says what making a label came to, else why the active choice is off, else that the item wears the most.
            Empty, each stays rendered with no height, so a line put in it is said.
          */}
          <p
            id={sayId}
            role="status"
            className="m-0 px-3 py-1 text-fine text-ink-tertiary empty:py-0"
          >
            {noted}
          </p>
          <p
            id={alertId}
            role="alert"
            className="m-0 px-3 py-1 text-fine text-danger-text empty:py-0"
          >
            {failed}
          </p>
          <div className="mt-1 flex items-center justify-between gap-2 border-t-hairline border-table-divider px-2 pt-1">
            <span className="text-fine text-ink-tertiary tabular-nums">
              {t('projects.labels.chosen', { count: chosen.length })}
            </span>
            <WorkButton
              height="small"
              press="grown"
              disabled={making !== null}
              aria-keyshortcuts={ariaKeyShortcuts('Mod+Enter')}
              // The field keeps the focus until Done ends it: a press here is the end, not a stop on the way.
              onPointerDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                close('enter');
              }}
            >
              {t('projects.labels.done')}
              <Kbd inControl>Mod+Enter</Kbd>
            </WorkButton>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
