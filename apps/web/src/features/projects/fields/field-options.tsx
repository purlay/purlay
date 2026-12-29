/**
 * A choice's options in the field dialog (D-457): each one's name, tone, place and removal. One an item ticks asks before it is
 * taken out, for its values go with it; a moved one is said, and the focus follows it.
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

const optionWords = (t: Translate, problem: OptionProblem): string =>
  problem === 'empty'
    ? t('projects.fields.option.problem.empty')
    : problem === 'repeated'
      ? t('projects.fields.option.problem.repeated')
      : t('projects.fields.option.problem.unfit');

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
          aria-label={t('projects.fields.option.colour', { tone: t(TONE_WORD[chosen]) })}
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

/** One option's line: its grip, its tone (a menu of the eight), its name, and its removal. */
const OptionLine = ({
  option,
  at,
  count,
  problem,
  usedBy,
  asking,
  dropOn,
  onChange,
  onRemove,
  onAsk,
  onCancelAsk,
  onMove,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}: {
  readonly option: DraftOption;
  readonly at: number;
  readonly count: number;
  /** What is wrong with its name, said under it; `null` when it is fine (or not yet shown). */
  readonly problem: string | null;
  /** How many items tick it: a removal asks first where any does (its values go with it). */
  readonly usedBy: number;
  readonly asking: boolean;
  readonly dropOn: boolean;
  readonly onChange: (next: DraftOption) => void;
  readonly onRemove: () => void;
  readonly onAsk: () => void;
  readonly onCancelAsk: () => void;
  readonly onMove: (by: -1 | 1) => void;
  readonly onDragStart: () => void;
  readonly onDragEnd: () => void;
  readonly onDragOver: () => void;
  readonly onDrop: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const errorId = useId();
  const shown =
    option.name.trim() === ''
      ? t('projects.fields.option.nameless', { at: at + 1 })
      : `“${option.name}”`;
  if (asking)
    return (
      <li className="flex items-center gap-2 rounded-md border-hairline border-table-divider bg-table-head py-1-5 pr-1-5 pl-3">
        <WorkGlyph name="alert" size="sm" className="shrink-0 text-pill-amber-ink" />
        <p role="alert" className="m-0 min-w-0 flex-1 text-control text-ink-secondary text-pretty">
          {t('projects.fields.option.used', { name: option.name, count: usedBy })}
        </p>
        <WorkButton tier="ghost" height="small" press="grown" onClick={onCancelAsk}>
          {t('projects.fields.option.keep')}
        </WorkButton>
        <WorkButton tier="quiet" height="small" press="grown" glyph="trash" onClick={onRemove}>
          {t('projects.fields.option.confirmRemove')}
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
      <span className="flex items-center gap-1">
        <span
          aria-hidden="true"
          // Only the grip drags, so the name beside it can be selected with the mouse; the row is the picture of what is carried.
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', option.id);
            const row = event.currentTarget.closest('li');
            if (row !== null) event.dataTransfer.setDragImage(row, 0, 0);
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          className="grid w-4 shrink-0 cursor-grab place-items-center text-ink-tertiary transition-colors duration-hover ease-standard group-hover/option:text-ink-secondary"
        >
          <WorkGlyph name="grip" size="sm" />
        </span>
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
          placeholder={t('projects.fields.option.placeholder', { at: at + 1 })}
          aria-label={t('projects.fields.option.label', { at: at + 1, count })}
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
        <WorkIconButton
          glyph="close"
          label={t('projects.fields.option.remove', { name: shown })}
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

export const FieldOptions = ({
  options,
  problems,
  tried,
  usage,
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
  // The option input to give the focus to once a move or a removal is drawn: a moved row loses it in the page.
  const [focusAfter, setFocusAfter] = useState<string | null>(null);
  useEffect(() => {
    if (focusAfter === null) return;
    setFocusAfter(null);
    optionsRef.current?.querySelector<HTMLElement>(`[data-option-input="${focusAfter}"]`)?.focus();
  }, [focusAfter, options]);

  const moveOption = (at: number, by: -1 | 1): void => {
    const option = options[at];
    const moved = movedOption(options, at, by);
    if (option === undefined || moved === options) return;
    onChange(moved);
    setFocusAfter(option.id);
    setSaid(
      t('projects.fields.option.moved', {
        name:
          option.name.trim() === ''
            ? t('projects.fields.option.nameless', { at: at + 1 })
            : `“${option.name}”`,
        place: at + by + 1,
      }),
    );
  };
  const removeOption = (at: number): void => {
    const neighbour = options[at + 1] ?? options[at - 1];
    setAsking(null);
    onChange(options.filter((_, place) => place !== at));
    if (neighbour !== undefined) setFocusAfter(neighbour.id);
  };

  return (
    <>
      <span className={cn(fieldLabelClasses, 'flex items-center justify-between')}>
        {t('projects.fields.options.title')}
        <span className="text-meta font-normal text-ink-tertiary tabular-nums">
          {t('projects.fields.options.count', {
            used: options.length,
            max: FIELD_OPTIONS_MAX,
          })}
        </span>
      </span>
      <ul
        ref={optionsRef}
        className="m-0 flex list-none flex-col gap-1-5 p-0"
        aria-label={t('projects.fields.options.title')}
      >
        {options.map((option, at) => {
          const problem = problems[at] ?? null;
          return (
            <OptionLine
              key={option.id}
              option={option}
              at={at}
              count={options.length}
              // A repeated name is said as it is typed; an emptied one once a save is tried.
              problem={
                problem !== null && (tried || problem !== 'empty') ? optionWords(t, problem) : null
              }
              usedBy={usage[option.id] ?? 0}
              asking={asking === option.id}
              dropOn={dropOn === option.id}
              onMove={(by) => {
                moveOption(at, by);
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
        className="mt-2 self-start"
        disabled={options.length >= FIELD_OPTIONS_MAX}
        onClick={() => {
          const tone = STATUS_TONES[(options.length + 1) % STATUS_TONES.length] ?? 'neutral';
          const added = { id: messageId(systemClock.now()), name: '', tone };
          onChange([...options, added]);
          setFocusAfter(added.id);
        }}
      >
        {t('projects.fields.options.add')}
      </WorkButton>
      <p className="mt-2 mb-0 text-meta text-ink-tertiary">{t('projects.fields.options.hint')}</p>
      <VisuallyHidden role="status">{said}</VisuallyHidden>
    </>
  );
};
