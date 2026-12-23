/**
 * A list page's parts (the inbox's kinds, Saved's shelves): words with their glyph on one line, the chosen one underlined, as a
 * project's views and Ideas' are, over the part itself. What narrows a part (Unread) is a filter, `aside`: at the line's right
 * end while both fit, else on a line of its own under it. On a phone a row too long slides, no word cut short, and the glyphs
 * give their room to the words, so the next tab shows at the edge.
 *
 * One stop of Tab; ← → Home and End choose the tab they reach, as the channel details' tabs do.
 */
import { useId, useLayoutEffect, useRef } from 'react';
import { Icon } from '../components/icon';
import { cn } from './cn';
import type { ListFilterProps } from './list-column';
import { KEEPS_FOCUS } from './main';
import { SlideTrack } from './slide-track';
import { slideFocusIntoView, useSlidingStrip } from './sliding-strip';

/**
 * The tabs that had the focus when their choice changed (a key, a press, Back), until the chosen one is drawn and takes it. Kept
 * outside: a page whose address changes with its tab may be drawn anew (Shared), and the focus went with the old tabs.
 */
let held: string | null = null;

/** Where a key on the tab at `at` leads, of `count`; null for a key that is not the tabs'. */
const tabReached = (key: string, at: number, count: number): number | null => {
  switch (key) {
    case 'ArrowRight':
      return (at + 1) % count;
    case 'ArrowLeft':
      return (at - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
};

export const PageTabs = <V extends string>({
  label,
  value,
  choices,
  onChange,
  aside,
  children,
}: ListFilterProps<V> & {
  readonly aside?: React.ReactNode;
  /** The chosen part. */
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const base = useId();
  const strip = useRef<HTMLDivElement>(null);
  const edges = useSlidingStrip(
    strip,
    '[aria-selected="true"]',
    `${value} ${choices.map((choice) => choice.label).join()}`,
  );
  const choose = (next: V): void => {
    if (next === value) return;
    held = label;
    onChange(next);
  };
  useLayoutEffect(() => {
    const tabs = strip.current;
    // Focus that went elsewhere since is not taken back.
    const nowhere =
      document.activeElement === document.body || document.activeElement?.isConnected !== true;
    if (tabs?.contains(document.activeElement) === true || (held === label && nowhere))
      tabs?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
    held = null;
    return (): void => {
      if (held !== null || tabs?.contains(document.activeElement) !== true) return;
      // For the tabs drawn in this one's place at once, never for a page opened later.
      held = label;
      queueMicrotask(() => {
        held = null;
      });
    };
  }, [label, value]);
  return (
    <>
      <div className="flex flex-wrap items-end gap-y-4">
        {/* The line is the holder's: the strip fades at its edges, and the line does not. */}
        <div className="min-w-0 flex-auto border-b-hairline border-edge-container max-phone:-mx-4">
          <SlideTrack
            memory={`page-tabs:${label}`}
            mark="underline"
            trackRef={strip}
            onScroll={edges}
            onFocus={slideFocusIntoView}
            onKeyDown={(event) => {
              const at = choices.findIndex((choice) => choice.value === value);
              const next = choices[tabReached(event.key, at, choices.length) ?? -1];
              if (next === undefined) return;
              event.preventDefault();
              choose(next.value);
            }}
            role="tablist"
            aria-label={label}
            className="-mb-hair flex gap-5 max-phone:overflow-x-auto max-phone:page-strip max-phone:px-4"
          >
            {choices.map((choice) => {
              const chosen = choice.value === value;
              return (
                <button
                  key={choice.value}
                  type="button"
                  role="tab"
                  {...{ [KEEPS_FOCUS]: '' }}
                  id={`${base}-${choice.value}`}
                  aria-selected={chosen}
                  aria-controls={`${base}-part`}
                  tabIndex={chosen ? 0 : -1}
                  onClick={() => {
                    choose(choice.value);
                  }}
                  className={cn(
                    // A word shorter than a finger is pressed as wide as one, into the gaps beside it.
                    'relative inline-flex h-view-tab shrink-0 items-center gap-1-5 rounded-sm text-control whitespace-nowrap transition-colors duration-hover ease-standard after:absolute after:top-1/2 after:left-1/2 after:h-full after:w-full after:-translate-1/2 focus-visible:-outline-offset-focus max-narrow:h-touch max-narrow:after:min-w-touch',
                    chosen ? 'font-medium text-ink' : 'text-ink-secondary hover:text-ink',
                  )}
                >
                  {choice.glyph !== undefined && (
                    <span
                      className={cn(
                        'inline-flex max-phone:hidden',
                        chosen ? 'text-accent-text' : 'text-ink-tertiary',
                      )}
                    >
                      <Icon name={choice.glyph} size="sm" />
                    </span>
                  )}
                  {choice.label}
                </button>
              );
            })}
          </SlideTrack>
        </div>
        {aside !== undefined && <div className="max-narrow:w-full narrow:pl-5">{aside}</div>}
      </div>
      <div
        role="tabpanel"
        id={`${base}-part`}
        aria-labelledby={`${base}-${value}`}
        className="flex flex-col gap-6"
      >
        {children}
      </div>
    </>
  );
};
