/** The item panel's properties (`item-panel.tsx`): status, assignee, due, start, estimate, priority, labels and stage, each changed in place. */
import {
  itemKeyOf,
  labelsWorn,
  type ProjectStatus,
  type SnapshotItem,
  type WorkItemPriority,
} from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { cn } from '../../ui/cn';
import { StatusGlyph } from '../../ui/status-glyph';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { timeWords } from './estimate';
import { daysFrom } from './health-words';
import { DayField, EstimateField, Prop, propButtonClasses, usePropEditor } from './item-fields';
import { statusLook } from './item-sub-items';
import { BlockedChip, BlocksChip } from './parts/blocked-chip';
import { ItemLabelPicker } from './labels/item-label-picker';
import { Face } from './parts/face';
import { LabelMark } from './parts/label-chip';
import { PersonPicker } from './parts/person-picker';
import { DOT_TEXT, PILL_HOVER, PRIORITIES_MOST_FIRST, PriorityMark, pillLook } from './parts/pill';
import { PlacePicker } from './parts/place-picker';
import { BAND_PRESS } from './parts/work-button';
import { WorkMenu, WorkMenuChoice, WorkMenuGroup } from './parts/work-menu';
import { statusOfKey } from './project-work';
import type { knownPeople } from './projects-api';
import type { ItemEdits, PanelSave } from './use-item-edits';
import type { ItemPlaces } from './use-item-places';
import { useSaveField } from './use-save-field';
import type { ProjectWork } from './views/project-views';

/** The item a property is of, and how the panel changes it. */
export interface PropertyOf {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
  readonly canEdit: boolean;
  readonly edits: ItemEdits;
}

type People = NonNullable<ReturnType<typeof knownPeople>>;

