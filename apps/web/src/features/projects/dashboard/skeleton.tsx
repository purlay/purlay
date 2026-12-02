/**
 * The dashboard while its counts load (spec v1.5 §4): the KPI strip and the widgets in their own shapes — three columns, the
 * attention rows, the bars, an area for the burn-up — so nothing moves when the numbers land.
 */
import { useI18n } from '../../../i18n/i18n-provider';

/** The skeleton's lines, a share of their row as the design draws them. */
const WIDTH = {
  thirty: { width: '30%' },
  forty: { width: '40%' },
  seventy: { width: '70%' },
} as const;

const Line = ({ width }: { readonly width: string }): React.JSX.Element => (
  <span data-d="skel" style={{ width }} />
);

export const DashboardSkeleton = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div aria-busy="true" aria-label={t('projects.dashboard.loading')}>
      <div data-d="kpis">
        {Array.from({ length: 7 }, (_, index) => (
          <div key={index} data-d={index === 0 ? 'kpi wide' : 'kpi'}>
            <Line width="60%" />
            <span data-d="skel big" style={WIDTH.forty} />
            <span data-d="skel foot" style={WIDTH.seventy} />
          </div>
        ))}
      </div>
      <div data-d="dgrid">
        <div data-d="w sk-w">
          <Line width="16%" />
          <div data-d="sk-cols">
            {[0, 1, 2].map((column) => (
              <div key={column} data-d="sk-col">
                <Line width="50%" />
                <span data-d="skel big" style={WIDTH.thirty} />
                <Line width="90%" />
                <Line width="75%" />
              </div>
            ))}
          </div>
        </div>
        <div data-d="w s8 sk-w">
          <Line width="30%" />
          {[0, 1, 2, 3].map((row) => (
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
        <div data-d="w-stack">
          <div data-d="w sk-w">
            <Line width="50%" />
            <span data-d="skel bar" />
            <span data-d="skel bar faint" />
            {[0, 1, 2, 3].map((row) => (
              <div key={row} data-d="sk-line">
                <Line width="100%" />
              </div>
            ))}
          </div>
        </div>
        <div data-d="w s8 sk-w">
          <Line width="34%" />
          <svg data-d="sk-area" viewBox="0 0 600 180" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 170 L60 160 L120 152 L180 140 L240 128 L300 112 L360 100 L420 86 L480 72 L540 60 L600 44 L600 180 L0 180Z" />
          </svg>
        </div>
      </div>
    </div>
  );
};
