/**
 * The context header and its switcher (left menu v1 §2–§3): the open thing's name, mark, key and state, a button that opens a
 * find over the module's things anchored under it. The switcher is a combobox: focus stays in its field, ↑ ↓ move the active
 * option (`aria-activedescendant`, drawn with the inset ring), Enter chooses, Escape or Tab closes and focus is back on the
 * header. The find folds case, marks and Turkish's dotted and dotless i (`foldName`). Choosing keeps the page (List stays List).
 */
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useId, useMemo, useState } from 'react';
import { NavGlyph } from '../../components/drawn-glyphs';
import { useI18n } from '../../i18n/i18n-provider';
import {
  findOptions,
  walk,
  isWalkKey,
  type NavContext,
  type NavHeader,
  type NavOption,
} from '../../modules/navigation';
import { cn } from '../../ui/cn';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { VisuallyHidden } from '../../ui/visually-hidden';

const TONE: Readonly<Record<'late' | 'risk' | 'on' | 'quiet', string>> = {
  late: 'font-medium text-pill-red-ink',
  risk: 'font-medium text-pill-amber-ink',
  on: 'font-medium text-pill-green-ink',
  quiet: '',
};

/** The header's face: the mark in the icon column, the name on two lines at most, then the key, the state and one fact. */
const HeaderFace = ({
  header,
}: {
  readonly header: Extract<NavHeader, { kind: 'ready' }>;
}): React.JSX.Element => (
  <>
    <span data-nav-words className="mt-0-5 inline-grid size-4 shrink-0 place-items-center">
      {header.mark}
    </span>
    <span className="flex min-w-0 flex-1 flex-col">
      <span data-nav-words className="line-clamp-2 text-row font-semibold break-words">
        {header.name}
      </span>
      <span
        data-nav-meta
        className="mt-0-5 flex min-w-0 flex-wrap items-center gap-x-1-5 text-fine text-nav-ink-muted"
      >
        {header.key === '' ? null : <span className="shrink-0 font-semibold">{header.key}</span>}
        {header.status === undefined ? null : (
          <span className={cn('shrink-0', TONE[header.status.tone])}>{header.status.words}</span>
        )}
        {header.meta === undefined ? null : (
          <span className="whitespace-nowrap">{header.meta}</span>
        )}
      </span>
    </span>
  </>
);

