/**
 * Portfolio health, the first thing on the page (approved design v1.6 §1.1, compact in v1.7 §5): a ring of the active projects,
 * its legend, which is also the health filter, and three figures — Overdue items, Due in the next 7 days, Finished in the last
 * 7 days. One denominator: the ring is the active projects (late, at risk, on track, no work yet); Done is a row of its own beside it.
 *
 * The ring and its legend count every health whatever the health filter (they are its selector, the others dimmed); the
 * figures follow every filter, as the rest of the page does (owner decision 5).
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey } from '../../../i18n/types';
import { parseDuration } from '../../../ui/motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useWorkspaceDays } from '../workspace-days';
import { deliveredOf } from './changes';
import {
  DUE_WEEK_DAYS,
  dueWithin,
  finishedSince,
  healthRing,
  kpis,
  narrowed,
  scoped,
  type HealthFilter,
  type RingHealth,
} from './model';
import { CountUp, Glyph, Icon, Widget, WidgetHead, dd, useDashboard } from './parts';
import { healthWord } from './export';

const VIZ: Readonly<Record<RingHealth | 'done', string>> = {
  late: 'var(--dash-viz-late)',
  at_risk: 'var(--dash-viz-risk)',
  on_track: 'var(--dash-viz-on)',
  empty: 'var(--dash-viz-empty)',
  done: 'var(--dash-viz-done)',
};
const RING_CENTER = 56;
const RADIUS = 48;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const ARC_GAP = 2.5;
/** An arc moves from its old place to its new one when a filter changes the counts (spec v1.6 §3), on the motion tokens. */
const motionToken = (node: Element, name: string): string =>
  getComputedStyle(node).getPropertyValue(name).trim();

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

interface ArcShape {
  readonly dash: string;
  readonly offset: string;
}

