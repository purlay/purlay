/**
 * A reference chip's hover card (D-391, the approved design 2026-12-10): a preview of the item, its key and project, title,
 * status, assignee and due day, and Open, which does what the chip's own click does.
 *
 * It opens after the pointer rests on the chip for 400ms, as a tooltip does (`ui/tooltip.tsx`), or 400ms after the keyboard
 * brings focus to it; it closes 100ms after the pointer leaves both chip and card, when focus leaves the chip, on Escape, or on
 * a press elsewhere. A touch never opens it: a tap is the chip's click, and nothing on a phone hovers. Focus stays on the
 * chip (the card is a preview, not a place to go), which names the card as its description while it is open.
 *
 * The card is mounted only while open, and while it fades out (Radix's presence), so a page of chips holds no card.
 */
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useRef, useState } from 'react';
import type { ReferencedItem } from '@purlay/types';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { Avatar } from '../../../ui/avatar';
import { buttonStyle } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { Skeleton } from '../../../ui/skeleton';
import { StatusGlyph } from '../../../ui/status-glyph';
import { handledByBrowser, useRoute } from '../../../router/router-provider';
import { lookOf, statusWords } from './reference-look';

/** As long as a tooltip waits: moving across a line of chips does not light every card. */
const OPEN_AFTER_MS = 400;
/** Long enough to cross the gap from the chip to its card. */
const CLOSE_AFTER_MS = 100;

const PILL: Readonly<Record<NonNullable<ReferencedItem['statusTone']>, string>> = {
  neutral: 'bg-pill-neutral-bg text-pill-neutral-ink inset-ring inset-ring-pill-neutral-edge',
  blue: 'bg-pill-blue-bg text-pill-blue-ink inset-ring inset-ring-pill-blue-edge',
  violet: 'bg-pill-violet-bg text-pill-violet-ink inset-ring inset-ring-pill-violet-edge',
  green: 'bg-pill-green-bg text-pill-green-ink inset-ring inset-ring-pill-green-edge',
  amber: 'bg-pill-amber-bg text-pill-amber-ink inset-ring inset-ring-pill-amber-edge',
  red: 'bg-pill-red-bg text-pill-red-ink inset-ring inset-ring-pill-red-edge',
  teal: 'bg-pill-teal-bg text-pill-teal-ink inset-ring inset-ring-pill-teal-edge',
  pink: 'bg-pill-pink-bg text-pill-pink-ink inset-ring inset-ring-pill-pink-edge',
};
const TICK: Readonly<Record<NonNullable<ReferencedItem['statusTone']>, string>> = {
  neutral: 'stroke-pill-neutral-bg',
  blue: 'stroke-pill-blue-bg',
  violet: 'stroke-pill-violet-bg',
  green: 'stroke-pill-green-bg',
  amber: 'stroke-pill-amber-bg',
  red: 'stroke-pill-red-bg',
  teal: 'stroke-pill-teal-bg',
  pink: 'stroke-pill-pink-bg',
};

/** A field of the card: its name in a column of its own, then its value. */
const ROW = 'flex h-pill-sm min-w-0 items-center gap-3';
const TERM = 'w-20 shrink-0 text-ink-tertiary';

/** What the chip spreads on itself: the timing of its card, and the card as its description while open. */
export interface CardTrigger {
  readonly onPointerEnter: (event: React.PointerEvent) => void;
  readonly onPointerLeave: (event: React.PointerEvent) => void;
  readonly onFocus: (event: React.FocusEvent<HTMLElement>) => void;
  readonly onBlur: () => void;
  readonly onClick: () => void;
  readonly 'aria-describedby': string | undefined;
}

