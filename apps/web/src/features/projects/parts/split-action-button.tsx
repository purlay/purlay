/**
 * A split primary (buttons v1 §7): its main part runs the default option, its chevron opens a menu of all of them, and choosing
 * one runs it and makes it the default (`remembered-choice.ts` keeps it per person and place). The main part keeps its plus
 * (spec D6: a kind's glyph in a blue button, a check-square, reads as "done") and its words, so its name is the same whatever
 * the default; the default is said in its description and its tip, and drawn in the menu.
 *
 * One Tab stop (the brief of 2026-12-04): the two parts are a group, the Tab stop is the part last focused, and ArrowRight and
 * ArrowLeft move between them. ArrowDown, Enter or Space on the chevron, or Alt+ArrowDown on the main part, opens the menu; inside
 * it the arrows, Home and End, and a digit choose; Escape gives the focus back to the chevron. Each part draws its own ring.
 * With one option there is nothing to split: the caller draws a plain button.
 */
import { useId, useRef, useState } from 'react';
import type { ItemTemplateSummary } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Tooltip } from '../../../ui/tooltip';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { TemplatesScroll } from '../item-templates/templates-scroll';
import { underWords } from '../item-templates/template-words';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';
import { splitPartClasses } from './work-button';
import {
  WORK_MENU_OF_A_FILLING_GROUP,
  WorkMenu,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuGroup,
  WorkMenuSeparator,
} from './work-menu';

export interface SplitOption {
  readonly id: string;
  readonly label: string;
  readonly glyph: WorkGlyphName;
}

export interface SplitActionButtonProps {
  readonly options: readonly SplitOption[];
  /** The option the main part runs: one of `options`. */
  readonly defaultId: string;
  /** Runs an option: the default from the main part, any from the menu. */
  readonly onRun: (id: string) => void;
  /** Makes an option the default, once chosen in the menu. */
  readonly onChoose: (id: string) => void;
  /** The main part's words and name: "New item". */
  readonly label: string;
  /** The chevron's name, and the menu's: "Other kinds of item". */
  readonly moreLabel: string;
  /** What the main part makes now, said as its description: "Makes a Bug". */
  readonly describeDefault: (option: SplitOption) => string;
  /** The project's templates (D-516), under the options: one used makes an item once, and never becomes the default. */
  readonly templates: readonly ItemTemplateSummary[];
  readonly onTemplate: (id: string) => void;
  readonly className?: string;
}

const DIGIT = /^[1-9]$/;

/** The project's templates under the kinds: they scroll by themselves, so the kinds stay in sight however many there are. */
const SplitTemplates = ({
  templates,
  onChoose,
}: {
  readonly templates: readonly ItemTemplateSummary[];
  readonly onChoose: (templateId: string) => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (templates.length === 0) return null;
  return (
    <>
      <WorkMenuSeparator />
      <WorkMenuGroup fills label={t('projects.itemTemplates.group')}>
        <TemplatesScroll>
          {templates.map(({ id, name, itemsUnder }) => (
            <WorkMenuItem
              key={id}
              wraps
              glyph="template"
              trail={underWords(t, itemsUnder)}
              onSelect={() => {
                onChoose(id);
              }}
            >
              {name}
            </WorkMenuItem>
          ))}
        </TemplatesScroll>
      </WorkMenuGroup>
    </>
  );
};

export const SplitActionButton = ({
  options,
  defaultId,
  onRun,
  onChoose,
  label,
  moreLabel,
  describeDefault,
  templates,
  onTemplate,
  className,
}: SplitActionButtonProps): React.JSX.Element => {
  const [stop, setStop] = useState<'main' | 'more'>('main');
  const [open, setOpen] = useState(false);
  const main = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  // A choice, run once the menu has gone: what it opens (the add row's title) takes the focus then, which the menu would
  // otherwise keep while it closes and hand back to the chevron.
  const chosen = useRef<(() => void) | null>(null);
  const describedBy = useId();
  const current = options.find((option) => option.id === defaultId) ?? options[0];

  const choose = (option: SplitOption): void => {
    chosen.current = (): void => {
      onRun(option.id);
    };
    onChoose(option.id);
    setOpen(false);
  };

  return (
    <div
      role="group"
      aria-label={label}
      className={cn('group group/split isolate inline-flex shrink-0', className)}
    >
      <Tooltip
        look="slip"
        side="bottom"
        content={current === undefined ? label : describeDefault(current)}
      >
        <button
          ref={main}
          type="button"
          tabIndex={stop === 'main' ? 0 : -1}
          aria-describedby={describedBy}
          className={splitPartClasses('main')}
          onFocus={() => {
            setStop('main');
          }}
          onClick={() => {
            if (current !== undefined) onRun(current.id);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight') {
              event.preventDefault();
              more.current?.focus();
            } else if (event.key === 'ArrowDown' && event.altKey) {
              event.preventDefault();
              setOpen(true);
            }
          }}
        >
          <WorkGlyph name="plus" />
          {label}
        </button>
      </Tooltip>
      <VisuallyHidden id={describedBy}>
        {current === undefined ? '' : describeDefault(current)}
      </VisuallyHidden>
      <span
        aria-hidden="true"
        className="w-hair self-stretch bg-split-divider group-hover:invisible"
      />
      <WorkMenu
        className={WORK_MENU_OF_A_FILLING_GROUP}
        align="end"
        label={moreLabel}
        open={open}
        onOpenChange={setOpen}
        onCloseAutoFocus={(event) => {
          const run = chosen.current;
          if (run === null) return;
          chosen.current = null;
          event.preventDefault();
          // Here first: a window it opens gives the focus back to where it was, and this menu's items are gone.
          more.current?.focus();
          run();
        }}
        onKeyDown={(event) => {
          if (!DIGIT.test(event.key)) return;
          const option = options[Number(event.key) - 1];
          if (option === undefined) return;
          event.preventDefault();
          choose(option);
        }}
        trigger={
          <button
            ref={more}
            type="button"
            tabIndex={stop === 'more' ? 0 : -1}
            aria-label={moreLabel}
            className={splitPartClasses('more')}
            onFocus={() => {
              setStop('more');
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') {
                event.preventDefault();
                main.current?.focus();
              }
            }}
          >
            <WorkGlyph name="chevron" size="sm" />
          </button>
        }
      >
        <WorkMenuGroup label={moreLabel}>
          {options.map((option, index) => (
            <WorkMenuChoice
              key={option.id}
              checked={option.id === current?.id}
              shortcut={String(index + 1)}
              mark={<WorkGlyph name={option.glyph} className="text-ink-tertiary" />}
              onSelect={() => {
                choose(option);
              }}
            >
              {option.label}
            </WorkMenuChoice>
          ))}
        </WorkMenuGroup>
        <SplitTemplates
          templates={templates}
          onChoose={(id) => {
            chosen.current = (): void => {
              onTemplate(id);
            };
            setOpen(false);
          }}
        />
      </WorkMenu>
    </div>
  );
};
