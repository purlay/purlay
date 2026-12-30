/**
 * This week (approved design v1.6 §1.5), one column beside Needs attention: what changed — the items finished, then each move
 * with its date and the reason a date gives — who has overdue items, and what is due next.
 */
import { useState } from 'react';
import { addDays } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { Face } from '../parts/face';
import { weekday, weekdayDay } from './days';
import { deliveredOf } from './changes';
import { dueEvents, finishedSince, narrowed, overdueByPerson } from './model';
import { ChangeLines, ChangeSummary, RecordedNote } from './recorded-week';
import { CountUp, Glyph, Icon, LocalError, Widget, WidgetHead, dd, useDashboard } from './parts';
import { shortDay } from '../health-words';

/** Rows shown before "Show N more": four changes and six people, three and four on a phone (spec v1.6 §1.5, §1.11). */
const CHANGES = 4;
const CHANGES_PHONE = 3;
const PEOPLE = 6;
const PEOPLE_PHONE = 4;
const NEXT_DATES = 3;
const WEEK_DAYS = 7;

export const ThisWeek = ({ full = false }: { readonly full?: boolean }): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const {
    rows,
    filters,
    today,
    since,
    nameOf,
    personOf,
    openDrill,
    openProject,
    startReview,
    phone,
    failed,
    printing,
    week,
    openChanges,
  } = useDashboard();
  const [allPeople, setAllPeople] = useState(false);
  const head = (
    <WidgetHead
      id="week"
      title={t('projects.dashboard.week.title')}
      sub={t('projects.dashboard.week.since', { date: shortDay(locale, since) })}
    />
  );
  if (failed)
    return (
      <Widget id="week" span={full ? undefined : 's4'} part="wk-w" mini>
        {head}
        <LocalError text={t('projects.dashboard.failed.local')} />
        <p data-d="wk-equal wk-failed">{t('projects.dashboard.week.failed')}</p>
      </Widget>
    );
  const list = narrowed(rows, filters);
  const changes = week.changes;
  const finished = finishedSince(list, since);
  const delivered = deliveredOf(changes, rows, filters.health).length;
  const changeLimit = phone ? CHANGES_PHONE : CHANGES;
  const people = overdueByPerson(list, nameOf, new Intl.Collator(locale));
  const peopleLimit = phone ? PEOPLE_PHONE : PEOPLE;
  const overdueTotal = people.reduce((total, each) => total + each.count, 0);
  const most = Math.max(1, ...people.map((each) => each.count));
  // When every count is the same the bars say nothing: they are dropped, and a sentence says why (spec v1.6 §1.5).
  const equal = people.length > 1 && people.every((each) => each.count === people[0]?.count);
  const ahead = dueEvents(list, today, 14).filter((event) => !event.overdue);
  const lastOfWeek = addDays(today, WEEK_DAYS - 1);
  const inWeek = ahead.filter((event) => event.day <= lastOfWeek).length;
  const nameOfProject = (projectId: string): string =>
    list.find(({ row }) => row.projectId === projectId)?.row.name ?? '';
  return (
    <Widget id="week" span={full ? undefined : 's4'} part="wk-w">
      {head}
      <p data-d="ph-note">
        <Icon name="clock" />
        <span>{t('projects.dashboard.hero.noHistory')}</span>
      </p>
      <div data-d="wk1">
        <section aria-label={t('projects.dashboard.week.changed')}>
          <h3>
            {t('projects.dashboard.week.changed')}
            <span data-d="n">{t('projects.dashboard.ev.count', { count: changes.length })}</span>
          </h3>
          {/* The big figure opens the Finished list, as the hero's figure does (v1.7 §1.1). */}
          <button
            type="button"
            data-d="wk-big"
            onClick={(event) => {
              openDrill({ kind: 'finished', since }, finished, event.currentTarget);
            }}
          >
            <b>
              <CountUp value={finished} roll />
            </b>
            <span>
              {finished === 1
                ? t('projects.dashboard.week.finishedOne')
                : t('projects.dashboard.week.finished')}
              {delivered === 0 ? null : t('projects.dashboard.ev.delivered', { count: delivered })}
            </span>
          </button>
          <RecordedNote from={week.from} />
          {week.failed ? (
            <p data-d="wk-equal">{t('projects.dashboard.ev.failed')}</p>
          ) : changes.length === 0 ? (
            week.loading ? null : (
              <p data-d="wk-equal">{t('projects.dashboard.ev.none')}</p>
            )
          ) : (
            <>
              <ChangeSummary changes={changes} />
              <ChangeLines changes={changes} {...(printing ? {} : { limit: changeLimit })} />
            </>
          )}
          {changes.length > changeLimit && !printing ? (
            <button
              type="button"
              data-d="link wk-more"
              onClick={(event) => {
                openChanges(event.currentTarget);
              }}
            >
              {t('projects.dashboard.ev.showAll', { count: changes.length })}
            </button>
          ) : null}
        </section>
        <section aria-label={t('projects.dashboard.week.overdue')}>
          <h3>
            {t('projects.dashboard.week.overdue')}
            <span data-d="n">{t('projects.dashboard.items', { count: overdueTotal })}</span>
          </h3>
          {people.length === 0 ? (
            <p data-d="wk-equal">{t('projects.dashboard.week.noOverdue')}</p>
          ) : (
            (allPeople || printing ? people : people.slice(0, peopleLimit)).map((each, index) => {
              const person = personOf(each.assigneeId);
              const name = nameOf(each.assigneeId);
              return (
                <button
                  key={each.assigneeId ?? 'nobody'}
                  type="button"
                  data-d={dd('wk-person', equal && 'nobar')}
                  aria-label={t('projects.dashboard.week.personAria', { name, count: each.count })}
                  onClick={(event) => {
                    openDrill(
                      { kind: 'person', person: each.assigneeId },
                      each.count,
                      event.currentTarget,
                    );
                  }}
                >
                  {person === undefined ? (
                    <span data-d="nobody" aria-hidden="true">
                      <Icon name="user" />
                    </span>
                  ) : (
                    <Face name={person.displayName} username={person.username} size="sm" />
                  )}
                  <span data-d="nm">{name}</span>
                  {equal ? null : (
                    <span data-d="pb" aria-hidden="true">
                      <i
                        data-d="grow"
                        style={{
                          width: `${String((each.count / most) * 100)}%`,
                          ['--i' as string]: index,
                        }}
                      />
                    </span>
                  )}
                  {/* A space between the name and the count, which a grid draws nothing for: without it what is seen reads as
                      one word, which the button's name does not hold (WCAG 2.5.3). */}{' '}
                  <span data-d="c">{format.number(each.count)}</span>
                </button>
              );
            })
          )}
          {people.length > peopleLimit ? (
            <button
              type="button"
              data-d="link wk-more"
              aria-expanded={allPeople}
              onClick={() => {
                setAllPeople((open) => !open);
              }}
            >
              {allPeople
                ? t('projects.dashboard.chg.fewer')
                : t('projects.dashboard.week.morePeople', { count: people.length - peopleLimit })}
            </button>
          ) : null}
          {equal ? (
            <p data-d="wk-equal">
              {t('projects.dashboard.week.equal', { count: people[0]?.count ?? 0 })}
            </p>
          ) : null}
        </section>
        <section aria-label={t('projects.dashboard.week.next')}>
          <h3>
            {t('projects.dashboard.week.next')}
            {/* With no date ahead the line under says so: no "0 dates in 7 days" over "none in 14 days". */}
            {ahead.length === 0 ? null : (
              <span data-d="n">{t('projects.dashboard.week.inWeek', { count: inWeek })}</span>
            )}
          </h3>
          {ahead.length === 0 ? (
            <p data-d="wk-equal">{t('projects.dashboard.week.noNext')}</p>
          ) : (
            ahead.slice(0, NEXT_DATES).map((event) => (
              <button
                key={`${event.projectId}-${event.kind}-${event.label}`}
                type="button"
                data-d="wk-next"
                onClick={() => {
                  openProject(event.projectId);
                }}
              >
                <span data-d="d" aria-hidden="true">
                  <small>{weekday(locale, event.day)}</small>
                  <b>{format.number(Number(event.day.slice(8)))}</b>
                </span>
                <span data-d="a1">
                  <Glyph health={event.health} />
                  <span>{event.label}</span>
                </span>
                <span data-d="a2">
                  {t('projects.dashboard.week.nextLine', {
                    project: nameOfProject(event.projectId).split(' — ')[0] ?? '',
                    date: weekdayDay(locale, event.day),
                  })}
                </span>
              </button>
            ))
          )}
        </section>
        <div data-d="wk-foot2">
          <button type="button" data-d="link" onClick={startReview}>
            {t('projects.dashboard.week.startReview')}
          </button>
        </div>
      </div>
    </Widget>
  );
};