export const PortfolioHero = (): React.JSX.Element => {
  const { t, format } = useI18n();
  const { rows, filters, setHealth, today, since, anim, failed, openDrill, week, phone } =
    useDashboard();
  // A figure is named by the label it shows (WCAG 2.5.3): a phone shows the short one.
  const shownLabel = (long: PlainKey, short: PlainKey): string => t(phone ? short : long);
  const ring = healthRing(scoped(rows, filters));
  const { dayOf } = useWorkspaceDays();
  const doneThisMonth = kpis(scoped(rows, filters), today, dayOf).doneThisMonth;
  const shown = narrowed(rows, filters);
  const need = (ring.parts[0]?.count ?? 0) + (ring.parts[1]?.count ?? 0);
  const overdue = shown.reduce((total, { row }) => total + row.overdueItems, 0);
  const overdueProjects = shown.filter(({ row }) => row.overdueItems > 0).length;
  const due = dueWithin(shown, today, DUE_WEEK_DAYS);
  const finished = finishedSince(shown, since);
  // The projects delivered as the week recorded them (D-375): the count This week and the Finished list say too.
  const finishedProjects = deliveredOf(week.changes, rows, filters.health).length;
  const [hot, setHot] = useState<RingHealth | null>(null);
  const pick = (health: HealthFilter): void => {
    setHealth(filters.health === health ? null : health);
  };

  const arcs = useRef(new Map<RingHealth, SVGCircleElement>());
  const placed = useRef(new Map<RingHealth, ArcShape>());
  let at = 0;
  const shapes = ring.parts.map((part) => {
    const length = part.share * CIRCUMFERENCE;
    const shape = {
      dash: `${Math.max(0, length - (ring.active > 1 ? ARC_GAP : 0)).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`,
      offset: (-at).toFixed(2),
    };
    at += length;
    return { part, shape };
  });
  // A filter moves each arc from where it was drawn; one that is new grows from nothing. Never during the load moment,
  // whose sweep draws them, and never under reduced motion.
  useLayoutEffect(() => {
    const before = placed.current;
    const next = new Map<RingHealth, ArcShape>();
    for (const { part, shape } of shapes) {
      if (part.count === 0) continue;
      next.set(part.health, shape);
      const node = arcs.current.get(part.health);
      const was = before.get(part.health) ?? {
        dash: `0 ${CIRCUMFERENCE.toFixed(2)}`,
        offset: shape.offset,
      };
      if (
        node !== undefined &&
        before.size > 0 &&
        !anim &&
        !reducedMotion() &&
        typeof node.animate === 'function' &&
        (was.dash !== shape.dash || was.offset !== shape.offset)
      )
        node.animate(
          [
            { strokeDasharray: was.dash, strokeDashoffset: was.offset },
            { strokeDasharray: shape.dash, strokeDashoffset: shape.offset },
          ],
          {
            duration: parseDuration(motionToken(node, '--duration-reveal-cell')),
            easing: motionToken(node, '--easing-standard') || 'linear',
          },
        );
    }
    placed.current = next;
  });

  const summary = ring.parts
    .map((part) => `${format.number(part.count)} ${healthWord(t, part.health).toLocaleLowerCase()}`)
    .join(', ');
  const hotPart = hot === null ? null : ring.parts.find((part) => part.health === hot);

  const figures = failed ? (
    [
      t('projects.dashboard.kpi.overdue'),
      t('projects.dashboard.hero.due'),
      t('projects.dashboard.hero.fin'),
    ].map((label) => (
      <div key={label} data-d="hfig">
        <span data-d="l">{label}</span>
        <span data-d="ferr">
          <Icon name="alert" /> {t('projects.dashboard.hero.failed')}
        </span>
      </div>
    ))
  ) : (
    <>
      <button
        type="button"
        data-d={dd('hfig', overdue > 0 && 'od')}
        aria-label={t('projects.dashboard.hero.overdueAria', {
          label: t('projects.dashboard.kpi.overdue'),
          count: overdue,
          projects: t('projects.dashboard.hero.overdueIn', { count: overdueProjects }),
        })}
        onClick={(event) => {
          openDrill({ kind: 'overdue' }, overdue, event.currentTarget);
        }}
      >
        <span data-d="l">{t('projects.dashboard.kpi.overdue')}</span>{' '}
        <span data-d="v">
          <CountUp value={overdue} roll />
        </span>{' '}
        <span data-d="s">{t('projects.dashboard.hero.overdueIn', { count: overdueProjects })}</span>
        <span data-d="go">
          <Icon name="chevron-right" />
        </span>
      </button>
      <button
        type="button"
        data-d="hfig"
        aria-label={t('projects.dashboard.hero.dueAria', {
          label: shownLabel('projects.dashboard.hero.due', 'projects.dashboard.hero.dueShort'),
          count: due,
        })}
        onClick={(event) => {
          openDrill({ kind: 'due7', today }, due, event.currentTarget);
        }}
      >
        <span data-d="l">
          <span data-d="long">{t('projects.dashboard.hero.due')}</span>
          <span data-d="short">{t('projects.dashboard.hero.dueShort')}</span>
        </span>{' '}
        <span data-d="v">
          <CountUp value={due} roll />
        </span>{' '}
        <span data-d="s">
          {t(due === 1 ? 'projects.dashboard.hero.unit' : 'projects.dashboard.hero.units')}
        </span>
        <span data-d="go">
          <Icon name="chevron-right" />
        </span>
      </button>
      <button
        type="button"
        data-d="hfig"
        aria-label={t('projects.dashboard.hero.finAria', {
          label: shownLabel('projects.dashboard.hero.fin', 'projects.dashboard.hero.finShort'),
          count: finished,
          projects: t('projects.dashboard.drill.projects', { count: finishedProjects }),
        })}
        onClick={(event) => {
          openDrill({ kind: 'finished', since }, finished, event.currentTarget);
        }}
      >
        <span data-d="l">
          <span data-d="long">{t('projects.dashboard.hero.fin')}</span>
          <span data-d="short">{t('projects.dashboard.hero.finShort')}</span>
        </span>{' '}
        <span data-d="v">
          <CountUp value={finished} roll />
        </span>{' '}
        <span data-d="s">
          {finishedProjects === 0
            ? t(finished === 1 ? 'projects.dashboard.hero.unit' : 'projects.dashboard.hero.units')
            : finished === 1
              ? t('projects.dashboard.hero.unitProject', { count: finishedProjects })
              : t('projects.dashboard.hero.unitsProjects', { count: finishedProjects })}
        </span>
        <span data-d="go">
          <Icon name="chevron-right" />
        </span>
      </button>
    </>
  );

  return (
    <Widget id="health" part="hero">
      <WidgetHead
        id="health"
        title={t('projects.dashboard.health.title')}
        {...(ring.active === 0
          ? {}
          : { sub: t('projects.dashboard.health.sub', { need, count: ring.active }) })}
        // Nothing is compared with last week yet: said at the title row's right, the whole of it in the tip (spec v1.7 §5).
        actions={
          <span data-d="hnote" data-tip={t('projects.dashboard.hero.noteTip')}>
            <Icon name="clock" />
            {/* The tip opens to a pointer only: a reader and a keyboard's user are told its whole sentence instead. */}
            <span data-d="long" aria-hidden="true">
              {t('projects.dashboard.hero.note')}
            </span>
            <span data-d="short" aria-hidden="true">
              {t('projects.dashboard.hero.noteShort')}
            </span>
            <VisuallyHidden>{t('projects.dashboard.hero.noteTip')}</VisuallyHidden>
          </span>
        }
      />
      <div
        data-d="ring"
        role="img"
        aria-label={t('projects.dashboard.health.ringAria', { summary })}
        onPointerLeave={() => {
          setHot(null);
        }}
      >
        <svg viewBox="0 0 112 112" aria-hidden="true">
          <circle data-d="arc track" cx={RING_CENTER} cy={RING_CENTER} r={RADIUS} />
          {shapes
            .filter(({ part }) => part.count > 0)
            .map(({ part, shape }, index) => (
              <circle
                key={part.health}
                ref={(node) => {
                  if (node === null) arcs.current.delete(part.health);
                  else arcs.current.set(part.health, node);
                }}
                data-d={dd(
                  'arc seg',
                  filters.health !== null && filters.health !== part.health && 'dim',
                  hot === part.health && 'hot',
                )}
                cx={RING_CENTER}
                cy={RING_CENTER}
                r={RADIUS}
                stroke={VIZ[part.health]}
                strokeDasharray={shape.dash}
                strokeDashoffset={shape.offset}
                style={{ ['--i' as string]: index }}
                onPointerEnter={() => {
                  setHot(part.health);
                }}
                onClick={() => {
                  pick(part.health);
                }}
              />
            ))}
        </svg>
        <span data-d={dd('mid', hotPart != null && 'peek')} aria-hidden="true">
          {hotPart == null ? (
            <>
              <b>
                <CountUp value={ring.active} roll />
              </b>
              <span>{t('projects.dashboard.health.active')}</span>
            </>
          ) : (
            <>
              <b>{format.number(hotPart.count)}</b>
              <span>{healthWord(t, hotPart.health).toLocaleLowerCase()}</span>
            </>
          )}
        </span>
      </div>
      <ul data-d="hleg2" aria-label={t('projects.dashboard.health.legend')}>
        {ring.parts.map((part) => {
          const pressed = filters.health === part.health;
          const word = healthWord(t, part.health);
          const share = format.percent(part.percent);
          return (
            <li key={part.health}>
              <button
                type="button"
                aria-pressed={pressed}
                data-d={dd(hot === part.health && 'hot')}
                className="chosen-forced"
                aria-label={t(
                  pressed
                    ? 'projects.dashboard.health.rowAll'
                    : 'projects.dashboard.health.rowFilter',
                  { health: word, count: part.count, share },
                )}
                onPointerEnter={() => {
                  setHot(part.health);
                }}
                onPointerLeave={() => {
                  setHot(null);
                }}
                onClick={() => {
                  pick(part.health);
                }}
              >
                <span data-d="sw" style={{ background: VIZ[part.health] }} aria-hidden="true" />
                <Glyph health={part.health} />
                {/* Spaces between the parts, which the grid does not draw: read as words ("Late 1 50%"), the visible
                    text is found in the button's name (WCAG 2.5.3), where run together it was not. */}
                <span data-d="lb">{word}</span>{' '}
                <span data-d="c">
                  <CountUp value={part.count} roll />
                </span>{' '}
                <span data-d="p">{share}</span>
              </button>
            </li>
          );
        })}
        <li data-d="done-row">
          <button
            type="button"
            aria-label={t('projects.dashboard.health.doneRow', {
              label: t('projects.dashboard.kpi.doneMonth'),
              count: doneThisMonth,
            })}
            onClick={(event) => {
              openDrill({ kind: 'month' }, doneThisMonth, event.currentTarget);
            }}
          >
            <span data-d="sw" style={{ background: VIZ.done }} aria-hidden="true" />
            <Glyph health="done" />
            <span data-d="lb">{t('projects.dashboard.kpi.doneMonth')}</span>{' '}
            <span data-d="c">{format.number(doneThisMonth)}</span>
            <span data-d="p" />
          </button>
        </li>
      </ul>
      <div data-d="hfigs" role="group" aria-label={t('projects.dashboard.hero.figures')}>
        {figures}
      </div>
      {/* The note's line on a phone, under the figures, where a finger finds no tip. */}
      <div data-d="hero-foot">
        <Icon name="clock" />
        <span>{t('projects.dashboard.hero.noHistoryShort')}</span>
      </div>
    </Widget>
  );
};
