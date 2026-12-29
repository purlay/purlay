/**
 * New project (design §6.10; D-366): a template — Simple list, Software team, Staged delivery, each said in a line — a name, a
 * lead and the dates, in one dialog. Disabled while it asks, so a double press makes one project; a refusal is said on the field
 * the server names and every value typed stays. Made, the project opens.
 *
 * A chunk of its own: only the address `projects/new` asks for it (the sidebar's `+`, the palette).
 */
import { useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  STAGED_DELIVERY_STAGE_DUE_DAYS,
  PROJECT_KEY_PATTERN,
  PROJECT_NAME_MAX,
  type WorkspaceMember,
} from '@purlay/types';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey, Translate } from '../../i18n/types';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { BegunNotice } from '../../ui/begun-notice';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { DayField } from './parts/day-field';
import { Face } from './parts/face';
import { FieldError, WorkInput, fieldClasses, fieldLabelClasses } from './parts/work-field';
import { WorkDialog } from './parts/work-dialog';
import { ActionButton, createLabels } from './parts/action-button';
import { useActionCycle } from './parts/action-cycle';
import { WorkButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { WorkMenu, WorkMenuChoice } from './parts/work-menu';
import { useWorkToast } from './parts/work-toast';
import { useCanEditProjects, useDescribeWorkFailure, useProjectsApi } from './projects-api';
import { shortDay } from './health-words';
import { useNewProject, useProjectKey, type TemplateId } from './new-project-form';
import { LateStages } from './new-project-late-stages';
import { characters, titleProblem } from './work-item-text';

/**
 * The shipped templates, in the design's order (the staged one first and chosen), each with the drawing on its card: bars of
 * the heights the design gives it, and what it makes, in the words of the server's template (`shipped-templates.ts`). Four
 * cards, as the design draws them; the third is Simple list until Event takes its place (design §6.33).
 */
const TEMPLATES = [
  {
    id: 'staged-delivery',
    art: ['h-2', 'h-4', 'h-5-5', 'h-7', 'h-5-5'],
    creates: 'projects.template.creates.stages',
    parts: [
      'projects.template.staged-delivery.stage1',
      'projects.template.staged-delivery.stage2',
      'projects.template.staged-delivery.stage3',
      'projects.template.staged-delivery.stage4',
      'projects.template.staged-delivery.stage5',
    ],
  },
  {
    id: 'software-team',
    art: ['h-7', 'h-5', 'h-3-5', 'h-5', 'h-2'],
    creates: 'projects.template.creates.statuses',
    parts: [
      'projects.template.software-team.status1',
      'projects.template.software-team.status2',
      'projects.template.software-team.status3',
      'projects.template.software-team.status4',
      'projects.template.software-team.status5',
      'projects.template.software-team.status6',
    ],
  },
  {
    id: 'simple-list',
    art: ['h-2', 'h-2', 'h-2', 'h-2', 'h-2'],
    creates: null,
    parts: [],
  },
  {
    id: 'blank',
    art: ['h-2', 'h-2', 'h-2', 'h-2', 'h-2'],
    creates: null,
    parts: [],
  },
] as const satisfies readonly {
  readonly id: TemplateId;
  readonly art: readonly string[];
  readonly creates:
    'projects.template.creates.stages' | 'projects.template.creates.statuses' | null;
  readonly parts: readonly PlainKey[];
}[];

/**
 * The server's own words for a refused key name why: a key another project of the workspace holds is said as that, any
 * other refusal of the key as the rule a key follows. Its words are English and for a log; the person reads the catalogue's.
 */
const TAKEN_KEY = /has this key/i;
const keyRefusal = (t: Translate, serverWords: string): string =>
  TAKEN_KEY.test(serverWords)
    ? t('projects.newProject.keyTaken')
    : t('projects.newProject.keyInvalid');

const KEY = new RegExp(PROJECT_KEY_PATTERN);

/** What is wrong with a name, said beside its field: a title's rules, at a project's length. */
export const nameReason = (t: Translate, name: string, tried: boolean): string | null => {
  const problem = titleProblem(name);
  const count = characters(name.trim());
  if (count > PROJECT_NAME_MAX)
    return t('projects.newProject.name.tooLong', { max: PROJECT_NAME_MAX, count });
  if (problem === null || problem === 'tooLong') return null;
  if (problem === 'empty') return tried ? t('projects.newProject.name.empty') : null;
  return t('projects.newProject.name.invalid');
};

type FieldName = 'name' | 'key' | 'leadId' | 'startsOn' | 'dueOn' | 'templateId';

/** A template as a radio card: its drawing, its name, its line; the chosen one edged in the accent, with a tick. */
const TemplateCard = ({
  template,
  chosen,
  onChoose,
}: {
  readonly template: (typeof TEMPLATES)[number];
  readonly chosen: boolean;
  readonly onChoose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      onClick={onChoose}
      className={cn(
        'relative flex min-h-template flex-col gap-2 rounded-card border-hairline p-3 text-left shadow-card transition duration-hover ease-standard',
        chosen
          ? 'border-accent bg-accent-soft shadow-selected-template'
          : 'border-table-border bg-table-surface hover:border-edge-strong',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-3 right-3 inline-grid size-5 place-items-center rounded-pill bg-accent text-on-accent transition duration-opening ease-spring',
          !chosen && 'mark-hidden',
        )}
      >
        <WorkGlyph name="check" size="xs" className="glyph-check" />
      </span>
      <span aria-hidden="true" className="flex h-7 items-end gap-0-75">
        {template.art.map((height, at) => (
          <i
            key={String(at)}
            className={cn(
              'flex-1 rounded-pill',
              height,
              chosen ? 'bg-template-art-on' : 'bg-table-divider',
            )}
          />
        ))}
      </span>
      <b className="text-counter font-semibold text-ink">{t(`projects.template.${template.id}`)}</b>
      <span className="text-card-line text-ink-tertiary">
        {t(`projects.template.${template.id}.about`)}
      </span>
    </button>
  );
};

/** The lead as the design's select-like field: the face, the name, "(you)", a chevron; a menu of the members. */
export const LeadPicker = ({
  lead,
  me,
  members,
  onChange,
}: {
  readonly lead: string;
  readonly me: string;
  readonly members: readonly WorkspaceMember[];
  readonly onChange: (lead: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const chosen = members.find((member) => member.user.id === lead)?.user;
  return (
    <WorkMenu
      trigger={
        <button type="button" className={cn(fieldClasses, 'flex items-center gap-2 text-left')}>
          {/* Named by what it shows, the field's name before it (WCAG 2.5.3, label in name). */}
          <VisuallyHidden>{`${t('projects.newProject.lead')}: `}</VisuallyHidden>
          {chosen === undefined ? (
            <span className="text-ink-tertiary">{t('projects.overview.lead.none')}</span>
          ) : (
            <>
              <Face name={chosen.displayName} username={chosen.username} size="sm" />
              <span className="min-w-0 truncate">{chosen.displayName}</span>
              {chosen.id === me ? (
                <span className="text-ink-tertiary">{t('projects.newProject.you')}</span>
              ) : null}
            </>
          )}
          <WorkGlyph name="chevron" className="ml-auto text-ink-tertiary" />
        </button>
      }
    >
      <WorkMenuChoice
        checked={lead === ''}
        onSelect={() => {
          onChange('');
        }}
      >
        {t('projects.overview.lead.none')}
      </WorkMenuChoice>
      {members.map((member) => (
        <WorkMenuChoice
          key={member.user.id}
          checked={lead === member.user.id}
          mark={<Face name={member.user.displayName} username={member.user.username} size="sm" />}
          onSelect={() => {
            onChange(member.user.id);
          }}
        >
          {member.user.displayName}
        </WorkMenuChoice>
      ))}
    </WorkMenu>
  );
};

const NewProjectForm = ({ onClose }: { readonly onClose: () => void }): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { navigate } = useRoute();
  const { show } = useWorkToast();
  const describe = useDescribeWorkFailure();
  const members = useMembers(workspace.id).data ?? [];
  const nameId = useId();
  const keyId = useId();
  const startId = useId();
  const dueId = useId();
  const startErrorId = useId();
  const dueErrorId = useId();
  const nameErrorId = useId();
  const keyErrorId = useId();
  const templatesLabel = useId();
  const begun = useNewProject();
  const { template, name, ownKey, start, due } = begun.draft;
  const nameField = useRef<HTMLInputElement>(null);
  const [lead, setLead] = useState(user.id);
  const [tried, setTried] = useState(false);
  const cycle = useActionCycle();
  const [refused, setRefused] = useState<{ field: FieldName | null; words: string } | null>(null);
  const { key, taken: keyTaken } = useProjectKey(begun.draft);
  const nameSaid = nameReason(t, name, tried) ?? (refused?.field === 'name' ? refused.words : null);
  const keySaid =
    key !== '' && !KEY.test(key)
      ? t('projects.newProject.keyInvalid')
      : keyTaken
        ? t('projects.newProject.keyTaken')
        : refused?.field === 'key'
          ? refused.words
          : null;
  const ready = nameReason(t, name, true) === null && keySaid === null;
  const chosen = TEMPLATES.find((each) => each.id === template) ?? TEMPLATES[0];

  /** Back on the Overview, once Created has shown. */
  const leave = (): void => {
    navigate(href('projectsOverview', { slug: workspace.slug }));
  };

  /** Asks the server for the project; settles once it has answered, for Create project to show. A refusal is said by its field. */
  const make = (): Promise<void> => {
    setRefused(null);
    const making = begun.press();
    return api
      .createProject(workspace.id, {
        templateId: template,
        name: name.trim(),
        // Only a key the person wrote is sent: the one suggested from the name is left to the server, which makes one no
        // other project of the workspace holds.
        ...(ownKey === null || ownKey === '' ? {} : { key: ownKey }),
        leadId: lead === '' ? null : lead,
        startsOn: start,
        dueOn: due,
      })
      .then(async (project) => {
        making.made();
        await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
        // Back on the Overview, where the new project takes its place among the others, with Open beside its name (the
        // owner's answer, 2026-12-02; design §12 question 19).
        const stages = template === 'staged-delivery' ? STAGED_DELIVERY_STAGE_DUE_DAYS.length : 0;
        show({
          glyph: 'check',
          message: t('projects.newProject.created', { name: name.trim() }),
          ...(stages === 0 || start === null
            ? {}
            : {
                detail: t('projects.newProject.createdStages', {
                  count: stages,
                  start: shortDay(locale, start),
                }),
              }),
          actionLabel: t('projects.newProject.open'),
          onAction: (): void => {
            navigate(href('project', { slug: workspace.slug, projectId: project.id }));
          },
        });
      })
      .catch((failure: unknown) => {
        const field =
          isApiError(failure) && failure.code === 'VALIDATION_FAILED'
            ? ((['name', 'key', 'leadId', 'startsOn', 'dueOn', 'templateId'] as const).find(
                (each) => each in failure.fields,
              ) ?? null)
            : null;
        setRefused({
          field,
          words:
            field === 'key' && isApiError(failure)
              ? keyRefusal(t, failure.fields['key'] ?? '')
              : describe(failure),
        });
        throw failure;
      });
  };

  const create = (): void => {
    setTried(true);
    // A second Create project while the first is on its way is ignored (the cycle's), so the project is made once.
    if (ready) cycle.press(make, leave);
  };

  return (
    <WorkDialog
      onClose={onClose}
      title={t('projects.newProject.title')}
      description={t('projects.newProject.about')}
      closeLabel={t('common.close')}
      note={template === 'staged-delivery' ? t('projects.newProject.stagesNote') : null}
      footer={
        <>
          <WorkButton
            height="primary"
            onClick={() => {
              begun.done();
              onClose();
            }}
          >
            {t('common.cancel')}
          </WorkButton>
          <ActionButton
            cycle={cycle}
            disabled={!ready}
            labels={createLabels(t)}
            work={make}
            afterDone={leave}
            toastSaysDone
          >
            {t('projects.newProject.create')}
          </ActionButton>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          create();
        }}
      >
        <span id={templatesLabel} className={fieldLabelClasses}>
          {t('projects.newProject.template')}
        </span>
        <div
          role="radiogroup"
          aria-labelledby={templatesLabel}
          // Four templates fill a row of four; two by two below the laptop width, as the design draws them.
          className="grid grid-cols-4 gap-3 max-laptop:grid-cols-2"
        >
          {TEMPLATES.map((each) => (
            <TemplateCard
              key={each.id}
              template={each}
              chosen={template === each.id}
              onChoose={() => {
                begun.change({ template: each.id });
              }}
            />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-meta-loose text-ink-tertiary">
          {chosen.creates === null ? (
            t(`projects.template.${chosen.id}.preview`)
          ) : (
            <>
              {t(chosen.creates, { count: chosen.parts.length })}
              {chosen.parts.map((part) => (
                <span
                  key={part}
                  className="inline-flex h-pill-sm items-center rounded-pill bg-surface-well pr-1-75 pl-2 text-pill-small whitespace-nowrap text-ink-secondary"
                >
                  {t(part)}
                </span>
              ))}
            </>
          )}
        </div>
        <label className={fieldLabelClasses} htmlFor={nameId}>
          {t('projects.newProject.name')}
        </label>
        <WorkInput
          ref={nameField}
          id={nameId}
          value={name}
          autoComplete="off"
          placeholder={t('projects.newProject.namePlaceholder')}
          invalid={nameSaid !== null}
          {...(nameSaid === null ? {} : { 'aria-describedby': nameErrorId })}
          onChange={(event) => {
            begun.change({ name: event.target.value });
            if (refused?.field === 'name') setRefused(null);
          }}
        />
        {nameSaid === null ? null : <FieldError id={nameErrorId}>{nameSaid}</FieldError>}
        <BegunNotice
          back={begun.back}
          className="mt-3"
          onClear={() => {
            begun.clear();
            nameField.current?.focus();
          }}
        />
        <div className="grid grid-cols-2 gap-x-4 max-phone:grid-cols-1">
          <div>
            <span className={fieldLabelClasses}>{t('projects.newProject.lead')}</span>
            <LeadPicker lead={lead} me={user.id} members={members} onChange={setLead} />
          </div>
          <div>
            <label className={fieldLabelClasses} htmlFor={keyId}>
              {t('projects.newProject.key')}
            </label>
            <WorkInput
              id={keyId}
              value={key}
              autoComplete="off"
              spellCheck={false}
              placeholder={t('projects.newProject.keyPlaceholder')}
              invalid={keySaid !== null}
              {...(keySaid === null ? {} : { 'aria-describedby': keyErrorId })}
              onChange={(event) => {
                begun.change({
                  ownKey: event.target.value.toLocaleUpperCase('en-US').replace(/\s/g, ''),
                });
                if (refused?.field === 'key') setRefused(null);
              }}
            />
            {keySaid === null ? null : <FieldError id={keyErrorId}>{keySaid}</FieldError>}
          </div>
          <div>
            <label className={fieldLabelClasses} htmlFor={startId}>
              {t('projects.newProject.start')}
            </label>
            {/* A start after the due date is refused in the picker with the reason, as an item's is in its panel. */}
            <DayField
              id={startId}
              label={t('projects.newProject.start')}
              value={start}
              max={due ?? undefined}
              range={{ from: start, to: due }}
              refusal={t('projects.panel.startAfterDue')}
              invalid={refused?.field === 'startsOn'}
              describedBy={refused?.field === 'startsOn' ? startErrorId : undefined}
              onChange={(day) => {
                begun.change({ start: day });
              }}
            />
            {refused?.field === 'startsOn' ? (
              <FieldError id={startErrorId}>{refused.words}</FieldError>
            ) : null}
          </div>
          <div>
            <label className={fieldLabelClasses} htmlFor={dueId}>
              {t('projects.newProject.due')}
            </label>
            <DayField
              id={dueId}
              label={t('projects.newProject.due')}
              value={due}
              min={start ?? undefined}
              range={{ from: start, to: due }}
              refusal={t('projects.panel.startAfterDue')}
              invalid={refused?.field === 'dueOn'}
              describedBy={refused?.field === 'dueOn' ? dueErrorId : undefined}
              onChange={(day) => {
                begun.change({ due: day });
              }}
            />
            {refused?.field === 'dueOn' ? (
              <FieldError id={dueErrorId}>{refused.words}</FieldError>
            ) : null}
          </div>
        </div>
        {template === 'staged-delivery' ? <LateStages start={start} due={due} /> : null}
        {refused !== null &&
          refused.field !== 'name' &&
          refused.field !== 'key' &&
          refused.field !== 'startsOn' &&
          refused.field !== 'dueOn' && (
            <FieldError>{`${t('projects.newProject.failed')} ${refused.words}`}</FieldError>
          )}
        {/* Enter in a field makes the project, as the footer's button does. */}
        <button type="submit" hidden>
          {t('projects.newProject.create')}
        </button>
      </form>
    </WorkDialog>
  );
};

/** A guest only reads projects (design §6.7): the address alone opens the dialog, and it says so in place of a form. */
const NewProjectDialog = ({ onClose }: { readonly onClose: () => void }): React.JSX.Element => {
  const { t } = useI18n();
  if (useCanEditProjects()) return <NewProjectForm onClose={onClose} />;
  return (
    <WorkDialog
      onClose={onClose}
      title={t('projects.newProject.title')}
      description={t('projects.newProject.guest')}
      closeLabel={t('common.close')}
      footer={
        <WorkButton height="primary" onClick={onClose}>
          {t('projects.newProject.guestBack')}
        </WorkButton>
      }
    >
      {null}
    </WorkDialog>
  );
};

export default NewProjectDialog;
