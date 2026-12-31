/**
 * The Overview's head (spec v1.6 §2): the title, one line, and one row of actions (the Weekly review switch, the view tabs,
 * Export's place and New project). It holds still while the views morph. The line and Export are the shown view's to draw: the
 * head gives them their places.
 */
import { useI18n } from '../../i18n/i18n-provider';
import { Link } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { PageTitle } from '../../ui/page-head';
import { useWorkspace } from '../shell/workspace';
import { OverviewTabs, type OverviewView } from './overview-views';
import { GROWN_PRESS, WorkButton, workButtonClasses } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { useCanEditProjects } from './projects-api';

/**
 * New project is a page of its own (`projectsNew`), so the primary action is a link drawn as the button: at the head row's 32,
 * beside Export and the view switch, so the row lines up (buttons v1 §2).
 */
const workButtonLinkClasses = cn(workButtonClasses('primary', 'control'), GROWN_PRESS);

export const OverviewHead = ({
  title,
  view,
  review,
  onReview,
  onView,
  pending,
  listed,
  onLine,
  onActions,
}: {
  readonly title: string;
  readonly view: OverviewView;
  readonly review: boolean;
  readonly onReview: (on: boolean) => void;
  readonly onView: (view: OverviewView) => void;
  /** The overview is being read. */
  readonly pending: boolean;
  /** Some project is in use. */
  readonly listed: boolean;
  readonly onLine: (line: HTMLElement | null) => void;
  readonly onActions: (actions: HTMLElement | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const canEdit = useCanEditProjects();
  const items = view === 'items' && !review;
  // While the overview is read, the head has the controls it most likely will: no row of it moves when the answer lands.
  const full = listed || pending;
  // The Weekly review offers its own ways out, never Export; the items' list has none either.
  const exports = full && !review && view !== 'items';
  let line: React.JSX.Element | null = null;
  if (items) line = <div key="items-line" data-d="sub" ref={onLine} />;
  else if (pending)
    line = (
      <div key="pending-line" data-d="sub" aria-hidden="true">
        {' '}
      </div>
    );
  // One sentence in both views, the dashboard's to draw (spec v1.7 §6): it names the filters and the week.
  else if (listed) line = <div key="dashboard-line" data-d="sub" ref={onLine} />;
  return (
    <div className="work-dash-head" data-d="dash-head">
      <div data-d="head-text">
        <PageTitle barred>{title}</PageTitle>
        {line}
      </div>
      <div data-d="head-actions">
        {full || items ? (
          <>
            {/* Spec v1.6 §1.11, v1.7 §6: on a phone the first row, over the line, with the switch's short name. */}
            <button
              type="button"
              role="switch"
              aria-checked={review}
              data-d="switch"
              className="work-dash-switch"
              onClick={() => {
                onReview(!review);
              }}
            >
              <span data-d="track" aria-hidden="true" />
              <span data-d="long">{t('projects.dashboard.head.review')}</span>
              <span data-d="short">{t('projects.dashboard.head.reviewShort')}</span>
            </button>
            <OverviewTabs
              view={view}
              onChoose={(next) => {
                if (review) onReview(false);
                if (view !== next) onView(next);
              }}
              onArrow={onView}
            />
          </>
        ) : null}
        {/* Export is in both views, in one place (spec v1.7 §6). */}
        {exports ? (
          <>
            <span data-d="slot" ref={onActions} />
            {/* Export's place while the dashboard is not drawn yet; the dashboard's own takes it (`index.css`). */}
            <span data-d="icon-phone x-wait export">
              <WorkButton
                glyph="export"
                press="grown"
                aria-label={t('projects.dashboard.export.button')}
                disabled
              >
                <span>{t('projects.dashboard.export.button')}</span>
              </WorkButton>
            </span>
          </>
        ) : null}
        {/* A guest only reads projects (design §6.7): nothing offers to make one. */}
        {canEdit && (
          <span data-d="icon-phone">
            <Link
              to="projectsNew"
              params={{ slug: workspace.slug }}
              aria-label={t('projects.newProject.title')}
              className={workButtonLinkClasses}
            >
              <WorkGlyph name="plus" />
              <span>{t('projects.newProject.title')}</span>
            </Link>
          </span>
        )}
      </div>
    </div>
  );
};