export const ContextHeader = ({
  context,
  header,
  value,
  options,
  open,
  onOpenChange,
  onChoose,
  onReach,
}: {
  readonly context: NavContext;
  readonly header: NavHeader | null;
  /** The open thing's id: its option is checked. */
  readonly value: string;
  readonly options: readonly NavOption[] | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onChoose: (option: NavOption) => void;
  /** The active choice changed: what opening it reads may be asked for ahead. */
  readonly onReach?: (id: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (header === null || header.kind === 'loading') {
    return (
      <LoadingStatus label={t('common.loading')} className="flex flex-col gap-2 px-2-5 py-2">
        <Skeleton />
        <Skeleton />
      </LoadingStatus>
    );
  }
  if (header.kind === 'failed') {
    return (
      <div role="alert" className="flex flex-col items-start gap-1 px-2-5 py-2">
        <p className="text-fine text-nav-ink-muted">{header.words}</p>
        <button
          type="button"
          data-rove="retry"
          data-ring-on
          onClick={header.retry}
          className="press-icon inline-flex h-small items-center rounded-md px-2 text-control font-medium text-nav-ink hover:bg-nav-hover"
        >
          {t('common.retry')}
        </button>
      </div>
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>
        <button
          type="button"
          data-rove="header"
          data-nav-header
          className="relative mt-0-5 flex w-full items-start gap-2-5 rounded-lg bg-nav-surface py-2 pr-1-5 pl-2-5 text-left text-nav-ink transition-colors duration-hover ease-standard hover:bg-nav-hover aria-expanded:bg-nav-hover"
        >
          <HeaderFace header={header} />
          {/* Said after what is seen, so the name a voice control hears is the one on the screen. */}
          <VisuallyHidden>{`, ${t(context.switcher.label)}`}</VisuallyHidden>
          <NavGlyph name="selector" className="mt-0-5 text-nav-ink-muted" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label={t(context.switcher.label)}
          className="work-type work-surface z-popover flex w-switcher flex-col rounded-xl bg-table-surface p-1-5 text-ink shadow-float-edge data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in"
        >
          <Switcher
            context={context}
            value={value}
            options={options}
            {...(onReach === undefined ? {} : { onReach })}
            onChoose={(option) => {
              onOpenChange(false);
              onChoose(option);
            }}
            onClose={() => {
              onOpenChange(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

const Switcher = ({
  context,
  value,
  options,
  onChoose,
  onReach,
  onClose,
}: {
  readonly context: NavContext;
  readonly value: string;
  readonly options: readonly NavOption[] | null;
  readonly onChoose: (option: NavOption) => void;
  readonly onReach?: (id: string) => void;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const listId = useId();
  const [query, setQuery] = useState('');
  // Until the person moves it or types, the active option is the checked one: the switcher opens where they are.
  const [active, setActive] = useState<number | null>(null);
  const shown = useMemo(() => findOptions(options ?? [], query), [options, query]);
  const at = Math.min(
    active ??
      Math.max(
        0,
        shown.findIndex((option) => option.id === value),
      ),
    Math.max(0, shown.length - 1),
  );
  const optionId = (index: number): string => `${listId}-${String(index)}`;
  const reached = shown[at]?.id;
  useEffect(() => {
    if (reached !== undefined) onReach?.(reached);
  }, [reached, onReach]);
  // A long list opens scrolled to the checked option.
  const opening = active === null && options !== null;
  useEffect(() => {
    if (opening)
      document.getElementById(`${listId}-${String(at)}`)?.scrollIntoView({ block: 'nearest' });
  }, [opening, listId, at]);
  return (
    <>
      <label className="relative flex items-center">
        <VisuallyHidden>{t(context.switcher.find)}</VisuallyHidden>
        <NavGlyph
          name="search"
          className="pointer-events-none absolute left-2-5 text-ink-tertiary"
        />
        <input
          type="text"
          role="combobox"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          aria-expanded={shown.length > 0}
          {...(options !== null && shown.length > 0 ? { 'aria-controls': listId } : {})}
          aria-autocomplete="list"
          {...(shown.length === 0 ? {} : { 'aria-activedescendant': optionId(at) })}
          placeholder={t(context.switcher.find)}
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (isWalkKey(event.key) && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
              event.preventDefault();
              setActive(walk(event.key, at, shown.length));
              document.getElementById(optionId(walk(event.key, at, shown.length)))?.scrollIntoView({
                block: 'nearest',
              });
              return;
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              const chosen = shown[at];
              if (chosen !== undefined) onChoose(chosen);
              return;
            }
            if (event.key === 'Escape') {
              // The switcher's own Escape: the drawer around it stays open.
              event.preventDefault();
              event.stopPropagation();
              onClose();
              return;
            }
            if (event.key === 'Tab') onClose();
          }}
          className="h-control w-full rounded-md border-hairline border-table-border bg-field pr-2-5 pl-8 text-control text-ink outline-none placeholder:text-ink-tertiary focus:border-accent focus:shadow-field-focus"
        />
      </label>
      {options === null ? (
        <LoadingStatus label={t('common.loading')} className="flex flex-col gap-2 px-2-5 py-3">
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      ) : shown.length === 0 ? (
        <p role="status" className="px-2-5 py-3-5 text-control text-ink-tertiary">
          {t(context.switcher.noMatch)}
        </p>
      ) : (
        <ul
          id={listId}
          role="listbox"
          aria-label={t(context.switcher.label)}
          className="mt-1-5 max-h-palette-list overflow-auto"
        >
          {shown.map((option, index) => {
            const chosen = option.id === value;
            return (
              // The field keeps focus and says which option is active; a pointer chooses one directly.
              <li
                key={option.id}
                id={optionId(index)}
                role="option"
                aria-selected={chosen}
                onPointerMove={() => {
                  setActive(index);
                }}
                onClick={() => {
                  onChoose(option);
                }}
                className={cn(
                  'flex h-switcher-option cursor-pointer items-center gap-2-5 rounded-md px-2-5 text-control text-ink',
                  index === at &&
                    'bg-table-hover outline-focus outline-focus-ring -outline-offset-focus',
                )}
              >
                <span className="inline-grid size-4 place-items-center">{option.mark}</span>
                <span className={cn('min-w-0 flex-1 truncate', chosen && 'font-semibold')}>
                  {option.name}
                </span>
                {option.key === '' ? null : (
                  <span className="text-fine-loose font-medium text-ink-tertiary tabular-nums">
                    {option.key}
                  </span>
                )}
                {chosen ? <NavGlyph name="check" className="text-accent-text" /> : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
};
