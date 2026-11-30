/**
 * A project's edit (design §6.10; D-366): its name, description and dates; its lead, which only the lead or an admin changes
 * (shown read-only to anyone else); and its shape — the types and the statuses, each list added to, renamed, reordered by
 * buttons, its rows moving to their new place (FLIP), and an entry removed. A type or a status items still use is refused on
 * its row (`TYPE_IN_USE`, `STATUS_IN_USE`), the lists as they were.
 *
 * A chunk of its own, asked for when Edit is chosen.
 */
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ProjectDetail, WorkItemGlyph, WorkItemState } from '@purlay/types';
import { Icon } from '../../components/icon';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { cn } from '../../ui/cn';
import { DateField } from '../../ui/date-field';
import { Dialog } from '../../ui/dialog';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../ui/flip';
import { IconButton } from '../../ui/icon-button';
import { useReducedMotion } from '../../ui/reduced-motion';
import { Select } from '../../ui/select';
import { TextField } from '../../ui/text-field';
import { useSession } from '../session/session';
import { useWorkspaceRole } from '../settings/role';
import { useWorkspace } from '../shell/workspace';
import { nameReason } from './new-project-dialog';
import { useProjectsApi } from './projects-api';

interface ShapeRow {
  /** The kept entry's id; none for one added here. */
  readonly id?: string;
  /** A key for the list while it is edited: the id, or one made for a new row. */
  readonly key: string;
  readonly name: string;
  readonly glyph?: WorkItemGlyph;
  readonly contains?: boolean;
  readonly category?: WorkItemState;
}

/** One list of the shape — types or statuses — edited in place and saved whole. */
const ShapeList = ({
  title,
  rows,
  kind,
  onSave,
}: {
  readonly title: string;
  readonly rows: readonly ShapeRow[];
  readonly kind: 'types' | 'statuses';
  readonly onSave: (rows: readonly ShapeRow[]) => Promise<string | null>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [list, setList] = useState(rows);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const elements = useRef(new Map<string, HTMLElement>());
  const first = useRef<Boxes | null>(null);
  const made = useRef(0);
  useLayoutEffect(() => {
    if (first.current === null) return;
    playFlip(first.current, layoutMotion(reduced));
    first.current = null;
  });
  const move = (at: number, by: -1 | 1): void => {
    const to = at + by;
    if (to < 0 || to >= list.length) return;
    first.current = captureBoxes(elements.current.values());
    setList((was) => {
      const next = [...was];
      const [row] = next.splice(at, 1);
      if (row !== undefined) next.splice(to, 0, row);
      return next;
    });
  };
  const changed = JSON.stringify(list) !== JSON.stringify(rows);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-label text-ink">{title}</h3>
      <ul className="flex flex-col rounded-lg border-hairline border-border-subtle">
        {list.map((row, at) => (
          <li
            key={row.key}
            ref={(element) => {
              if (element === null) elements.current.delete(row.key);
              else elements.current.set(row.key, element);
            }}
            className="flex items-center gap-2 bg-surface-100 px-2 py-1 not-first:border-t-hairline not-first:border-border-subtle"
          >
            <input
              aria-label={title}
              value={row.name}
              onChange={(event) => {
                const name = event.target.value;
                setList((was) =>
                  was.map((each) => (each.key === row.key ? { ...each, name } : each)),
                );
              }}
              className="h-control min-w-0 flex-1 rounded-md bg-transparent px-2 text-body text-ink hover:bg-surface-200 focus:bg-surface-200 max-narrow:h-touch"
            />
            {kind === 'statuses' ? (
              <Select
                aria-label={t('projects.panel.status')}
                value={row.category}
                onChange={(event) => {
                  const category = event.target.value as WorkItemState;
                  setList((was) =>
                    was.map((each) => (each.key === row.key ? { ...each, category } : each)),
                  );
                }}
              >
                <option value="open">{t('projects.edit.category.open')}</option>
                <option value="done">{t('projects.edit.category.done')}</option>
              </Select>
            ) : (
              <label className="flex items-center gap-1 text-caption text-ink-muted">
                <Checkbox
                  checked={row.contains === true}
                  onChange={(event) => {
                    const contains = event.target.checked;
                    setList((was) =>
                      was.map((each) => (each.key === row.key ? { ...each, contains } : each)),
                    );
                  }}
                />
                {t('projects.edit.contains')}
              </label>
            )}
            <IconButton
              size="tool"
              label={t('projects.edit.up', { name: row.name })}
              glyph="previous"
              disabled={at === 0}
              onClick={() => {
                move(at, -1);
              }}
            />
            <IconButton
              size="tool"
              label={t('projects.edit.down', { name: row.name })}
              glyph="next"
              disabled={at === list.length - 1}
              onClick={() => {
                move(at, 1);
              }}
            />
            <IconButton
              size="tool"
              label={t('projects.edit.remove', { name: row.name })}
              glyph="delete"
              disabled={list.length === 1}
              onClick={() => {
                setList((was) => was.filter((each) => each.key !== row.key));
              }}
            />
          </li>
        ))}
      </ul>
      {refusal !== null && (
        <p role="alert" className="text-caption text-danger-text">
          {refusal}
        </p>
      )}
      <div className="flex justify-between gap-2">
        <Button
          variant="ghost"
          glyph="add"
          onClick={() => {
            made.current += 1;
            setList((was) => [
              ...was,
              kind === 'types'
                ? {
                    key: `new-${String(made.current)}`,
                    name: t('projects.edit.newType'),
                    glyph: 'task',
                    contains: false,
                  }
                : {
                    key: `new-${String(made.current)}`,
                    name: t('projects.edit.newStatus'),
                    category: 'open',
                  },
            ]);
          }}
        >
          {t('projects.edit.add')}
        </Button>
        {changed && (
          <Button
            variant="secondary"
            busy={busy}
            onClick={() => {
              setBusy(true);
              setRefusal(null);
              void onSave(list).then((refused) => {
                setBusy(false);
                setRefusal(refused);
                if (refused !== null) setList(rows);
              });
            }}
          >
            {t('projects.edit.saveShape')}
          </Button>
        )}
      </div>
    </section>
  );
};

