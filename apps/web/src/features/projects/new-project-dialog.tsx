/**
 * New project (design §6.10; D-366): a template — Simple list, Software team, Staged delivery, each said in a line — a name, a
 * lead and the dates, in one dialog. Disabled while it asks, so a double press makes one project; a refusal is said on the field
 * the server names and every value typed stays. Made, the project opens.
 *
 * A chunk of its own: only the address `projects/new` asks for it (the sidebar's `+`, the palette).
 */
import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { PROJECT_NAME_MAX } from '@purlay/types';
import { Icon, type GlyphName } from '../../components/icon';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { Button } from '../../ui/button';
import { Radio } from '../../ui/checkbox';
import { cn } from '../../ui/cn';
import { DateField } from '../../ui/date-field';
import { Dialog } from '../../ui/dialog';
import { Select } from '../../ui/select';
import { TextField } from '../../ui/text-field';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { useProjectsApi } from './projects-api';
import { characters, titleProblem } from './work-item-text';

/** The shipped templates, in the order they are offered: the simplest first. */
const TEMPLATES = [
  { id: 'simple-list', glyph: 'task-list' },
  { id: 'software-team', glyph: 'item-epic' },
  { id: 'staged-delivery', glyph: 'item-stage' },
] as const satisfies readonly { readonly id: string; readonly glyph: GlyphName }[];

type TemplateId = (typeof TEMPLATES)[number]['id'];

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

type FieldName = 'name' | 'leadId' | 'startsOn' | 'dueOn' | 'templateId';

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
  const leadId = useId();
  const [template, setTemplate] = useState<TemplateId>('simple-list');
  const [name, setName] = useState('');
  const [lead, setLead] = useState(user.id);
  const [start, setStart] = useState('');
  const [due, setDue] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<{ field: FieldName | null; words: string } | null>(null);
  const nameSaid = nameReason(t, name, tried) ?? (refused?.field === 'name' ? refused.words : null);
  const datesSaid =
    start !== '' && due !== '' && due < start ? t('projects.newProject.dueBeforeStart') : null;

  const create = (): void => {
    setTried(true);
    if (busy || nameReason(t, name, true) !== null || datesSaid !== null) return;
    setBusy(true);
    setRefused(null);
    api
      .createProject(workspace.id, {
        templateId: template,
        name: name.trim(),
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
            ? ((['name', 'leadId', 'startsOn', 'dueOn', 'templateId'] as const).find(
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
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('projects.newProject.title')}
      description={t('projects.newProject.about')}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" busy={busy} onClick={create}>
            {t('projects.newProject.create')}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          create();
        }}
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-label text-ink">{t('projects.newProject.template')}</legend>
          <div className="grid grid-cols-3 gap-2 max-narrow:grid-cols-1">
            {TEMPLATES.map((each) => (
              <label
                key={each.id}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 rounded-lg border-hairline p-3 transition-colors duration-feedback ease-standard',
                  template === each.id
                    ? 'border-accent bg-accent-subtle'
                    : 'border-border-subtle hover:bg-surface-200',
                )}
              >
                <span className="flex items-center gap-2 text-label text-ink">
                  <Radio
                    name="template"
                    value={each.id}
                    checked={template === each.id}
                    onChange={() => {
                      setTemplate(each.id);
                    }}
                  />
                  <Icon name={each.glyph} size="sm" />
                  {t(`projects.template.${each.id}`)}
                </span>
                <span className="text-caption text-ink-muted">
                  {t(`projects.template.${each.id}.about`)}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <TextField
          label={t('projects.newProject.name')}
          value={name}
          autoComplete="off"
          {...(nameSaid === null ? {} : { error: nameSaid })}
          onChange={(event) => {
            setName(event.target.value);
            if (refused?.field === 'name') setRefused(null);
          }}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={leadId} className="text-label text-ink">
            {t('projects.newProject.lead')}
          </label>
          <Select
            id={leadId}
            value={lead}
            onChange={(event) => {
              setLead(event.target.value);
            }}
          >
            <option value="">{t('projects.overview.lead.none')}</option>
            {members.map((member) => (
              <option key={member.user.id} value={member.user.id}>
                {member.user.displayName}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3 max-narrow:grid-cols-1">
          <DateField
            label={t('projects.newProject.start')}
            value={start}
            onChange={setStart}
            {...(refused?.field === 'startsOn' ? { error: refused.words } : {})}
          />
          <DateField
            label={t('projects.newProject.due')}
            value={due}
            onChange={setDue}
            {...(datesSaid !== null
              ? { error: datesSaid }
              : refused?.field === 'dueOn'
                ? { error: refused.words }
                : {})}
          />
        </div>
        {refused !== null &&
          refused.field !== 'name' &&
          refused.field !== 'startsOn' &&
          refused.field !== 'dueOn' && (
            <p role="alert" className="text-caption text-danger-text">
              {`${t('projects.newProject.failed')} ${refused.words}`}
            </p>
          )}
        {/* Enter in a field makes the project, as the footer's button does. */}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
};

export default NewProjectDialog;
