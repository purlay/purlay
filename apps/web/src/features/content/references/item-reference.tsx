/**
 * A reference to a work item in a text (D-391, the approved design 2026-12-10): a chip drawn live for this reader from the
 * one resolve of the screen, never from the body, which holds only the id and the label its author typed.
 *
 * - **Resolved:** the status's mark (the Board's glyph, in the status's tone, so colour is never the only cue), the key in
 *   mono, the title cut at its width; a link to the item's panel. Its name says the status: "WEB-12, Fix login, In progress".
 *   A pointer resting on it or keyboard focus shows the hover card (`reference-card.tsx`).
 * - **An archived project's item** is neutral, its title struck, and still opens.
 * - **Unavailable:** one neutral chip with the author's label for every id the reader may not see; no link, no card, nothing
 *   of the item (deleted and private look alike, the owner's decision).
 * - **Loading:** the label at once, a placeholder for the title.
 * - **No chip** outside a workspace, where projects is not run, where its resolve is closed to this reader, or when the resolve
 *   failed: the label, as an excerpt or a notification shows it.
 *
 * The label is the author's, so it is drawn without the bidirectional controls that could reorder it, and only where the
 * item's own key is not known.
 *
 * **Being written** (D-393), in the formatted editor: the same chip, drawn live, as no link and with no card, since a press
 * there places the caret; the editor keeps it one unit.
 */
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReferencedItem, StatusTone } from '@purlay/types';
import { Icon } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { handledByBrowser, useRoute } from '../../../router/router-provider';
import { cn } from '../../../ui/cn';
import { StatusGlyph, type StatusShape } from '../../../ui/status-glyph';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useRunsIfAny } from '../../session/session';
import { useWorkspaceIfAny } from '../../shell/workspace';
import { ReferenceCardLayer } from './reference-card';
import { itemAddress, lookOf, statusWords } from './reference-look';
import { useReferencedItem } from './use-referenced-item';

/** Bidirectional controls (U+202A–202E, U+2066–2069): in an author's label they could reorder what is drawn. */
const BIDI_CONTROLS = /[‪-‮⁦-⁩]/g;

/** The tone's classes, spelled whole so the stylesheet has each: the fill, its edge, the edge under a pointer, the ink. */
const TONE: Readonly<
  Record<
    StatusTone,
    { readonly fill: string; readonly ink: string; readonly hover: string; readonly tick: string }
  >
> = {
  neutral: {
    fill: 'bg-pill-neutral-bg inset-ring-pill-neutral-edge',
    hover: 'hover:inset-ring-pill-neutral-ink',
    ink: 'text-pill-neutral-ink',
    tick: 'stroke-pill-neutral-bg',
  },
  blue: {
    fill: 'bg-pill-blue-bg inset-ring-pill-blue-edge',
    hover: 'hover:inset-ring-pill-blue-ink',
    ink: 'text-pill-blue-ink',
    tick: 'stroke-pill-blue-bg',
  },
  violet: {
    fill: 'bg-pill-violet-bg inset-ring-pill-violet-edge',
    hover: 'hover:inset-ring-pill-violet-ink',
    ink: 'text-pill-violet-ink',
    tick: 'stroke-pill-violet-bg',
  },
  green: {
    fill: 'bg-pill-green-bg inset-ring-pill-green-edge',
    hover: 'hover:inset-ring-pill-green-ink',
    ink: 'text-pill-green-ink',
    tick: 'stroke-pill-green-bg',
  },
  amber: {
    fill: 'bg-pill-amber-bg inset-ring-pill-amber-edge',
    hover: 'hover:inset-ring-pill-amber-ink',
    ink: 'text-pill-amber-ink',
    tick: 'stroke-pill-amber-bg',
  },
  red: {
    fill: 'bg-pill-red-bg inset-ring-pill-red-edge',
    hover: 'hover:inset-ring-pill-red-ink',
    ink: 'text-pill-red-ink',
    tick: 'stroke-pill-red-bg',
  },
  teal: {
    fill: 'bg-pill-teal-bg inset-ring-pill-teal-edge',
    hover: 'hover:inset-ring-pill-teal-ink',
    ink: 'text-pill-teal-ink',
    tick: 'stroke-pill-teal-bg',
  },
  pink: {
    fill: 'bg-pill-pink-bg inset-ring-pill-pink-edge',
    hover: 'hover:inset-ring-pill-pink-ink',
    ink: 'text-pill-pink-ink',
    tick: 'stroke-pill-pink-bg',
  },
};

