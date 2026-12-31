/**
 * Making, changing and deleting a project's fields from the List (D-457): the one place that holds what is being done to them
 * (a dialog open, a delete asked about, the Fields popover) and does it, so the List's "+", the Fields popover and, with the
 * field columns, a column head's menu all ask the same thing and the same dialogs answer. Offered only to who the server lets
 * (`canManage`); a person who may not has no provider's controls, and the server would refuse them anyway.
 */
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  FIELDS_PER_PROJECT_MAX,
  type FieldKind,
  type ProjectField,
  type SnapshotItem,
} from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { WorkConfirmDialog } from '../parts/work-dialog';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import { reloadSnapshot } from '../project-store';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import { fieldDialogChunk } from './field-chunks';
import type { FieldDialogTarget } from './field-dialog';
import { optionUsage, placeOfField, valuesInField } from './field-rules';
import { useFieldSave } from './use-field-save';

export interface FieldManagement {
  readonly fields: readonly ProjectField[];
  /** Whether the viewer may make, change and delete the project's fields. */
  readonly canManage: boolean;
  /** The project holds `FIELDS_PER_PROJECT_MAX`: no kind is offered, and why is said. */
  readonly full: boolean;
  readonly addField: (kind: FieldKind) => void;
  /** `opener`: what the focus goes back to once the dialog closes, where it stays on the page (a field's head). */
  readonly editField: (field: ProjectField, opener?: HTMLElement) => void;
  readonly deleteField: (field: ProjectField, opener?: HTMLElement) => void;
  /** Fetches the dialog's code, ahead of its use: what pointing at the "+" does. */
  readonly preload: () => void;
  /** The Fields popover, open or not: "Manage fields…" opens it from the kind menu. */
  readonly popoverOpen: boolean;
  readonly setPopoverOpen: (open: boolean) => void;
}

const FieldManagementContext = createContext<FieldManagement | null>(null);

/** What the screen offers for the project's fields; `null` outside a project's screen, where there are none to manage. */
export const useFieldManagement = (): FieldManagement | null => useContext(FieldManagementContext);

/** Where the focus goes when what opened a dialog has gone from the page: the "+" if it is there. */
const focusAddButton = (): void => {
  document.querySelector<HTMLElement>('[data-add-field]')?.focus();
};

/** Asked before a field goes, with how many items lose a value (`losing`). */
const DeleteFieldConfirm = ({
  field,
  losing,
  returnFocus,
  onClose,
  onConfirm,
}: {
  readonly field: ProjectField;
  readonly losing: number;
  readonly returnFocus: () => void;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkConfirmDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t('projects.fields.deleteTitle', { name: field.name })}
      description={
        losing === 0
          ? t('projects.fields.deleteNone')
          : t('projects.fields.deleteSome', { count: losing })
      }
      confirmLabel={t('projects.fields.deleteConfirm')}
      confirmGlyph="trash"
      returnFocus={returnFocus}
      onConfirm={onConfirm}
    />
  );
};

/** What asked for a dialog, and where the focus goes as it closes: back there while it is on the page, else to the "+". */
const useOpener = (): {
  readonly openedFrom: React.RefObject<HTMLElement | null>;
  readonly returnFocus: () => void;
} => {
  const openedFrom = useRef<HTMLElement | null>(null);
  return {
    openedFrom,
    returnFocus: (): void => {
      const opener = openedFrom.current;
      if (opener?.isConnected === true) opener.focus();
      else focusAddButton();
    },
  };
};