const EditProjectDialog = ({
  project,
  onClose,
}: {
  readonly project: ProjectDetail;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const role = useWorkspaceRole();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const members = useMembers(workspace.id).data ?? [];
  const leadId = useId();
  const descriptionId = useId();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [lead, setLead] = useState(project.leadId ?? '');
  const [start, setStart] = useState(project.startsOn ?? '');
  const [due, setDue] = useState(project.dueOn ?? '');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const mayLead = role === 'owner' || role === 'admin' || project.leadId === user.id;
  const nameSaid = nameReason(t, name, true);
  const leadName =
    members.find((member) => member.user.id === project.leadId)?.user.displayName ??
    t('projects.overview.lead.none');
  const reread = (): Promise<void> =>
    client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });

  const saveShape =
    (kind: 'types' | 'statuses') =>
    async (rows: readonly ShapeRow[]): Promise<string | null> => {
      try {
        if (kind === 'types')
          await api.putProjectTypes(workspace.id, project.id, {
            types: rows.map((row) => ({
              ...(row.id === undefined ? {} : { id: row.id }),
              name: row.name.trim(),
              glyph: row.glyph ?? 'task',
              contains: row.contains === true,
            })),
          });
        else
          await api.putProjectStatuses(workspace.id, project.id, {
            statuses: rows.map((row) => ({
              ...(row.id === undefined ? {} : { id: row.id }),
              name: row.name.trim(),
              category: row.category ?? 'open',
            })),
          });
        await reread();
        return null;
      } catch (failure) {
        return isApiError(failure) &&
          (failure.code === 'TYPE_IN_USE' || failure.code === 'STATUS_IN_USE')
          ? t('projects.edit.inUse')
          : `${t('projects.edit.shapeFailed')} ${describe(failure)}`;
      }
    };

  const save = (): void => {
    if (busy || nameSaid !== null) return;
    setBusy(true);
    setRefused(null);
    api
      .updateProject(workspace.id, project.id, {
        name: name.trim(),
        description,
        startsOn: start === '' ? null : start,
        dueOn: due === '' ? null : due,
        ...(mayLead && lead !== (project.leadId ?? '')
          ? { leadId: lead === '' ? null : lead }
          : {}),
      })
      .then(async () => {
        await reread();
        onClose();
      })
      .catch((failure: unknown) => {
        setRefused(`${t('projects.edit.failed')} ${describe(failure)}`);
        setBusy(false);
      });
  };

  return (
    <Dialog
      open
      size="wide"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('projects.edit.title')}
      description={project.name}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" busy={busy} onClick={save}>
            {t('projects.edit.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <TextField
          label={t('projects.newProject.name')}
          value={name}
          {...(nameSaid === null ? {} : { error: nameSaid })}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={descriptionId} className="text-label text-ink">
            {t('projects.edit.description')}
          </label>
          <textarea
            id={descriptionId}
            rows={3}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
            className="field-sizing-content min-h-16 w-full resize-y rounded-md border-hairline border-border-strong bg-surface-100 px-3 py-2 text-body text-ink"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={leadId} className="text-label text-ink">
            {t('projects.newProject.lead')}
          </label>
          {mayLead ? (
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
          ) : (
            <p id={leadId} className="flex items-center gap-2 text-body text-ink">
              <Icon name="lock" size="sm" />
              {leadName}
              <span className="text-caption text-ink-muted">{t('projects.edit.leadOnly')}</span>
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 max-narrow:grid-cols-1">
          <DateField label={t('projects.newProject.start')} value={start} onChange={setStart} />
          <DateField label={t('projects.newProject.due')} value={due} onChange={setDue} />
        </div>
        {refused !== null && (
          <p role="alert" className={cn('text-caption text-danger-text')}>
            {refused}
          </p>
        )}
        <div className="grid grid-cols-2 gap-5 max-narrow:grid-cols-1">
          <ShapeList
            title={t('projects.edit.types')}
            kind="types"
            rows={project.types.map((type) => ({
              id: type.id,
              key: type.id,
              name: type.name,
              glyph: type.glyph,
              contains: type.contains,
            }))}
            onSave={saveShape('types')}
          />
          <ShapeList
            title={t('projects.edit.statuses')}
            kind="statuses"
            rows={project.statuses.map((status) => ({
              id: status.id,
              key: status.id,
              name: status.name,
              category: status.category,
            }))}
            onSave={saveShape('statuses')}
          />
        </div>
      </div>
    </Dialog>
  );
};

export default EditProjectDialog;