export const ReferenceCardLayer = ({
  item,
  href,
  cardId,
  workspaceId,
  children,
}: {
  readonly item: ReferencedItem;
  readonly href: string;
  readonly cardId: string;
  readonly workspaceId: string;
  readonly children: (trigger: CardTrigger) => React.ReactNode;
}): React.JSX.Element => {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const later = (next: boolean, after: number): void => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setOpen(next);
    }, after);
  };
  const close = (): void => {
    clearTimeout(timer.current);
    setOpen(false);
  };
  useEffect(
    () => (): void => {
      clearTimeout(timer.current);
    },
    [],
  );
  const trigger: CardTrigger = {
    onPointerEnter: (event) => {
      if (event.pointerType === 'touch') return;
      later(true, OPEN_AFTER_MS);
    },
    onPointerLeave: (event) => {
      if (event.pointerType === 'touch') return;
      later(false, CLOSE_AFTER_MS);
    },
    // Only the keyboard's focus: a click or a tap that focuses the chip is not asking for a preview.
    onFocus: (event) => {
      if (event.currentTarget.matches(':focus-visible')) later(true, OPEN_AFTER_MS);
    },
    onBlur: close,
    onClick: close,
    'aria-describedby': open ? cardId : undefined,
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>{children(trigger)}</Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          id={cardId}
          role="group"
          aria-label={item.title}
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={16}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
          onPointerEnter={() => {
            clearTimeout(timer.current);
          }}
          // A press in the card keeps the focus where it is: on the chip that opened it, so the card stays for the click.
          onPointerDown={(event) => {
            event.preventDefault();
          }}
          onPointerLeave={() => {
            later(false, CLOSE_AFTER_MS);
          }}
          className="z-popover grid w-hovercard gap-3 rounded-popover border-hairline border-border-subtle bg-surface-100 p-4 text-ink shadow-float animate-pop-in data-[state=closed]:animate-pop-out"
        >
          <ReferenceCard item={item} href={href} workspaceId={workspaceId} onOpen={close} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

const ReferenceCard = ({
  item,
  href,
  workspaceId,
  onOpen,
}: {
  readonly item: ReferencedItem;
  readonly href: string;
  readonly workspaceId: string;
  readonly onOpen: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const { navigate } = useRoute();
  const people = useMembers(workspaceId);
  const members = people.data;
  // `null` nobody, `undefined` a person no longer in the workspace, `'pending'` while the members are read, `'unknown'` when
  // they could not be.
  const assignee =
    item.assigneeId === null
      ? null
      : members === undefined
        ? people.isError
          ? 'unknown'
          : 'pending'
        : members.find((member) => member.user.id === item.assigneeId)?.user;
  const { tone, shape } = lookOf(item);
  const status = statusWords(item, t);
  const label = 'text-ink-tertiary';
  return (
    <>
      <div className="flex min-w-0 items-center gap-2 text-caption text-ink-tertiary">
        {item.key !== null && (
          <span className="shrink-0 font-mono font-medium text-ink-muted">{item.key}</span>
        )}
        <span className="min-w-0 truncate">{item.projectName ?? t('projects.none.title')}</span>
        {item.archived && (
          <span className="ml-auto shrink-0 rounded-sm bg-surface-200 px-1 text-ink-muted">
            {t('reference.card.archived')}
          </span>
        )}
      </div>
      <p className="m-0 text-title text-balance break-words">{item.title}</p>
      <dl className="m-0 flex flex-col gap-2 text-label font-normal">
        <div className={ROW}>
          <dt className={TERM}>{t('projects.panel.status')}</dt>
          <dd className="m-0 flex min-w-0">
            <span
              className={cn(
                'inline-flex h-pill-sm min-w-0 items-center gap-1 rounded-pill pr-2 pl-1 text-pill font-medium',
                PILL[tone],
              )}
            >
              <StatusGlyph shape={shape} tick={TICK[tone]} />
              <span className="truncate">{status}</span>
            </span>
          </dd>
        </div>
        <div className={ROW}>
          <dt className={TERM}>{t('projects.panel.assignee')}</dt>
          <dd className="m-0 flex min-w-0 items-center gap-2">
            {assignee === 'pending' ? (
              <Skeleton className="w-24" />
            ) : assignee === 'unknown' ? (
              <span className={label}>{t('reference.card.unknown')}</span>
            ) : assignee === null ? (
              <span className={label}>{t('reference.card.nobody')}</span>
            ) : assignee === undefined ? (
              <span className={label}>{t('reference.card.former')}</span>
            ) : (
              <>
                <Avatar name={assignee.displayName} username={assignee.username} size="sm" />
                <span className="truncate">{assignee.displayName}</span>
              </>
            )}
          </dd>
        </div>
        <div className={ROW}>
          <dt className={TERM}>{t('projects.panel.due')}</dt>
          <dd className="m-0 tabular-nums">
            {item.dueOn === null ? (
              <span className={label}>{t('reference.card.noDue')}</span>
            ) : (
              // A due day is a calendar day: drawn as the day it is wherever the reader is.
              format.date(format.dayStart(item.dueOn))
            )}
          </dd>
        </div>
      </dl>
      <div className="flex items-center border-t-hairline border-border-subtle pt-3">
        <a
          href={href}
          className={cn(buttonStyle('secondary'), 'ml-auto')}
          onClick={(event) => {
            onOpen();
            if (handledByBrowser(event)) return;
            event.preventDefault();
            navigate(href);
          }}
        >
          {t('reference.card.open')}
        </a>
      </div>
    </>
  );
};
