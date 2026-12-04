/**
 * The dashboard while its counts load (spec v1.6 §3): a static skeleton in the widgets' own shapes — the hero's ring, legend and
 * three figures, the attention rows beside This week, the burn-up's area beside the status bar — on the same grid and in the
 * same card frames, so the cards do not move when the numbers land. No shimmer.
 */
import './dashboard.css';
import { useI18n } from '../../../i18n/i18n-provider';

const Line = ({
  width,
  tall = false,
}: {
  readonly width: string;
  readonly tall?: boolean;
}): React.JSX.Element => <span data-d={tall ? 'skel big' : 'skel'} style={{ width }} />;

const LEGEND_ROWS = 5;
const FIGURES = 3;
const ATTENTION_ROWS = 4;
const WEEK_ROWS = 6;
const STATUS_ROWS = 3;

/**
 * The dashboard before its chunk or the overview has arrived (U2-H3): the same skeleton in the dashboard's own frame, under a
 * filter bar's room, so the first frame already has the dashboard's shape and its cards stand where they will land.
 */
export const DashboardLoading = (): React.JSX.Element => (
  <div className="mt-4">
    <div className="work-dash" data-d="dash">
      <div data-d="fbar sk-fbar" aria-hidden="true" />
      <DashboardSkeleton />
    </div>
  </div>
);

export const DashboardSkeleton = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div data-d="dgrid" role="status" aria-busy="true" aria-label={t('projects.dashboard.loading')}>
      <div data-d="w sk-w hero">
        <div data-d="w-h">
          <Line width="22%" />
        </div>
        <span data-d="skel sk-ring" />
        <div data-d="sk-col sk-legend">
          {Array.from({ length: LEGEND_ROWS }, (_, row) => (
            <Line key={row} width="90%" />
          ))}
        </div>
        <div data-d="hfigs sk-figs">
          {Array.from({ length: FIGURES }, (_, figure) => (
            <div key={figure} data-d="sk-col">
              <Line width="70%" />
              <Line width="40%" tall />
              <Line width="50%" />
            </div>
          ))}
        </div>
        <div data-d="hero-foot sk-foot">
          <Line width="36%" />
        </div>
      </div>
      <div data-d="w s8 sk-w">
        <Line width="30%" />
        {Array.from({ length: ATTENTION_ROWS }, (_, row) => (
          <div key={row} data-d="sk-line">
            <span data-d="skel fig" />
            <div data-d="sk-col grow1">
              <Line width="48%" />
              <Line width="82%" />
              <Line width="56%" />
            </div>
            <div data-d="sk-col side">
              <Line width="70%" />
              <Line width="100%" />
            </div>
          </div>
        ))}
      </div>
      <div data-d="w s4 sk-w">
        <Line width="40%" />
        <Line width="30%" tall />
        {Array.from({ length: WEEK_ROWS }, (_, row) => (
          <div key={row} data-d="sk-line">
            <Line width="100%" />
          </div>
        ))}
      </div>
      <div data-d="w s8 sk-w">
        <Line width="34%" />
        <svg data-d="sk-area" viewBox="0 0 600 180" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 170 L60 160 L120 152 L180 140 L240 128 L300 112 L360 100 L420 86 L480 72 L540 60 L600 44 L600 180 L0 180Z" />
        </svg>
      </div>
      <div data-d="w s4 sk-w">
        <Line width="50%" />
        <span data-d="skel bar" />
        {Array.from({ length: STATUS_ROWS }, (_, row) => (
          <div key={row} data-d="sk-line">
            <Line width="100%" />
          </div>
        ))}
      </div>
    </div>
  );
};
