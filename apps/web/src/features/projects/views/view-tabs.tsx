/**
 * The switch between the views of a list of items (`item-views.ts`): an ARIA tablist whose choice is in the address, the
 * arrows, Home and End moving between the tabs as a tablist's do, and the chosen view drawn in its panel, loaded the first
 * time it is chosen. What the list is waiting for, or that it is empty or failed, is drawn in the panel in place of the view.
 */
import { isValidElement, Suspense, useId, useRef } from 'react';
import { Icon } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { ListSkeleton } from '../../../ui/list-column';
import { preloadable, type Preloadable } from '../parts/preloadable';
import type { ItemView, ItemViewProps } from './item-views';

// One component per view, made once: a new one on each draw would load and mount the view again.
const loaded = new Map<object, unknown>();
const preloadableOf = <Props extends object>(view: ItemView<Props>): Preloadable<Props> => {
  const known = loaded.get(view);
  if (known !== undefined) return known as Preloadable<Props>;
  const made = preloadable(view.load);
  loaded.set(view, made);
  return made;
};
/** The view's component, loaded the first time it is drawn, or drawn at once if `preloadView` fetched it (D-369). */
export const componentOf = <Props extends object = ItemViewProps>(
  view: ItemView<Props>,
): React.ComponentType<Props> => preloadableOf(view).Component;
/** Fetches a view's chunk before it is chosen: a screen calls it when idle. */
export const preloadView = <Props extends object>(view: ItemView<Props>): Promise<unknown> =>
  preloadableOf(view).preload();

interface ViewSwitchProps<Props extends object> {
  readonly views: readonly ItemView<Props>[];
  readonly current: ItemView<Props>;
  readonly onChoose: (view: ItemView<Props>) => void;
  /** What the tabs choose between, for a screen reader. */
  readonly label: string;
  /** Beside the tabs, at the end of their row: the list's filter. */
  readonly aside?: React.ReactNode;
  /** The view's props, or what stands in its place while the list is not there to draw. */
  readonly content: NoInfer<Props> | React.ReactNode;
  /** The view fills the height left to it (a project's, whose views scroll inside themselves), rather than the page's flow. */
  readonly fill?: boolean;
}

/** A view's props are a plain object with its items: anything else is what stands in the view's place. */
const isViewProps = <Props extends object>(content: Props | React.ReactNode): content is Props =>
  typeof content === 'object' &&
  content !== null &&
  !isValidElement(content) &&
  !Array.isArray(content) &&
  'items' in content;

export const ViewSwitch = <Props extends object = ItemViewProps>({
  views,
  current,
  onChoose,
  label,
  aside,
  content,
  fill = false,
}: ViewSwitchProps<Props>): React.JSX.Element => {
  const { t } = useI18n();
  const base = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const go = (to: number): void => {
    const view = views[to];
    if (view === undefined) return;
    onChoose(view);
    tabs.current[to]?.focus();
  };
  const View = componentOf<Props>(current);
  return (
    <div className={cn('flex flex-col gap-3', fill && 'min-h-0 flex-1')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* A segmented switch: the chosen view raised on a sunk track, as a list's filter is. */}
        <div
          role="tablist"
          aria-label={label}
          className="flex items-center gap-1 rounded-xl bg-surface-200 p-1"
        >
          {views.map((view, index) => {
            const selected = view.id === current.id;
            return (
              <button
                key={view.id}
                ref={(element) => {
                  tabs.current[index] = element;
                }}
                type="button"
                role="tab"
                id={`${base}-tab-${view.id}`}
                aria-selected={selected}
                aria-controls={`${base}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => {
                  onChoose(view);
                }}
                onKeyDown={(event) => {
                  const to =
                    event.key === 'ArrowRight'
                      ? (index + 1) % views.length
                      : event.key === 'ArrowLeft'
                        ? (index - 1 + views.length) % views.length
                        : event.key === 'Home'
                          ? 0
                          : event.key === 'End'
                            ? views.length - 1
                            : null;
                  if (to === null) return;
                  event.preventDefault();
                  go(to);
                }}
                className={cn(
                  'inline-flex h-control items-center gap-1 rounded-md px-3 text-label transition-colors duration-feedback ease-standard max-narrow:h-touch',
                  selected
                    ? 'bg-table-surface text-ink shadow-card'
                    : 'text-ink-muted hover:text-ink',
                )}
              >
                <Icon name={view.glyph} size="sm" />
                {t(view.label)}
              </button>
            );
          })}
        </div>
        {/* On a narrow window the filter takes a line of its own, as wide as the column, rather than squeezing its words. */}
        {aside === undefined ? null : <div className="max-narrow:w-full">{aside}</div>}
      </div>
      <div
        role="tabpanel"
        id={`${base}-panel`}
        aria-labelledby={`${base}-tab-${current.id}`}
        className={fill ? 'flex min-h-0 flex-1 flex-col' : undefined}
      >
        {isViewProps<Props>(content) ? (
          <Suspense fallback={<ListSkeleton label={t('projects.items.loading')} />}>
            <View {...content} />
          </Suspense>
        ) : (
          content
        )}
      </div>
    </div>
  );
};
