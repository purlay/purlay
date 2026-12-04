/**
 * What the shell adds to the sidebar's band for every module (left menu v1 §3, decision 7): on a wide window **Hide sidebar**
 * (⌘\ or Ctrl \), on a narrow one, where the sidebar is the overlay, **Close navigation**; and the arrival of another module's
 * column, which comes in from the side its door is on.
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import { NavGlyph, type NavGlyphName } from '../../components/drawn-glyphs';
import { useI18n } from '../../i18n/i18n-provider';
import { running } from '../../modules/registry';
import { cn } from '../../ui/cn';
import { Tooltip } from '../../ui/tooltip';
import { isMacPlatform, keyLabels } from '../shortcuts/platform';
import { useModules } from '../session/session';
import { arrive, freeze, navMotion, shiftY } from './nav-motion';
import { useNav } from './nav';

/** A 32px glyph button in the band, in the navigation's muted ink, its tip naming its key. */
const HeadButton = ({
  glyph,
  label,
  shortcut,
  onClick,
  className,
}: {
  readonly glyph: NavGlyphName;
  readonly label: string;
  readonly shortcut?: string;
  readonly onClick: () => void;
  readonly className?: string;
}): React.JSX.Element => (
  <Tooltip
    look="slip"
    side="bottom"
    content={label}
    {...(shortcut === undefined ? {} : { shortcut })}
  >
    <button
      type="button"
      aria-label={label}
      aria-keyshortcuts={shortcut === undefined ? undefined : 'Control+Backslash Meta+Backslash'}
      onClick={onClick}
      className={cn(
        'press-icon inline-grid size-control shrink-0 place-items-center rounded-md text-nav-ink-muted hover:bg-nav-hover hover:text-nav-ink max-narrow:size-touch',
        className,
      )}
    >
      <NavGlyph name={glyph} />
    </button>
  </Tooltip>
);

export const SidebarHeadButtons = (): React.JSX.Element | null => {
  const { t } = useI18n();
  const nav = useNav();
  const mod = useMemo(
    () => (typeof navigator === 'undefined' ? 'Ctrl' : keyLabels(isMacPlatform(navigator)).mod),
    [],
  );
  if (nav === null) return null;
  if (nav.narrow) {
    return (
      <HeadButton
        glyph="close"
        label={t('nav.close')}
        onClick={() => {
          nav.setOpen(false);
        }}
      />
    );
  }
  if (!nav.hideable) return null;
  return (
    <HeadButton
      glyph="sidebar"
      label={t('nav.sidebar.hide')}
      shortcut={`${mod} \\`}
      onClick={() => {
        nav.setHidden(true);
      }}
    />
  );
};

/**
 * The column's body arrives from the side of the door that was chosen, 12px, as the door's tint moves (left menu v1 §7): from
 * below when the new module's door is under the old one's, from above otherwise. Answers the ref of the body.
 */
export const useModuleArrival = (owner: string | null): React.RefObject<HTMLDivElement | null> => {
  const body = useRef<HTMLDivElement | null>(null);
  const modules = useModules();
  const last = useRef(owner);
  const order = useMemo(
    (): readonly string[] => running(modules).map((module) => module.id),
    [modules],
  );
  useLayoutEffect(() => {
    const was = last.current;
    last.current = owner;
    if (was === owner) return;
    const motion = navMotion();
    const direction = order.indexOf(owner ?? '') >= order.indexOf(was ?? '') ? 1 : -1;
    freeze([body.current], false);
    arrive(
      body.current,
      { opacity: 0, transform: shiftY(direction * motion.moduleShift) },
      {
        duration: motion.module,
        easing: motion.standard,
      },
    );
  }, [owner, order]);
  return body;
};
