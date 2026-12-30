/**
 * The item panel's shape while what it shows is read (UX §9, D-441): its frame, its head's line, the title, the property rows
 * and the description, each at the height it will have, bars where the words will be. Light on purpose (no editor, no menus):
 * the project's screen and the item's own address draw it before the panel's chunk or the item has come.
 */
import { useContext, useEffect, useId, useRef } from 'react';
import type { ProjectDetail } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { cn } from '../../../ui/cn';
import { LoadingStatus } from '../../../ui/skeleton';
import { NarrowPortContext, usePhone } from '../../shell/narrow';
import { SkeletonBar } from './work-states';

/** The panel's frame: beside the page on a desk, over it on a phone. */
export const PANEL_FRAME =
  'work-type absolute inset-y-0 right-0 z-overlay flex w-item-panel max-w-full flex-col border-edge-container bg-table-surface text-ink shadow-work-panel work-surface max-phone:w-full phone:border-l-hairline';

/** The panel's head: the item's trail and key on the left, its buttons on the right. */
export const PANEL_HEAD =
  'flex h-13 shrink-0 items-center gap-1 border-b-hairline border-table-divider pr-3 pl-6';

/**
 * An item's, which has six buttons, a finger's 44 each on a phone: there it starts and ends where the body does, its buttons side by
 * side, so that its key has room at 320.
 */
export const ITEM_PANEL_HEAD = cn(PANEL_HEAD, 'max-phone:gap-0 max-phone:pr-0 max-phone:pl-4');

/** The panel's body, which scrolls under the head. */
export const PANEL_BODY =
  'min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-8 max-phone:px-4 max-phone:pt-4';

/** A property row's label: a control's 32 at a desk, a finger's 44 on a phone (UX §13), waiting or read. */
export const PROP_LABEL_HEIGHT = 'h-8 max-phone:h-touch';

/** A property row's value, at least its label's height; a value that wraps grows the row. */
export const PROP_VALUE_HEIGHT = 'min-h-8 max-phone:min-h-touch';

/** One line of a text style's own height (the space holds it), a bar on it where the words begin. */
const Line = ({
  bar,
  className,
}: {
  readonly bar: string;
  readonly className?: string;
}): React.JSX.Element => (
  <span aria-hidden="true" className={cn('flex items-center', className)}>
    <SkeletonBar className={bar} />
    {'\u00a0'}
  </span>
);

/**
 * The description while the item's whole record is read: its heading, and the room its field takes when empty (the stand-in's
 * padding and its finger's height), so the sections under it stand where they will be (D-369). Read-only, the room of its one
 * line. A description longer than that still grows when it lands: its length is not known before.
 */