export const StatusProperty = ({
  work,
  item,
  canEdit,
  edits,
  open,
  onOpenChange,
  onMove,
}: PropertyOf & {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onMove: (item: SnapshotItem, to: ProjectStatus) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { statuses } = work.project;
  const look = statusLook(work, item.statusId);
  const blockers = work.blockedBy.get(item.id)?.count ?? 0;
  const blocks = work.blocks.get(item.id) ?? 0;
  const choose = (statusId: string): void => {
    const chosen = statuses.find((each) => each.id === statusId);
    if (chosen === undefined || chosen.id === item.statusId) return;
    onMove(item, chosen);
  };
  return (
    <Prop glyph="task" label={t('projects.panel.status')}>
      {canEdit ? (
        <WorkMenu
          label={t('projects.panel.status')}
          open={open}
          onOpenChange={(opened) => {
            if (opened) edits.begin('statusId');
            onOpenChange(opened);
          }}
          // On the menu itself, so a number key reaches it however it was opened: a click focuses the menu, not
          // a choice.
          onKeyDown={(event) => {
            const chosen = statusOfKey(statuses, event.key);
            if (chosen !== undefined) {
              event.preventDefault();
              choose(chosen.id);
              onOpenChange(false);
            }
          }}
          trigger={
            <button
              type="button"
              data-status-pill={look.shape}
              aria-label={t('projects.work.statusOf', {
                title: item.title,
                status: look.name,
              })}
              className={cn(
                pillLook(look.hue, 'md'),
                PILL_HOVER,
                // 24 drawn, pressed over a control's 32 round it, a finger's 44 on a phone.
                BAND_PRESS,
                'after:inset-x-0',
              )}
            >
              <StatusGlyph shape={look.shape} />
              {look.name}
            </button>
          }
        >
          <>
            <WorkMenuGroup label={t('projects.panel.status')}>
              {statuses.map((each, at) => {
                const shape = statusLook(work, each.id);
                return (
                  <WorkMenuChoice
                    key={each.id}
                    checked={each.id === item.statusId}
                    {...(at < 9 ? { shortcut: String(at + 1) } : {})}
                    mark={
                      <span className={DOT_TEXT[shape.hue]}>
                        <StatusGlyph shape={shape.shape} size="sm" />
                      </span>
                    }
                    onSelect={() => {
                      choose(each.id);
                    }}
                  >
                    {each.name}
                  </WorkMenuChoice>
                );
              })}
            </WorkMenuGroup>
          </>
        </WorkMenu>
      ) : (
        <span className={pillLook(look.hue, 'md')}>
          <StatusGlyph shape={look.shape} />
          {look.name}
        </span>
      )}
      {/* What it waits on, beside its status (G2 design §3.2); the Dependencies below name them. */}
      {blockers > 0 ? <BlockedChip itemId={item.id} count={blockers} className="ml-2" /> : null}
      {blocks > 0 ? <BlocksChip count={blocks} className="ml-2" /> : null}
      {edits.changedBy('statusId')}
    </Prop>
  );
};

/** Whom an item is given to, as the panel's picker saves it. */
const assigneeSave = (
  t: Translate,
  was: string | null,
  to: string | null,
  people: People,
): PanelSave => {
  const [shown, back] = [{ assigneeId: to }, { assigneeId: was }];
  const name = people.find((person) => person.id === to)?.displayName;
  return {
    shown,
    back,
    sent: shown,
    sentBack: back,
    said: (key) =>
      name === undefined
        ? t('projects.board.unassigned', { key })
        : t('projects.board.assignedTo', { key, name }),
  };
};

export const AssigneeProperty = ({
  work,
  item,
  canEdit,
  edits,
  people,
}: PropertyOf & { readonly people: People }): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const assignee = people.find((person) => person.id === item.assigneeId);
  const words =
    assignee === undefined ? (
      <span className="text-ink-tertiary">
        {item.assigneeId === null ? t('projects.items.nobody') : t('projects.items.assignedFormer')}
      </span>
    ) : (
      <>
        <Face name={assignee.displayName} username={assignee.username} size="sm" />
        {assignee.displayName}
      </>
    );
  return (
    <Prop glyph="user" label={t('projects.panel.assignee')}>
      {canEdit ? (
        <PersonPicker
          label={t('projects.panel.assignee')}
          members={work.members}
          meId={user.id}
          leadId={work.project.leadId}
          value={item.assigneeId}
          people={people}
          onOpen={() => {
            edits.begin('assigneeId');
          }}
          onClose={() => {
            edits.end('assigneeId');
          }}
          onChange={(assigneeId) => {
            if (assigneeId !== item.assigneeId)
              edits.save(item, (now) => assigneeSave(t, now.assigneeId, assigneeId, people));
          }}
          trigger={
            <button type="button" className={propButtonClasses}>
              {words}
            </button>
          }
        />
      ) : (
        <span className="inline-flex items-center gap-2">{words}</span>
      )}
      {edits.changedBy('assigneeId')}
    </Prop>
  );
};

