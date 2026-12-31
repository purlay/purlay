/**
 * A choice's options in the field dialog (D-457), and a project's labels in theirs (D-528): each one's name, tone, place and
 * removal. One an item ticks asks before it is taken out, for its values go with it; a moved one is said, and the focus follows
 * it.
 */
import { useEffect, useId, useRef, useState } from 'react';
import {
  FIELD_NAME_MAX,
  FIELD_OPTIONS_MAX,
  STATUS_TONES,
  messageId,
  type StatusTone,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { systemClock } from '../../../system-clock';
import { cn } from '../../../ui/cn';
import { keysInWords } from '../../../ui/keys';
import { PRESS_AREA } from '../../../ui/press-area';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { LabelDot } from '../parts/label-chip';
import { hueOfTone } from '../parts/pill';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { compactFieldClasses, fieldLabelClasses } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenu, WorkMenuChoice } from '../parts/work-menu';
import { movedOption, placedOption, type DraftOption, type OptionProblem } from './field-rules';

const TONE_WORD = {
  neutral: 'projects.board.tone.neutral',
  blue: 'projects.board.tone.blue',
  violet: 'projects.board.tone.violet',
  green: 'projects.board.tone.green',
  amber: 'projects.board.tone.amber',
  red: 'projects.board.tone.red',
  teal: 'projects.board.tone.teal',
  pink: 'projects.board.tone.pink',
} as const satisfies Record<StatusTone, string>;

const MOVE_KEYS = new Set(['ArrowUp', 'ArrowDown']);
const STEPS = [
  [-1, 'up', 'chevron-up'],
  [1, 'down', 'chevron'],
] as const;

/** Where the focus goes once a move or a removal is drawn: an option's name, or the button that moved it. */
interface Landing {
  readonly id: string;
  readonly by?: -1 | 1;
}

/** What the lines call what they hold. */
export interface OptionWords {
  readonly title: string;
  readonly add: string;
  /** How to reorder them, keys written `Alt+`: a phone has none, and is not told. */
  readonly keys: string;
  /** What their order does. */
  readonly hint: string;
  /** One with no name, by its place from 1. */
  readonly nameless: (at: number) => string;
  /** A name's field, by its place from 1. */
  readonly row: (at: number, count: number) => string;
  readonly remove: (name: string) => string;
  /** Asked before one that items hold is taken out. */
  readonly used: (name: string, count: number) => string;
  readonly confirmRemove: string;
  /** Its Move up and Move down buttons, where its lines have them beside the grip. */
  readonly move?: {
    readonly up: (name: string) => string;
    readonly down: (name: string) => string;
  };
  readonly empty: string;
  readonly repeated: string;
}

/** A field's options' own words. */
export const fieldOptionWords = (t: Translate): OptionWords => ({
  title: t('projects.fields.options.title'),
  add: t('projects.fields.options.add'),
  keys: t('projects.fields.options.keys'),
  hint: t('projects.fields.options.hint'),
  nameless: (at) => t('projects.fields.option.nameless', { at }),
  row: (at, count) => t('projects.fields.option.label', { at, count }),
  remove: (name) => t('projects.fields.option.remove', { name }),
  used: (name, count) => t('projects.fields.option.used', { name, count }),
  confirmRemove: t('projects.fields.option.confirmRemove'),
  empty: t('projects.fields.option.problem.empty'),
  repeated: t('projects.fields.option.problem.repeated'),
});

/** An option's tone: a menu of the eight. */
const ToneMenu = ({
  tone: chosen,
  of,
  onChoose,
}: {
  readonly tone: StatusTone;
  /** The option, as its menu is named. */
  readonly of: string;
  readonly onChoose: (tone: StatusTone) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkMenu
      label={t('projects.fields.option.colourMenu', { name: of })}
      trigger={
        <button
          type="button"
          aria-label={t('projects.fields.option.colour', {
            name: of,
            tone: t(TONE_WORD[chosen]),
          })}
          className="press-icon inline-grid size-control shrink-0 place-items-center rounded-md transition-colors duration-hover ease-standard hover:bg-button-hover aria-expanded:bg-button-press max-phone:size-touch"
        >
          <LabelDot hue={hueOfTone(chosen)} className="size-2-5" />
        </button>
      }
    >
      {STATUS_TONES.map((tone) => (
        <WorkMenuChoice
          key={tone}
          checked={tone === chosen}
          mark={<LabelDot hue={hueOfTone(tone)} className="size-2-5" />}
          onSelect={() => {
            onChoose(tone);
          }}
        >
          {t(TONE_WORD[tone])}
        </WorkMenuChoice>
      ))}
    </WorkMenu>
  );
};

