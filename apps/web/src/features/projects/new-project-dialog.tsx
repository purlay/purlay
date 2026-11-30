/**
 * New project (design §6.10; D-366): a template — Simple list, Software team, Staged delivery, each said in a line — a name, a
 * lead and the dates, in one dialog. Disabled while it asks, so a double press makes one project; a refusal is said on the field
 * the server names and every value typed stays. Made, the project opens.
 *
 * A chunk of its own: only the address `projects/new` asks for it (the sidebar's `+`, the palette).
 */
import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { PROJECT_KEY_PATTERN, PROJECT_NAME_MAX, projectKeyFrom } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey, Translate } from '../../i18n/types';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { Dialog } from '../../ui/dialog';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { Face } from './parts/face';
import { FieldError, WorkInput, fieldClasses, fieldLabelClasses } from './parts/work-field';
import { WorkButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { WorkMenu, WorkMenuChoice } from './parts/work-menu';
import { useProjectsApi } from './projects-api';
import { characters, titleProblem } from './work-item-text';

/**
 * The shipped templates, in the design's order (the staged one first and chosen), each with the drawing on its card: bars of
 * the heights the design gives it, and what it makes, in the words of the server's template (`shipped-templates.ts`).
 */
const TEMPLATES = [
  {
    id: 'staged-delivery',
    art: ['h-2-5', 'h-4', 'h-5-5', 'h-7', 'h-5-5'],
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
    art: ['h-7', 'h-5', 'h-3-5', 'h-5', 'h-2-5'],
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
] as const satisfies readonly {
  readonly id: string;
  readonly art: readonly string[];
  readonly creates:
    'projects.template.creates.stages' | 'projects.template.creates.statuses' | null;
  readonly parts: readonly PlainKey[];
}[];

type TemplateId = (typeof TEMPLATES)[number]['id'];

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
        'relative flex min-h-template flex-col gap-2 rounded-2xl border-hairline p-3 text-left shadow-card transition duration-hover ease-standard',
        chosen
          ? 'border-accent bg-accent-soft shadow-selected-template'
          : 'border-table-border bg-table-surface hover:border-edge-strong',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-2-5 right-2-5 inline-grid size-4-5 place-items-center rounded-pill bg-accent text-on-accent transition duration-opening ease-spring',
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
              'flex-1 rounded-bar',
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

export const NewProjectDialog = ({
  onClose,
}: {
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { navigate } = useRoute();
  const describe = useDescribeFailure();
  const members = useMembers(workspace.id).data ?? [];
  const nameId = useId();
  const keyId = useId();
  const startId = useId();
  const dueId = useId();
  const dueErrorId = useId();
  const nameErrorId = useId();
  const keyErrorId = useId();
  const templatesLabel = useId();
  const [template, setTemplate] = useState<TemplateId>('staged-delivery');
  const [name, setName] = useState('');
  // The key follows the name until the person writes one of their own.
  const [ownKey, setOwnKey] = useState<string | null>(null);
  const [lead, setLead] = useState(user.id);
  const [start, setStart] = useState('');
  const [due, setDue] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<{ field: FieldName | null; words: string } | null>(null);
  const key = ownKey ?? (name.trim() === '' ? '' : projectKeyFrom(name));
  const nameSaid = nameReason(t, name, tried) ?? (refused?.field === 'name' ? refused.words : null);
  const keySaid =
    key !== '' && !KEY.test(key)
      ? t('projects.newProject.keyInvalid')
      : refused?.field === 'key'
        ? refused.words
        : null;
  const datesSaid =
    start !== '' && due !== '' && due < start ? t('projects.newProject.dueBeforeStart') : null;
  const ready = nameReason(t, name, true) === null && keySaid === null && datesSaid === null;
  const chosen = TEMPLATES.find((each) => each.id === template) ?? TEMPLATES[0];
  const leadMember = members.find((member) => member.user.id === lead)?.user;

  const create = (): void => {
    setTried(true);
    if (busy || !ready) return;
    setBusy(true);
    setRefused(null);
    api
      .createProject(workspace.id, {
        templateId: template,
        name: name.trim(),
        ...(key === '' ? {} : { key }),
        leadId: lead === '' ? null : lead,
        startsOn: start === '' ? null : start,
        dueOn: due === '' ? null : due,
      })
      .then(async (project) => {
        await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
        navigate(href('project', { slug: workspace.slug, projectId: project.id }));
      })
      .catch((failure: unknown) => {
        const field =
          isApiError(failure) && failure.code === 'VALIDATION_FAILED'
            ? ((['name', 'key', 'leadId', 'startsOn', 'dueOn', 'templateId'] as const).find(
                (each) => each in failure.fields,
              ) ?? null)
            : null;
        setRefused({ field, words: describe(failure) });
        setBusy(false);
      });
  };

  return (
    <Dialog
      open
      size="work"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('projects.newProject.title')}
      description={t('projects.newProject.about')}
      closeLabel={t('common.close')}
      note={template === 'staged-delivery' ? t('projects.newProject.stagesNote') : null}
      footer={
        <>
          <WorkButton onClick={onClose}>{t('common.cancel')}</WorkButton>
          <WorkButton
            tier="primary"
            disabled={!ready || busy}
            aria-busy={busy || undefined}
            onClick={create}
          >
            {t('projects.newProject.create')}
          </WorkButton>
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
          className="grid grid-cols-3 gap-2-5 max-laptop:grid-cols-2"
        >
          {TEMPLATES.map((each) => (
            <TemplateCard
              key={each.id}
              template={each}
              chosen={template === each.id}
              onChoose={() => {
                setTemplate(each.id);
              }}
            />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1-5 text-meta-loose text-ink-tertiary">
          {chosen.creates === null ? (
            t('projects.template.simple-list.preview')
          ) : (
            <>
              {t(chosen.creates, { count: chosen.parts.length })}
              {chosen.parts.map((part) => (
                <span
                  key={part}
                  className="inline-flex h-pill-sm items-center rounded-pill bg-surface-well pr-1-75 pl-1-5 text-pill-small whitespace-nowrap text-ink-secondary"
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
          id={nameId}
          value={name}
          autoComplete="off"
          placeholder={t('projects.newProject.namePlaceholder')}
          invalid={nameSaid !== null}
          {...(nameSaid === null ? {} : { 'aria-describedby': nameErrorId })}
          onChange={(event) => {
            setName(event.target.value);
            if (refused?.field === 'name') setRefused(null);
          }}
        />
        {nameSaid === null ? null : <FieldError id={nameErrorId}>{nameSaid}</FieldError>}
        <div className="grid grid-cols-2 gap-x-4 max-phone:grid-cols-1">
          <div>
            <span className={fieldLabelClasses}>{t('projects.newProject.lead')}</span>
            <WorkMenu
              trigger={
                <button
                  type="button"
                  aria-label={`${t('projects.newProject.lead')}: ${leadMember?.displayName ?? t('projects.overview.lead.none')}`}
                  className={cn(fieldClasses, 'flex items-center gap-2 text-left')}
                >
                  {leadMember === undefined ? (
                    <span className="text-ink-tertiary">{t('projects.overview.lead.none')}</span>
                  ) : (
                    <>
                      <Face
                        name={leadMember.displayName}
                        username={leadMember.username}
                        size="sm"
                      />
                      <span className="min-w-0 truncate">{leadMember.displayName}</span>
                      {leadMember.id === user.id ? (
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
                  setLead('');
                }}
              >
                {t('projects.overview.lead.none')}
              </WorkMenuChoice>
              {members.map((member) => (
                <WorkMenuChoice
                  key={member.user.id}
                  checked={lead === member.user.id}
                  mark={
                    <Face
                      name={member.user.displayName}
                      username={member.user.username}
                      size="sm"
                    />
                  }
                  onSelect={() => {
                    setLead(member.user.id);
                  }}
                >
                  {member.user.displayName}
                </WorkMenuChoice>
              ))}
            </WorkMenu>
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
                setOwnKey(event.target.value.toLocaleUpperCase('en-US').replace(/\s/g, ''));
                if (refused?.field === 'key') setRefused(null);
              }}
            />
            {keySaid === null ? null : <FieldError id={keyErrorId}>{keySaid}</FieldError>}
          </div>
          <div>
            <label className={fieldLabelClasses} htmlFor={startId}>
              {t('projects.newProject.start')}
            </label>
            <WorkInput
              id={startId}
              type="date"
              value={start}
              invalid={refused?.field === 'startsOn'}
              onChange={(event) => {
                setStart(event.target.value);
              }}
            />
            {refused?.field === 'startsOn' ? <FieldError>{refused.words}</FieldError> : null}
          </div>
          <div>
            <label className={fieldLabelClasses} htmlFor={dueId}>
              {t('projects.newProject.due')}
            </label>
            <WorkInput
              id={dueId}
              type="date"
              value={due}
              invalid={datesSaid !== null || refused?.field === 'dueOn'}
              {...(datesSaid === null ? {} : { 'aria-describedby': dueErrorId })}
              onChange={(event) => {
                setDue(event.target.value);
              }}
            />
            {datesSaid !== null ? (
              <FieldError id={dueErrorId}>{datesSaid}</FieldError>
            ) : refused?.field === 'dueOn' ? (
              <FieldError>{refused.words}</FieldError>
            ) : null}
          </div>
        </div>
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
    </Dialog>
  );
};

export default NewProjectDialog;