/** The due date and the start, each held to the other: a start after the due date is refused here, not sent. */
export const DayProperties = ({
  work,
  item,
  canEdit,
  edits,
  dueAsked,
  onRefused,
}: PropertyOf & {
  /** When the panel was asked to open on the due date (the item menu's Change due date). */
  readonly dueAsked: number | undefined;
  readonly onRefused: (words: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const saveField = useSaveField({ work, item, edits });
  const overdue =
    item.state !== 'done' && item.dueOn !== null && item.dueOn < work.today
      ? daysFrom(item.dueOn, work.today)
      : 0;
  return (
    <>
      <Prop glyph="calendar" label={t('projects.panel.due')}>
        <DayField
          label={t('projects.panel.due')}
          day={item.dueOn}
          today={work.today}
          min={item.startsOn ?? undefined}
          range={{ from: item.startsOn, to: item.dueOn }}
          refusal={t('projects.panel.startAfterDue')}
          {...(dueAsked === undefined ? {} : { asked: dueAsked })}
          readOnly={!canEdit}
          late={overdue > 0}
          after={
            overdue > 0 ? (
              <span className="font-normal text-ink-tertiary">
                {t('projects.panel.overdueDays', { count: overdue })}
              </span>
            ) : null
          }
          onBegin={() => {
            edits.begin('dueOn');
          }}
          onEnd={() => {
            edits.end('dueOn');
          }}
          onChange={(dueOn) => {
            if (dueOn !== null && item.startsOn !== null && dueOn < item.startsOn) {
              onRefused(t('projects.panel.startAfterDue'));
              return;
            }
            saveField({ column: 'due', day: dueOn });
          }}
        />
        {edits.changedBy('dueOn')}
      </Prop>
      <Prop glyph="calendar" label={t('projects.panel.start')}>
        <DayField
          label={t('projects.panel.start')}
          day={item.startsOn}
          today={work.today}
          max={item.dueOn ?? undefined}
          range={{ from: item.startsOn, to: item.dueOn }}
          refusal={t('projects.panel.startAfterDue')}
          readOnly={!canEdit}
          late={false}
          after={null}
          onBegin={() => {
            edits.begin('startsOn');
          }}
          onEnd={() => {
            edits.end('startsOn');
          }}
          onChange={(startsOn) => {
            if (startsOn !== null && item.dueOn !== null && startsOn > item.dueOn) {
              onRefused(t('projects.panel.startAfterDue'));
              return;
            }
            saveField({ column: 'start', day: startsOn });
          }}
        />
        {edits.changedBy('startsOn')}
      </Prop>
    </>
  );
};

/** The estimate, and beside it what the sub-items' add to. */
export const EstimateProperty = ({ work, item, canEdit, edits }: PropertyOf): React.JSX.Element => {
  const { t } = useI18n();
  const saveField = useSaveField({ work, item, edits });
  const under = work.items.flatMap((each) =>
    each.parentId !== item.id || each.estimateMinutes === null ? [] : [each.estimateMinutes],
  );
  return (
    <Prop glyph="clock" label={t('projects.panel.estimate')}>
      <EstimateField
        minutes={item.estimateMinutes}
        readOnly={!canEdit}
        after={
          under.length > 0 ? (
            <span className="text-ink-tertiary">
              {t('projects.panel.subItemsAdd', {
                time: timeWords(
                  t,
                  under.reduce((sum, each) => sum + each, 0),
                ),
              })}
            </span>
          ) : null
        }
        onBegin={() => {
          edits.begin('estimateMinutes');
        }}
        onEnd={() => {
          edits.end('estimateMinutes');
        }}
        onChange={(estimateMinutes) => {
          saveField({ column: 'estimate', minutes: estimateMinutes });
        }}
      />
      {edits.changedBy('estimateMinutes')}
    </Prop>
  );
};

export const PriorityProperty = ({ work, item, canEdit, edits }: PropertyOf): React.JSX.Element => {
  const { t } = useI18n();
  const saveField = useSaveField({ work, item, edits });
  const { priority } = item;
  const mark = (
    <>
      <PriorityMark priority={priority} label={t(`projects.priority.${priority}`)} />
      {priority === 'none' && <VisuallyHidden>{t('projects.priority.none')}</VisuallyHidden>}
    </>
  );
  return (
    <Prop glyph="signal" label={t('projects.panel.priority')}>
      {canEdit ? (
        <WorkMenu
          label={t('projects.panel.priority')}
          onOpenChange={(open) => {
            if (open) edits.begin('priority');
            else edits.end('priority');
          }}
          trigger={
            <button type="button" className={propButtonClasses}>
              {mark}
            </button>
          }
        >
          {PRIORITIES_MOST_FIRST.map((each: WorkItemPriority) => (
            <WorkMenuChoice
              key={each}
              checked={priority === each}
              onSelect={() => {
                saveField({ column: 'priority', priority: each });
              }}
            >
              {t(`projects.priority.${each}`)}
            </WorkMenuChoice>
          ))}
        </WorkMenu>
      ) : (
        <span className="inline-flex items-center">{mark}</span>
      )}
      {edits.changedBy('priority')}
    </Prop>
  );
};

/** The labels the item wears, each its dot and name, in its order (D-528): chosen in the picker its List cell opens. */
export const LabelsProperty = ({ work, item, canEdit, edits }: PropertyOf): React.JSX.Element => {
  const { t } = useI18n();
  const saveField = useSaveField({ work, item, edits });
  const { workspace } = useWorkspace();
  const { editing, open, close, button } = usePropEditor();
  const worn = labelsWorn(item, work.labels);
  const name = t('projects.list.column.labels');
  const shown =
    worn.length === 0 ? (
      <span className="text-ink-tertiary">{t('projects.list.noLabels')}</span>
    ) : (
      <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
        {worn.map((label) => (
          <LabelMark key={label.id} label={label} />
        ))}
      </span>
    );
  return (
    <Prop glyph="tag" label={name}>
      {/* A project's labels are its own: an item in no project wears none, and its row says so, as Stage's does. */}
      {canEdit && !work.noProject ? (
        // The pull-left is the wrapper's, as a field's value has it (`fields/item-fields-section.tsx`).
        <span className="relative -ml-2 flex min-w-0">
          <button
            ref={button}
            type="button"
            aria-label={`${name}: ${worn.map((label) => label.name).join(', ') || t('projects.list.noLabels')}`}
            {...(editing ? { 'data-state': 'open' } : {})}
            data-labels=""
            onClick={() => {
              edits.begin('labelRefs');
              open();
            }}
            className={cn(propButtonClasses, 'ml-0 max-w-full')}
          >
            {shown}
          </button>
          {editing ? (
            <ItemLabelPicker
              item={item}
              itemKey={itemKeyOf(work.project.key, item.number)}
              work={work}
              workspaceId={workspace.id}
              trigger={<span aria-hidden="true" className="pointer-events-none absolute inset-0" />}
              onChoose={(labelIds) => {
                saveField({ column: 'labels', labelIds });
              }}
              onEnd={() => {
                close();
                edits.end('labelRefs');
              }}
            />
          ) : null}
        </span>
      ) : (
        shown
      )}
      {edits.changedBy('labelRefs')}
    </Prop>
  );
};

/** The stage the item is in, chosen here for an item that is in one or in none; one deeper moves by More's Move under…. */
export const StageProperty = ({
  work,
  item,
  edits,
  stage,
  changeable,
  places,
  onMove,
}: Omit<PropertyOf, 'canEdit'> & {
  readonly stage: SnapshotItem | undefined;
  readonly changeable: boolean;
  readonly places: ItemPlaces;
  readonly onMove: (item: SnapshotItem, parent: SnapshotItem | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const words =
    stage === undefined ? (
      <span className="text-ink-tertiary">—</span>
    ) : (
      <span className="inline-flex h-pill items-center rounded-pill bg-surface-well pr-2-25 pl-2 text-pill whitespace-nowrap text-ink-secondary">
        {stage.title}
      </span>
    );
  return (
    <Prop glyph="flag" label={t('projects.panel.stage')}>
      {changeable ? (
        <PlacePicker
          label={t('projects.panel.stage')}
          projectKey={work.project.key}
          places={places.listed.filter((place) => place.stage)}
          onOpenChange={(open) => {
            if (open) {
              places.ask();
              edits.begin('parentId');
            } else edits.end('parentId');
          }}
          outLabel={places.outLabel}
          value={stage?.id ?? null}
          onChange={(parentId) => {
            if (parentId === item.parentId) return;
            onMove(item, parentId === null ? null : (places.placeById(parentId) ?? null));
          }}
          trigger={
            <button
              type="button"
              aria-label={`${t('projects.panel.stage')}: ${stage?.title ?? t('projects.place.noneShort')}`}
              className={propButtonClasses}
            >
              {words}
            </button>
          }
        />
      ) : (
        words
      )}
    </Prop>
  );
};