/** An option's grip, which alone drags its line. */
const OptionGrip = ({
  id,
  onDragStart,
  onDragEnd,
}: {
  readonly id: string;
  readonly onDragStart: () => void;
  readonly onDragEnd: () => void;
}): React.JSX.Element => (
  <span
    aria-hidden="true"
    // Only the grip drags, so the name beside it can be selected with the mouse; the row is the picture of what is carried.
    draggable
    onDragStart={(event) => {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', id);
      const row = event.currentTarget.closest('li');
      if (row !== null) event.dataTransfer.setDragImage(row, 0, 0);
      onDragStart();
    }}
    onDragEnd={onDragEnd}
    className="grid w-4 shrink-0 cursor-grab place-items-center text-ink-tertiary transition-colors duration-hover ease-standard group-hover/option:text-ink-secondary"
  >
    <WorkGlyph name="grip" size="sm" />
  </span>
);

/** Its Move up and Move down, where its lines have them. */
const MoveButtons = ({
  id,
  name,
  at,
  count,
  words,
  onStep,
}: {
  readonly id: string;
  readonly name: string;
  readonly at: number;
  readonly count: number;
  readonly words: OptionWords['move'];
  readonly onStep: (by: -1 | 1) => void;
}): React.ReactNode =>
  words === undefined
    ? null
    : STEPS.map(([by, way, glyph]) => (
        <WorkIconButton
          key={way}
          glyph={glyph}
          label={words[way](name)}
          disabled={by === -1 ? at === 0 : at === count - 1}
          data-option-step={`${id}:${String(by)}`}
          onClick={() => {
            onStep(by);
          }}
          className="text-ink-tertiary hover:text-ink max-phone:size-touch"
        />
      ));

