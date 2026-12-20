/**
 * A project's edit (design §6.10; D-366): its name, description and dates; its lead, which only the lead or an admin changes
 * (shown read-only to anyone else); and its shape — the types and the statuses, each list added to, renamed, reordered by
 * buttons, its rows moving to their new place (FLIP), and an entry removed. A type or a status items still use is refused on
 * its row (`TYPE_IN_USE`, `STATUS_IN_USE`), the lists as they were.
 *
 * A chunk of its own, asked for when Edit is chosen.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ProjectDetail, WorkItemGlyph, WorkItemState } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { Checkbox } from '../../ui/checkbox';
import { cn } from '../../ui/cn';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../ui/flip';
import { useReducedMotion } from '../../ui/reduced-motion';
import { useSession } from '../session/session';
import { useWorkspaceRole } from '../settings/role';
import { useWorkspace } from '../shell/workspace';
import { LeadPicker, nameReason } from './new-project-dialog';
import { DayField } from './parts/day-field';
import { FieldError, WorkInput, fieldClasses, fieldLabelClasses } from './parts/work-field';
import { WorkDialog } from './parts/work-dialog';
import { ActionButton, saveLabels } from './parts/action-button';
import { useActionCycle } from './parts/action-cycle';
import { WorkButton, WorkIconButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { WorkMenu, WorkMenuChoice } from './parts/work-menu';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';

/** A status's kind, in words. */
const CATEGORY_WORD = {
  open: 'projects.edit.category.open',
  done: 'projects.edit.category.done',
} as const satisfies Readonly<Record<WorkItemState, string>>;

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
  saveWith,
}: {
  readonly title: string;
  readonly rows: readonly ShapeRow[];
  readonly kind: 'types' | 'statuses';
  readonly onSave: (rows: readonly ShapeRow[]) => Promise<string | null>;
  /**
   * Where the dialog's Save finds this list's own save: a list changed and not saved on its own is saved with the project,
   * never dropped when the dialog closes (G0 re-check). It answers whether the list was saved, or had nothing to save.
   */
  readonly saveWith: React.RefObject<Map<string, () => Promise<boolean>>>;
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
  const saveList = async (): Promise<boolean> => {
    if (!changed) return true;
    setBusy(true);
    setRefusal(null);
    const refused = await onSave(list);
    setBusy(false);
    setRefusal(refused);
    if (refused !== null) setList(rows);
    return refused === null;
  };
  useEffect(() => {
    const saves = saveWith.current;
    saves.set(kind, saveList);
    return (): void => {
      saves.delete(kind);
    };
  });
  return (
    <section className="flex flex-col">
      <h3 className="m-0 mb-2 text-control font-semibold text-ink">{title}</h3>
      <ul className="flex flex-col border-t-hairline border-table-divider">
        {list.map((row, at) => (
          <li
            key={row.key}
            ref={(element) => {
              if (element === null) elements.current.delete(row.key);
              else elements.current.set(row.key, element);
            }}
            // A type's "contains other items" choice takes a line of its own under the name, so the name keeps the row
            // however long the choice reads in the screen's language (Turkish: "Başka işleri içerir (bir kapı)").
            className="flex min-h-10 flex-wrap items-center gap-x-2 border-b-hairline border-table-divider px-1"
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
              className="h-control min-w-0 flex-1 rounded-segment bg-transparent px-2 text-row text-ink transition duration-hover ease-standard hover:bg-table-hover focus:bg-table-surface focus:shadow-title-focus focus:outline-none max-narrow:h-touch"
            />
            {kind === 'statuses' ? (
              // The Projects menu, not the browser's select, so the kind reads as one of the row's controls (G0a audit B3).
              <WorkMenu
                align="end"
                label={t('projects.panel.status')}
                trigger={
                  <WorkButton
                    aria-label={`${t('projects.panel.status')}: ${t(CATEGORY_WORD[row.category ?? 'open'])}`}
                    className="max-narrow:h-touch"
                  >
                    {t(CATEGORY_WORD[row.category ?? 'open'])}
                    <WorkGlyph name="chevron" size="xs" className="text-ink-tertiary" />
                  </WorkButton>
                }
              >
                {(['open', 'done'] as const).map((category) => (
                  <WorkMenuChoice
                    key={category}
                    checked={row.category === category}
                    onSelect={() => {
                      setList((was) =>
                        was.map((each) => (each.key === row.key ? { ...each, category } : each)),
                      );
                    }}
                  >
                    {t(CATEGORY_WORD[category])}
                  </WorkMenuChoice>
                ))}
              </WorkMenu>
            ) : (
              <label className="order-last flex basis-full items-center gap-2 pb-2 pl-2 text-meta text-ink-tertiary">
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
            <WorkIconButton
              label={t('projects.edit.up', { name: row.name })}
              glyph="chevron-up"
              disabled={at === 0}
              onClick={() => {
                move(at, -1);
              }}
            />
            <WorkIconButton
              label={t('projects.edit.down', { name: row.name })}
              glyph="chevron"
              disabled={at === list.length - 1}
              onClick={() => {
                move(at, 1);
              }}
            />
            <WorkIconButton
              label={t('projects.edit.remove', { name: row.name })}
              glyph="trash"
              disabled={list.length === 1}
              onClick={() => {
                setList((was) => was.filter((each) => each.key !== row.key));
              }}
            />
          </li>
        ))}
      </ul>
      {refusal !== null && <FieldError>{refusal}</FieldError>}
      <div className="mt-2 flex justify-between gap-2">
        <WorkButton
          tier="ghost"
          height="small"
          press="grown"
          glyph="plus"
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
        </WorkButton>
        {changed && (
          <WorkButton
            height="small"
            press="grown"
            aria-busy={busy || undefined}
            disabled={busy}
            onClick={() => {
              void saveList();
            }}
          >
            {t('projects.edit.saveShape')}
          </WorkButton>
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
  const describe = useDescribeWorkFailure();
  const members = useMembers(workspace.id).data ?? [];
  const leadId = useId();
  const descriptionId = useId();
  const nameId = useId();
  const nameErrorId = useId();
  const startId = useId();
  const dueId = useId();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [lead, setLead] = useState(project.leadId ?? '');
  const [start, setStart] = useState(project.startsOn);
  const [due, setDue] = useState(project.dueOn);
  const cycle = useActionCycle();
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

  const listSaves = useRef(new Map<string, () => Promise<boolean>>());
  /** Saves the lists and the project; settles once the server has answered, for Save to show. Each refusal is said where it was. */
  const save = async (): Promise<void> => {
    setRefused(null);
    // A list changed and not saved on its own is saved first; one refused keeps the dialog open with its reason.
    for (const saveList of [...listSaves.current.values()]) {
      if (!(await saveList())) throw new Error('a list was refused');
    }
    await api
      .updateProject(workspace.id, project.id, {
        name: name.trim(),
        description,
        startsOn: start,
        dueOn: due,
        ...(mayLead && lead !== (project.leadId ?? '')
          ? { leadId: lead === '' ? null : lead }
          : {}),
      })
      .then(async () => {
        await reread();
      })
      .catch((failure: unknown) => {
        setRefused(`${t('projects.edit.failed')} ${describe(failure)}`);
        throw failure;
      });
  };

  return (
    <WorkDialog
      onClose={onClose}
      title={t('projects.edit.title')}
      description={project.name}
      closeLabel={t('common.close')}
      footer={
        <>
          <WorkButton height="primary" onClick={onClose}>
            {t('common.cancel')}
          </WorkButton>
          <ActionButton
            cycle={cycle}
            disabled={nameSaid !== null}
            labels={saveLabels(t)}
            work={save}
            afterDone={onClose}
          >
            {t('projects.edit.save')}
          </ActionButton>
        </>
      }
    >
      <div className="flex flex-col">
        <label className={fieldLabelClasses} htmlFor={nameId}>
          {t('projects.newProject.name')}
        </label>
        <WorkInput
          id={nameId}
          value={name}
          invalid={nameSaid !== null}
          {...(nameSaid === null ? {} : { 'aria-describedby': nameErrorId })}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        {nameSaid === null ? null : <FieldError id={nameErrorId}>{nameSaid}</FieldError>}
        <label htmlFor={descriptionId} className={fieldLabelClasses}>
          {t('projects.edit.description')}
        </label>
        <textarea
          id={descriptionId}
          rows={3}
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
          className={cn(
            fieldClasses,
            'field-sizing-content h-auto min-h-20 resize-none py-3 text-prose',
          )}
        />
        <div className="grid grid-cols-2 gap-x-4 max-phone:grid-cols-1">
          <div>
            <span id={leadId} className={fieldLabelClasses}>
              {t('projects.newProject.lead')}
            </span>
            {mayLead ? (
              <LeadPicker lead={lead} me={user.id} members={members} onChange={setLead} />
            ) : (
              <p
                aria-labelledby={leadId}
                className="m-0 flex h-input items-center gap-2 text-row text-ink"
              >
                <WorkGlyph name="lock" size="sm" className="text-ink-tertiary" />
                {leadName}
                <span className="text-meta text-ink-tertiary">{t('projects.edit.leadOnly')}</span>
              </p>
            )}
          </div>
          <div />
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
              onChange={setStart}
            />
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
              onChange={setDue}
            />
          </div>
        </div>
        {refused !== null && <FieldError>{refused}</FieldError>}
        <div className="mt-7 grid grid-cols-2 gap-6 max-phone:grid-cols-1">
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
            saveWith={listSaves}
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
            saveWith={listSaves}
          />
        </div>
      </div>
    </WorkDialog>
  );
};

export default EditProjectDialog;
