/**
 * An item's labels chosen (D-439), over its List cell and in the item panel alike: what is ticked is given once, as the item's
 * whole list in its order, when the picker closes by Done, Tab or a press outside, and only where it differs from the labels the
 * item wore when it opened; Escape gives nothing. A label made in it is the project's at once, put in the held snapshot before
 * the item's labels are sent, so the answer that wears it is read as the row it is (`answeredRowOf`). Whoever may manage the
 * project's labels goes on to their dialog from here (D-528), what was ticked given first.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { labelsWorn, messageId, savedViewNameKey, type SnapshotItem } from '@purlay/types';
import { codeOf, failureKey } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { LabelPicker, type MakeFailure, type MakeLabel } from '../parts/label-picker';
import { addLabelToSnapshot, projectSnapshotKey } from '../project-store';
import { useProjectsApi } from '../projects-api';
import { sameValue } from '../same-value';
import type { EditEnd } from '../views/cell-edit';
import type { ProjectWork } from '../views/project-views';
import { useManageLabels } from './label-management';

/** Why the server did not make a label, as the picker says it. */
const makeFailureOf = (error: unknown): MakeFailure => {
  const code = codeOf(error);
  if (code === 'LABEL_NAME_TAKEN') return 'taken';
  if (code === 'LABELS_LIMIT') return 'projectFull';
  return failureKey(code) === 'failure.network' ? 'unsent' : 'refused';
};

const useMakeLabel = (workspaceId: string, projectId: string): MakeLabel => {
  const api = useProjectsApi();
  const client = useQueryClient();
  // One id per name asked for: a make sent again after a lost answer is the same make, which the server answers once.
  const asked = useRef(new Map<string, string>());
  return async (name) => {
    const key = savedViewNameKey(name);
    const id = asked.current.get(key) ?? messageId(systemClock.now());
    asked.current.set(key, id);
    try {
      const made = await api.createLabel(workspaceId, projectId, { id, name });
      addLabelToSnapshot(client, workspaceId, projectId, made);
      return { made };
    } catch (error) {
      const failed = makeFailureOf(error);
      // Someone else made it meanwhile: the project is read again, so the picker lists it to tick.
      if (failed === 'taken')
        void client.invalidateQueries({ queryKey: projectSnapshotKey(workspaceId, projectId) });
      return { failed };
    }
  };
};

export const ItemLabelPicker = ({
  item,
  itemKey,
  work,
  workspaceId,
  trigger,
  onChoose,
  onEnd,
}: {
  readonly item: SnapshotItem;
  /** The item's key (OM-12): the picker's name says whose labels they are. */
  readonly itemKey: string;
  readonly work: Pick<ProjectWork, 'labels' | 'project' | 'rights'>;
  readonly workspaceId: string;
  readonly trigger: React.ReactElement;
  /** The labels chosen, by id, where they differ, with the item as it was when the picker opened. */
  readonly onChoose: (labelIds: readonly string[], seen: SnapshotItem) => void;
  readonly onEnd: (how: EditEnd) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const make = useMakeLabel(workspaceId, work.project.id);
  const manage = useManageLabels();
  const [seen] = useState(item);
  const [worn] = useState(() => labelsWorn(item, work.labels).map((label) => label.id));
  return (
    <LabelPicker
      label={t('projects.list.edit.labels', { key: itemKey })}
      labels={work.labels}
      worn={worn}
      {...(work.rights.edit ? { make } : {})}
      {...(manage === null ? {} : { onManage: manage })}
      onEnd={(chosen, how) => {
        if (how !== 'escape' && !sameValue(chosen, worn)) onChoose(chosen, seen);
        onEnd(how);
      }}
      trigger={trigger}
    />
  );
};
