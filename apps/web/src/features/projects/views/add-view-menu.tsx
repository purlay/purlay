/**
 * "+ View" and its menu (views gap V0, D-389): the view types in the bar's order. A built type makes a view of the person's own
 * at once (the screen opens it and puts its name in rename); a type not built yet is there, disabled, with the release it comes
 * in; New view… opens the form for a name, a type and who sees it. The button carries its word as well as its plus,
 * so a view is something visibly added, and keeps a finger's 44px on a phone, where the menu's rows grow to 44px too.
 */
import { forwardRef, useRef } from 'react';
import type { ShippedViewKind } from './shipped-views';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenu, WorkMenuItem, WorkMenuSeparator } from '../parts/work-menu';
import {
  PROJECT_VIEWS,
  UPCOMING_VIEWS,
  UPCOMING_VIEWS_RELEASE,
  type UpcomingView,
} from './project-views';

interface AddViewMenuProps {
  /** The button's classes and its place in the bar's roving: the bar's own. */
  readonly className: string;
  readonly rove: Readonly<Record<string, string>>;
  readonly onMake: (kind: ShippedViewKind) => void;
  readonly onCustomize: () => void;
  /** Told when the button is pressed: the first-use note beside it goes. */
  readonly onPress?: () => void;
  /** The types not built yet; the stages' own list unless a test names others. */
  readonly upcoming?: readonly UpcomingView[];
}

export const AddViewMenu = forwardRef<HTMLButtonElement, AddViewMenuProps>(function AddViewMenu(
  { className, rove, onMake, onCustomize, onPress, upcoming = UPCOMING_VIEWS },
  ref,
) {
  const { t } = useI18n();
  // What follows the menu takes the focus, not the button: New view…'s form, opened once the menu has gone, or the made view's
  // name in rename.
  const next = useRef<'customize' | 'make' | null>(null);
  return (
    // The Projects menu (`WorkMenu`), so its look and motion follow the module's other menus.
    <WorkMenu
      align="end"
      label={t('projects.views.add')}
      onCloseAutoFocus={(event) => {
        const after = next.current;
        next.current = null;
        if (after === null) return;
        event.preventDefault();
        if (after === 'customize') onCustomize();
      }}
      trigger={
        <button
          ref={ref}
          type="button"
          {...rove}
          tabIndex={-1}
          aria-label={t('projects.views.add')}
          data-add-view=""
          onClick={onPress}
          className={className}
        >
          <WorkGlyph name="plus" size="md" className="text-ink-tertiary" />
          {t('projects.views.addWord')}
        </button>
      }
    >
      {PROJECT_VIEWS.map((view) => (
        <WorkMenuItem
          key={view.id}
          glyph={view.glyph}
          onSelect={() => {
            next.current = 'make';
            onMake(view.id);
          }}
        >
          {t(view.label)}
        </WorkMenuItem>
      ))}
      {upcoming.map((view) => (
        <WorkMenuItem
          key={view.id}
          glyph={view.glyph}
          disabled
          description={t('projects.views.comingIn', { release: UPCOMING_VIEWS_RELEASE })}
        >
          {t(view.label)}
        </WorkMenuItem>
      ))}
      <WorkMenuSeparator />
      <WorkMenuItem
        glyph="edit"
        onSelect={() => {
          next.current = 'customize';
        }}
      >
        {t('projects.views.newViewMenu')}
      </WorkMenuItem>
    </WorkMenu>
  );
});

const BarLine = ({
  glyph,
  children,
}: {
  readonly glyph: 'layers' | 'info';
  readonly children: string;
}): React.JSX.Element => (
  <p className="mt-2 flex items-center gap-1 text-meta-loose font-normal text-ink-tertiary">
    <WorkGlyph name={glyph} size="sm" className="shrink-0" />
    {children}
  </p>
);

/** The line under the bar while a project has only its standard views: how a view of one's own is made (views gap V0). */
export const ViewsEmptyHint = (): React.JSX.Element => {
  const { t } = useI18n();
  return <BarLine glyph="layers">{t('projects.views.emptyHint')}</BarLine>;
};

/** The line under the bar while the view on screen keeps more than this build shows (D-431, D-542): said as it opens. */
export const ViewKeepsMore = (): React.JSX.Element => {
  const { t } = useI18n();
  return <BarLine glyph="info">{t('projects.views.keepsMore')}</BarLine>;
};