/** One option's line: its grip, its tone (a menu of the eight), its name, and its removal. */
const OptionLine = ({
  option,
  at,
  count,
  words,
  problem,
  usedBy,
  asking,
  dropOn,
  leads,
  onChange,
  onRemove,
  onAsk,
  onCancelAsk,
  onMove,
  onStep,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}: {
  readonly option: DraftOption;
  readonly at: number;
  readonly count: number;
  readonly words: OptionWords;
  /** What is wrong with its name, said under it; `null` when it is fine (or not yet shown). */
  readonly problem: string | null;
  /** How many items tick it: a removal asks first where any does (its values go with it). */
  readonly usedBy: number;
  readonly asking: boolean;
  readonly dropOn: boolean;
  /** Its name is the dialog's first field: the focus goes there as it opens, not to the colour before it. */
  readonly leads: boolean;
  readonly onChange: (next: DraftOption) => void;
  readonly onRemove: () => void;
  readonly onAsk: () => void;
  readonly onCancelAsk: () => void;
  readonly onMove: (by: -1 | 1) => void;
  /** Its move button pressed: the focus stays with that move. */
  readonly onStep: (by: -1 | 1) => void;
  readonly onDragStart: () => void;
  readonly onDragEnd: () => void;
  readonly onDragOver: () => void;
  readonly onDrop: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const errorId = useId();
  const shown = option.name.trim() === '' ? words.nameless(at + 1) : `“${option.name}”`;
  if (asking)
    return (
      <li className="flex items-center gap-2 rounded-md border-hairline border-table-divider bg-table-head py-1-5 pr-1-5 pl-3">
        <WorkGlyph name="alert" size="sm" className="shrink-0 text-pill-amber-ink" />
        <p role="alert" className="m-0 min-w-0 flex-1 text-control text-ink-secondary text-pretty">
          {words.used(option.name, usedBy)}
        </p>
        <WorkButton tier="ghost" height="small" press="grown" onClick={onCancelAsk}>
          {t('projects.fields.option.keep')}
        </WorkButton>
        <WorkButton tier="quiet" height="small" press="grown" glyph="trash" onClick={onRemove}>
          {words.confirmRemove}
        </WorkButton>
      </li>
    );
  return (
    <li
      onDragOver={(event) => {
        event.preventDefault();
        onDragOver();
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
      className="group/option relative flex flex-col"
    >
      {dropOn ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-0-5 -translate-y-1/2 rounded-pill bg-focus-ring mark-forced"
        />
      ) : null}
      {/* A phone’s line holds two buttons more where they are: what is between the targets goes to the name. */}
      <span
        className={cn('flex items-center gap-1', words.move !== undefined && 'max-phone:gap-0')}
      >
        <OptionGrip id={option.id} onDragStart={onDragStart} onDragEnd={onDragEnd} />
        <ToneMenu
          tone={option.tone}
          of={shown}
          onChoose={(tone) => {
            onChange({ ...option, tone });
          }}
        />
        <input
          value={option.name}
          maxLength={FIELD_NAME_MAX}
          data-option-input={option.id}
          data-first-focus={leads ? '' : undefined}
          placeholder={words.nameless(at + 1)}
          aria-label={words.row(at + 1, count)}
          aria-invalid={problem === null ? undefined : true}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          {...(problem === null ? {} : { 'aria-describedby': errorId })}
          onChange={(event) => {
            onChange({ ...option, name: event.target.value });
          }}
          onKeyDown={(event) => {
            if (!event.altKey || !MOVE_KEYS.has(event.key)) return;
            event.preventDefault();
            onMove(event.key === 'ArrowUp' ? -1 : 1);
          }}
          className={cn(
            compactFieldClasses,
            'h-control min-w-0 flex-1 px-2 text-control max-phone:h-touch',
          )}
        />
        <MoveButtons
          id={option.id}
          name={shown}
          at={at}
          count={count}
          words={words.move}
          onStep={onStep}
        />
        <WorkIconButton
          glyph="close"
          label={words.remove(shown)}
          onClick={usedBy > 0 ? onAsk : onRemove}
          className="text-ink-tertiary hover:text-ink max-phone:size-touch"
        />
      </span>
      {problem === null ? null : (
        <span
          id={errorId}
          role="alert"
          className="mt-1 ml-14 flex items-center gap-1 text-meta text-pill-red-ink"
        >
          <WorkGlyph name="alert" size="sm" />
          {problem}
        </span>
      )}
    </li>
  );
};

/** Gives the focus to what it is told to, once the options are next drawn. */
const useLanding = (
  optionsRef: React.RefObject<HTMLUListElement | null>,
  options: readonly DraftOption[],
): ((landing: Landing) => void) => {
  // What to give the focus to once a move or a removal is drawn: a moved row loses it in the page.
  const [landing, setLanding] = useState<Landing | null>(null);
  useEffect(() => {
    if (landing === null) return;
    setLanding(null);
    const { id, by } = landing;
    const found = (selector: string): HTMLElement | null =>
      optionsRef.current?.querySelector<HTMLElement>(selector) ?? null;
    if (by === undefined) {
      found(`[data-option-input="${id}"]`)?.focus();
      return;
    }
    // Moved to an end, the button pressed is off: the other one takes the focus.
    (
      found(`[data-option-step="${id}:${String(by)}"]:not([disabled])`) ??
      found(`[data-option-step="${id}:${String(-by)}"]`)
    )?.focus();
  }, [landing, options]);
  return setLanding;
};

export const FieldOptions = ({
  options,
  problems,
  tried,
  usage,
  words,
  most = FIELD_OPTIONS_MAX,
  leads = false,
  onChange,
  onEdited,
}: {
  readonly options: readonly DraftOption[];
  /** The refusal of each option, in their order. */
  readonly problems: readonly (OptionProblem | null)[];
  /** Whether a save was tried: an emptied name is said from then on. */
  readonly tried: boolean;
  /** How many items tick each option, by its id. */
  readonly usage: Readonly<Record<string, number>>;
  readonly words: OptionWords;
  /** How many there may be. */
  readonly most?: number;
  /** Whether nothing stands before them in their dialog: it opens on the first one's name. */
  readonly leads?: boolean;
  readonly onChange: (options: readonly DraftOption[]) => void;
  /** One was renamed or recoloured: what the last save was refused for may be put right. */
  readonly onEdited: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const optionsRef = useRef<HTMLUListElement>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const setFocusAfter = useLanding(optionsRef, options);

  const moveOption = (at: number, by: -1 | 1, button?: -1 | 1): void => {
    const option = options[at];
    const moved = movedOption(options, at, by);
    if (option === undefined || moved === options) return;
    onChange(moved);
    setFocusAfter({ id: option.id, ...(button === undefined ? {} : { by: button }) });
    setSaid(
      t('projects.fields.option.moved', {
        name: option.name.trim() === '' ? words.nameless(at + 1) : `“${option.name}”`,
        place: at + by + 1,
      }),
    );
  };
  const removeOption = (at: number): void => {
    const neighbour = options[at + 1] ?? options[at - 1];
    setAsking(null);
    onChange(options.filter((_, place) => place !== at));
    if (neighbour !== undefined) setFocusAfter({ id: neighbour.id });
  };

  return (
    <>
      <span className={cn(fieldLabelClasses, 'flex items-center justify-between')}>
        {words.title}
        <span className="text-meta font-normal text-ink-tertiary tabular-nums">
          {t('projects.fields.options.count', {
            used: options.length,
            max: most,
          })}
        </span>
      </span>
      <ul
        ref={optionsRef}
        className="m-0 flex list-none flex-col gap-1-5 p-0"
        aria-label={words.title}
      >
        {options.map((option, at) => {
          const problem = problems[at] ?? null;
          return (
            <OptionLine
              key={option.id}
              option={option}
              at={at}
              count={options.length}
              words={words}
              // A repeated name is said as it is typed; an emptied one once a save is tried.
              problem={
                problem !== null && (tried || problem !== 'empty')
                  ? problem === 'unfit'
                    ? t('projects.fields.option.problem.unfit')
                    : words[problem]
                  : null
              }
              usedBy={usage[option.id] ?? 0}
              asking={asking === option.id}
              dropOn={dropOn === option.id}
              leads={leads && at === 0}
              onMove={(by) => {
                moveOption(at, by);
              }}
              onStep={(by) => {
                moveOption(at, by, by);
              }}
              onAsk={() => {
                setAsking(option.id);
              }}
              onCancelAsk={() => {
                setAsking(null);
              }}
              onChange={(next) => {
                onChange(options.map((each) => (each.id === next.id ? next : each)));
                onEdited();
              }}
              onRemove={() => {
                removeOption(at);
              }}
              onDragStart={() => {
                setDragging(option.id);
              }}
              onDragEnd={() => {
                setDragging(null);
                setDropOn(null);
              }}
              onDragOver={() => {
                if (dragging !== null && dragging !== option.id) setDropOn(option.id);
              }}
              onDrop={() => {
                if (dragging !== null) onChange(placedOption(options, dragging, option.id));
                setDragging(null);
                setDropOn(null);
              }}
            />
          );
        })}
      </ul>
      <WorkButton
        tier="ghost"
        glyph="plus"
        className={cn(PRESS_AREA, 'mt-2 self-start')}
        disabled={options.length >= most}
        onClick={() => {
          const tone = STATUS_TONES[(options.length + 1) % STATUS_TONES.length] ?? 'neutral';
          const added = { id: messageId(systemClock.now()), name: '', tone };
          onChange([...options, added]);
          setFocusAfter({ id: added.id });
        }}
      >
        {words.add}
      </WorkButton>
      <p className="mt-2 mb-0 text-meta text-ink-tertiary">
        <span className="max-phone:hidden">{keysInWords(words.keys)} </span>
        {words.hint}
      </p>
      <VisuallyHidden role="status">{said}</VisuallyHidden>
    </>
  );
};