export const DescriptionWaiting = ({
  readOnly,
}: {
  readonly readOnly: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const id = useId();
  return (
    <section aria-labelledby={id} aria-busy="true" className="mt-8">
      <div className="mb-3 flex min-h-control items-center gap-2">
        <h3 id={id} className="m-0 text-row font-semibold text-ink">
          {t('projects.panel.description')}
        </h3>
      </div>
      <div data-description-waiting="" className={cn('text-prose', !readOnly && 'py-2')}>
        <div className={cn(!readOnly && 'min-h-touch')}>
          <Line bar="w-1/2" />
        </div>
      </div>
    </section>
  );
};

/** The property rows' values while they load, as wide as their words tend to be: status, assignee, dates, estimate, priority, labels, stage. */
const PROP_BARS = [
  'h-pill w-24 rounded-pill',
  'w-28',
  'w-16',
  'w-16',
  'w-12',
  'w-12',
  'w-24',
  'w-20',
] as const;

/**
 * The project's fields while the items that carry their definitions are read (#2179): the section's heading and a row for each,
 * as many as the project's answer counts, at the height a value of one line takes.
 */
const FieldsWaiting = ({ count }: { readonly count: number }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div data-fields-waiting="" aria-hidden="true" className="mt-6">
      <div className="text-row font-semibold text-ink">{t('projects.fields.panel.title')}</div>
      <div className="mt-2 flex flex-col gap-0-5 text-control">
        {Array.from({ length: count }, (_, at) => (
          <div key={String(at)} className="flex">
            <span
              className={cn(
                'flex w-props-label shrink-0 items-center max-phone:w-props-label-narrow',
                PROP_LABEL_HEIGHT,
              )}
            >
              <SkeletonBar className="w-20" />
            </span>
            <span className={cn('flex flex-1 items-center', PROP_VALUE_HEIGHT)}>
              <SkeletonBar className="w-16" />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

/** `PanelBodyWaiting`'s `fields` for a project: its counted fields, `null` until its answer has come. */
export const fieldRoomOf = (
  project: Pick<ProjectDetail, 'fieldCount'> | undefined,
): number | null => (project === undefined ? null : (project.fieldCount ?? 0));

/** The panel's body while its item is read: the title's line, the property rows, the project's fields, the description. */
export const PanelBodyWaiting = ({
  readOnly = false,
  fields,
}: {
  readonly readOnly?: boolean;
  /**
   * How many fields the project has; `null` until its answer has come, when what stands under the properties is not drawn:
   * drawn before the count, the description would move once the count was known.
   */
  readonly fields: number | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <LoadingStatus label={t('projects.opened.loading')}>
        <Line bar="h-4 w-3/5" className={cn('text-panel-title', !readOnly && 'py-0-5')} />
        <div aria-hidden="true" className="mt-4 flex flex-col gap-0-5 text-control">
          {PROP_BARS.map((bar, at) => (
            <div key={String(at)} className="flex">
              <span
                className={cn(
                  'flex w-props-label shrink-0 items-center max-phone:w-props-label-narrow',
                  PROP_LABEL_HEIGHT,
                )}
              >
                <SkeletonBar className="w-20" />
              </span>
              <span className={cn('flex flex-1 items-center', PROP_VALUE_HEIGHT)}>
                <SkeletonBar className={bar} />
              </span>
            </div>
          ))}
        </div>
      </LoadingStatus>
      {fields === null || fields === 0 ? null : <FieldsWaiting count={fields} />}
      {/* Beside the status, not in it: its heading is the section's own, not words the status says. */}
      {fields === null ? null : <DescriptionWaiting readOnly={readOnly} />}
    </>
  );
};

/**
 * The whole panel while it waits: where the item's own address and a project arriving with `?item=` show it from the start. On
 * a phone it covers the page, as the panel does: a dialog that holds the keyboard, so nothing it covers takes the focus
 * (WCAG 2.4.11) until the panel lands and takes it in its turn. Escape leaves it as the panel's Close would, so a read that
 * hangs never holds the keyboard (2.1.2).
 */
export const PanelWaiting = ({
  onClose,
  fields = null,
}: {
  /** What the panel's Close does where it waits: back to the project, or out of an item route. */
  readonly onClose: () => void;
  /** `PanelBodyWaiting`'s; `null` before the project is known. */
  readonly fields?: number | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  const phone = usePhone(useContext(NarrowPortContext));
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (phone) focusOnArrival(frame.current);
  }, [phone]);
  return (
    <div
      ref={frame}
      aria-busy="true"
      data-item-panel-waiting=""
      {...(phone
        ? {
            role: 'dialog',
            'aria-modal': true,
            'aria-label': t('projects.opened.loading'),
            tabIndex: -1,
            onKeyDown: (event: React.KeyboardEvent): void => {
              // Nothing in it to stop on yet, and nothing under it to reach.
              if (event.key === 'Tab') event.preventDefault();
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                onClose();
              }
            },
          }
        : {})}
      className={cn(PANEL_FRAME, 'outline-none')}
    >
      <div className={ITEM_PANEL_HEAD}>
        <SkeletonBar className="w-16" />
      </div>
      <div className={PANEL_BODY}>
        <PanelBodyWaiting fields={fields} />
      </div>
    </div>
  );
};
