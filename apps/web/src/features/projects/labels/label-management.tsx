/**
 * Managing a project's labels (D-528): the one place that opens their dialog and saves it, so the label picker, the List's Labels
 * column and a label's column of the Board all ask the same thing. Offered only to who the server lets (its lead, an owner or an
 * admin; D-439); anyone else is given nothing to open, and the server would refuse them anyway.
 */
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  LABELS_PER_PROJECT_MAX,
  type ProjectLabel,
  type ProjectSnapshot,
  type SnapshotItem,
} from '@purlay/types';
import type { BegunSave } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { useWorkToast } from '../parts/work-toast';
import { projectSnapshotKey, reloadSnapshot } from '../project-store';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import { labelDialogChunk } from './label-chunks';
import type { LabelValues } from './label-dialog';
import { labelFailureOf, labelUsage, saveLabels } from './label-save';

const ManageLabelsContext = createContext<(() => void) | null>(null);

/** Opens the project's labels; `null` for whoever may not manage them, and outside a project's screen. */
export const useManageLabels = (): (() => void) | null => useContext(ManageLabelsContext);

/** Saves what the dialog holds; the refusal in words, or `null` once it is saved. */
const useLabelsSave = (
  projectId: string,
): ((against: (fresh: LabelValues) => BegunSave<LabelValues>) => Promise<string | null>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const toast = useWorkToast();
  const describe = useDescribeWorkFailure();
  return async (against) => {
    const reload = (): Promise<void> => reloadSnapshot(client, workspace.id, projectId);
    try {
      // Read anew first, so what somebody else changed in the same place is said before anything is put over it (#2483).
      await reload();
      const fresh =
        client.getQueryData<ProjectSnapshot>(projectSnapshotKey(workspace.id, projectId))?.labels ??
        [];
      const sending = against({ labels: fresh });
      if (sending.unsaid.length > 0) return t('begun.notSaved');
      let reached: readonly ProjectLabel[] = fresh;
      const sent = await saveLabels(
        api,
        workspace.id,
        projectId,
        fresh,
        sending.changes.labels ?? fresh,
        (labels) => {
          reached = labels;
        },
      ).catch((failure: unknown) => {
        sending.partly({ labels: reached });
        throw failure;
      });
      // The items' labels are places in the project's list, which a delete or an order moves: read, not patched.
      if (sent) await reload();
      sending.saved(['labels'], { labels: reached });
      if (sent) toast.show({ message: t('projects.labels.done.saved'), glyph: 'check' });
      return null;
    } catch (failure) {
      // What was done before the refusal is the project's: a save tried again starts from it.
      await reload();
      switch (labelFailureOf(failure)) {
        case 'taken':
          return t('projects.labels.failure.taken');
        case 'limit':
          return t('projects.labels.projectFull', { count: LABELS_PER_PROJECT_MAX });
        case 'changed':
          return t('projects.labels.failure.changed');
        case 'other':
          return `${t('projects.labels.failure.save')} ${describe(failure)}`;
      }
    }
  };
};

const NO_LABELS: readonly ProjectLabel[] = [];

export const LabelManagementProvider = ({
  projectId,
  labels = NO_LABELS,
  items,
  canManage,
  children,
}: {
  readonly projectId: string;
  readonly labels: readonly ProjectLabel[] | undefined;
  /** Every item of the project, whatever a filter leaves: what a delete is counted over. */
  readonly items: readonly SnapshotItem[];
  readonly canManage: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const toast = useWorkToast();
  const save = useLabelsSave(projectId);
  const [open, setOpen] = useState(false);
  const openNow = useRef(open);
  useEffect(() => {
    openNow.current = open;
  }, [open]);

  // Drawn once its chunk is here; a fetch that fails is the connection's, and is said so (`field-management.tsx`).
  const manage = useCallback((): void => {
    labelDialogChunk.preload().then(
      () => {
        setOpen(true);
      },
      () => {
        toast.show({ message: t('projects.labels.unavailable'), tone: 'error' });
      },
    );
  }, [toast, t]);

  const Dialog = labelDialogChunk.Component;
  return (
    <ManageLabelsContext value={canManage ? manage : null}>
      {children}
      {canManage && open ? (
        <Dialog
          keptFor={{ userId: user.id, projectId }}
          labels={labels}
          usage={labelUsage(items, labels)}
          onSave={async (against) => {
            const refusal = await save(against);
            // Closed while the save ran, the dialog is no longer there to say why: a toast does.
            if (refusal !== null && !openNow.current)
              toast.show({ message: refusal, tone: 'error' });
            return refusal;
          }}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </ManageLabelsContext>
  );
};