export const FieldManagementProvider = ({
  projectId,
  fields,
  items,
  canManage,
  children,
}: {
  readonly projectId: string;
  readonly fields: readonly ProjectField[];
  /** Every item of the project, whatever a filter leaves: what a delete or the removal of an option is counted over. */
  readonly items: readonly SnapshotItem[];
  readonly canManage: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const api = useProjectsApi();
  const client = useQueryClient();
  const toast = useWorkToast();
  const describe = useDescribeWorkFailure();
  const [dialog, setDialog] = useState<FieldDialogTarget | null>(null);
  const [deleting, setDeleting] = useState<ProjectField | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const { openedFrom, returnFocus } = useOpener();
  // The dialog that is open now: a refusal that comes for another one (closed, or since replaced) is not said there.
  const openDialog = useRef<FieldDialogTarget | null>(null);
  useEffect(() => {
    openDialog.current = dialog;
  }, [dialog]);

  const preload = useCallback((): void => {
    fieldDialogChunk.preload().catch(() => undefined);
  }, []);
  /**
   * The dialog is drawn once its chunk is here. A fetch that fails is the connection's, never the server's: it is said so and
   * nothing opens; the failed fetch is forgotten, so the next choice asks again.
   */
  const open = useCallback(
    async (target: FieldDialogTarget): Promise<void> => {
      try {
        await fieldDialogChunk.preload();
      } catch {
        toast.show({ message: t('projects.fields.unavailable'), tone: 'error' });
        return;
      }
      setPopoverOpen(false);
      setDialog(target);
    },
    [toast, t],
  );

  const save = useFieldSave(projectId);
  const remove = useCallback(
    async (field: ProjectField): Promise<void> => {
      try {
        await api.deleteField(workspace.id, projectId, field.id);
      } catch (failure) {
        // Gone already (somebody deleted it first) is what was asked for.
        if (codeOf(failure) !== 'FIELD_NOT_FOUND') {
          void reloadSnapshot(client, workspace.id, projectId);
          toast.show({
            message: `${t('projects.fields.failure.delete')} ${describe(failure)}`,
            tone: 'error',
            ...requestDetail(t, failure),
          });
          return;
        }
      }
      await reloadSnapshot(client, workspace.id, projectId);
      setDialog(null);
      toast.show({
        message: t('projects.fields.done.deleted', { name: field.name }),
        glyph: 'check',
      });
      focusAddButton();
    },
    [api, client, describe, projectId, t, toast, workspace.id],
  );

  const value = useMemo(
    (): FieldManagement => ({
      fields,
      canManage,
      full: fields.length >= FIELDS_PER_PROJECT_MAX,
      addField: (kind): void => {
        openedFrom.current = null;
        void open({ mode: 'create', kind });
      },
      editField: (field, opener): void => {
        openedFrom.current = opener ?? null;
        void open({ mode: 'edit', field });
      },
      deleteField: (field, opener): void => {
        openedFrom.current = opener ?? null;
        setDeleting(field);
      },
      preload,
      popoverOpen,
      setPopoverOpen,
    }),
    [fields, canManage, open, preload, popoverOpen],
  );

  const Dialog = fieldDialogChunk.Component;
  const place = deleting === null ? -1 : placeOfField(fields, deleting.id);
  const losing = place < 0 ? 0 : valuesInField(items, place);
  const editing = dialog?.mode === 'edit' ? dialog.field : null;
  const editingPlace = editing === null ? -1 : placeOfField(fields, editing.id);
  return (
    <FieldManagementContext value={value}>
      {children}
      {canManage && dialog !== null ? (
        <Dialog
          // A dialog for another field or kind is a new one: its draft starts over.
          key={dialog.mode === 'edit' ? dialog.field.id : dialog.kind}
          target={dialog}
          fields={fields}
          usage={
            // The field as it stands now: after a save that went half way its options hold other places than the dialog's.
            editing === null || editingPlace < 0
              ? {}
              : optionUsage(items, editingPlace, fields[editingPlace] ?? editing)
          }
          keptFor={{ userId: user.id, projectId }}
          onSave={async (saving) => {
            const refusal = await save(saving);
            // The dialog that asked was closed while the save ran: it is no longer there to say why, so a toast does.
            if (refusal !== null && openDialog.current !== dialog)
              toast.show({ message: refusal.message, tone: 'error' });
            return refusal;
          }}
          onClose={() => {
            setDialog(null);
          }}
          returnFocus={returnFocus}
          {...(editing === null
            ? {}
            : {
                onDelete: (): void => {
                  setDialog(null);
                  setDeleting(editing);
                },
              })}
        />
      ) : null}
      {canManage && deleting !== null ? (
        <DeleteFieldConfirm
          field={deleting}
          losing={losing}
          returnFocus={returnFocus}
          onClose={() => {
            setDeleting(null);
          }}
          onConfirm={() => {
            void remove(deleting);
          }}
        />
      ) : null}
    </FieldManagementContext>
  );
};