/** 20px in the 24px line of a message, squared like a key so it never reads as a status pill; one unit that never wraps. */
const CHIP =
  'inline-flex h-pill-sm max-w-full items-baseline gap-1 whitespace-nowrap rounded-sm pr-2 pl-1 align-baseline text-label font-normal text-ink no-underline inset-ring';
const KEY = 'shrink-0 font-mono text-caption font-medium';
const TITLE = 'min-w-0 max-w-ref-title-max truncate';

/** The status's mark, settling in when the status changes under the reader and never on the first draw. */
const Mark = ({
  shape,
  ink,
  tick,
}: {
  readonly shape: StatusShape;
  readonly ink: string;
  readonly tick: string;
}): React.JSX.Element => {
  const first = useRef(shape);
  const [changed, setChanged] = useState(false);
  useLayoutEffect(() => {
    if (shape !== first.current) setChanged(true);
  }, [shape]);
  return (
    <span key={shape} className={cn('inline-flex self-center', changed && 'animate-mark-settle')}>
      <StatusGlyph shape={shape} className={ink} tick={tick} />
    </span>
  );
};

const ItemChip = ({
  item,
  slug,
  workspaceId,
  tabIndex,
}: {
  readonly item: ReferencedItem;
  readonly slug: string;
  readonly workspaceId: string;
  readonly tabIndex: number | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { navigate } = useRoute();
  const cardId = useId();
  const look = lookOf(item);
  const tone = item.archived ? TONE.neutral : TONE[look.tone];
  const href = itemAddress(slug, item);
  // What is drawn, then the status: "WEB-12, Fix login, In progress".
  const name = [
    item.key,
    item.title,
    statusWords(item, t),
    item.archived ? t('reference.archived') : null,
  ]
    .filter((part): part is string => part !== null)
    .join(', ');
  return (
    <ReferenceCardLayer item={item} href={href} cardId={cardId} workspaceId={workspaceId}>
      {(trigger) => (
        <a
          {...trigger}
          href={href}
          aria-label={name}
          data-item-reference="item"
          data-glyph={item.archived ? undefined : look.shape}
          // The ring on the chip itself, 2px with no gap, as every lone control draws it (`index.css`).
          data-ring-on=""
          tabIndex={tabIndex}
          className={cn(
            CHIP,
            'group cursor-pointer transition-shadow duration-hover ease-standard',
            tone.fill,
            tone.hover,
          )}
          onClick={(event) => {
            trigger.onClick();
            if (handledByBrowser(event)) return;
            event.preventDefault();
            navigate(href);
          }}
        >
          {item.archived ? (
            <span className={cn('inline-flex self-center', tone.ink)}>
              <Icon name="archive" size="sm" />
            </span>
          ) : (
            <Mark shape={look.shape} ink={tone.ink} tick={tone.tick} />
          )}
          {item.key !== null && (
            <>
              <span className={cn(KEY, tone.ink)}>{item.key}</span>
              {/* Not drawn in a flex row, but read: the visible words are "WEB-12 Fix login", inside the name. */}{' '}
            </>
          )}
          <span
            data-title=""
            className={cn(
              TITLE,
              'group-hover:underline',
              item.archived && 'text-ink-tertiary line-through group-hover:line-through',
            )}
          >
            {item.title}
          </span>
        </a>
      )}
    </ReferenceCardLayer>
  );
};

/** The chip as the formatted editor draws it while it is written: the item's look, no link, no card. */
const WrittenChip = ({ item }: { readonly item: ReferencedItem }): React.JSX.Element => {
  const look = lookOf(item);
  const tone = item.archived ? TONE.neutral : TONE[look.tone];
  return (
    <span
      data-item-reference="written"
      data-glyph={item.archived ? undefined : look.shape}
      className={cn(CHIP, 'cursor-default', tone.fill)}
    >
      {item.archived ? (
        <span className={cn('inline-flex self-center', tone.ink)}>
          <Icon name="archive" size="sm" />
        </span>
      ) : (
        <Mark shape={look.shape} ink={tone.ink} tick={tone.tick} />
      )}
      {item.key !== null && (
        <>
          <span className={cn(KEY, tone.ink)}>{item.key}</span>{' '}
        </>
      )}
      <span data-title="" className={cn(TITLE, item.archived && 'text-ink-tertiary line-through')}>
        {item.title}
      </span>
    </span>
  );
};

const LiveReference = ({
  workspaceId,
  slug,
  id,
  label,
  written,
  tabIndex,
}: {
  readonly workspaceId: string;
  readonly slug: string;
  readonly id: string;
  readonly label: string;
  readonly written: boolean;
  readonly tabIndex: number | undefined;
}): React.ReactNode => {
  const { t } = useI18n();
  const view = useReferencedItem(workspaceId, id);
  const neutral = TONE.neutral;
  switch (view.kind) {
    case 'label':
      return label;
    case 'loading':
      return (
        <span data-item-reference="loading" className={cn(CHIP, 'cursor-default', neutral.fill)}>
          {/* The mark's place, kept, so the key does not move when the item arrives. */}
          <span aria-hidden="true" className="size-icon-sm shrink-0 self-center" />
          <span aria-hidden="true" className={cn(KEY, neutral.ink)}>
            {label}
          </span>
          <span
            aria-hidden="true"
            className="block h-2 w-16 shrink-0 self-center rounded-pill bg-pill-neutral-edge"
          />
          <VisuallyHidden>{t('reference.loading', { label })}</VisuallyHidden>
        </span>
      );
    case 'unavailable':
      return (
        <span
          data-item-reference="unavailable"
          className={cn(CHIP, 'cursor-default', neutral.fill)}
        >
          <span className={cn('inline-flex self-center', neutral.ink)}>
            <Icon name="unavailable" size="sm" />
          </span>
          <span className={cn(KEY, neutral.ink)}>{label}</span>{' '}
          <span className={cn(TITLE, 'text-ink-tertiary')}>{t('reference.unavailable')}</span>
        </span>
      );
    case 'item':
      return written ? (
        <WrittenChip item={view.item} />
      ) : (
        <ItemChip item={view.item} slug={slug} workspaceId={workspaceId} tabIndex={tabIndex} />
      );
  }
};

/**
 * A reference as the renderer draws it: a chip in a workspace that runs projects, the author's label anywhere else; `written`,
 * as the formatted editor draws it while it is written. `tabIndex`, for a chip in a list whose rows Tab reaches one at a time.
 */
export const ItemReference = ({
  id,
  label,
  written = false,
  tabIndex,
}: {
  readonly id: string;
  readonly label: string;
  readonly written?: boolean;
  readonly tabIndex?: number;
}): React.ReactNode => {
  const scope = useWorkspaceIfAny();
  const runs = useRunsIfAny('projects');
  const shown = label.replace(BIDI_CONTROLS, '');
  if (scope === null || !runs) return shown;
  return (
    <LiveReference
      workspaceId={scope.workspace.id}
      slug={scope.workspace.slug}
      id={id}
      label={shown}
      written={written}
      tabIndex={tabIndex}
    />
  );
};
