/**
 * Replacing the copy a repeat keeps with an item (D-521), asked before it is done: what goes and what comes in its place, side by
 * side in the same words, the item each is made under among them, since that is replaced too. Its days stay as they are.
 */
import { useRef, useState } from 'react';
import {
  ITEM_TEMPLATE_ITEMS_UNDER_MAX,
  itemKeyOf,
  type ItemRepeat,
  type ProjectDetail,
  type SnapshotItem,
  type User,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { HeldSide } from '../item-templates/held-side';
import {
  factsOf,
  factsOfTemplate,
  heldWords,
  valuesOfItem,
  valuesOfTemplate,
  type ProjectItems,
} from '../item-templates/template-facts';
import { ActionButton, saveLabels } from '../parts/action-button';
import { useActionCycle } from '../parts/action-cycle';
import { WorkButton } from '../parts/work-button';
import { WorkDialog } from '../parts/work-dialog';
import { FieldError, intoSight } from '../parts/work-field';
import { useWorkToast } from '../parts/work-toast';
import { isContainer } from '../project-work';
import { useWorkspaceDays } from '../workspace-days';
import type { RepeatReads } from './repeat-query';
import { useRepeatWrites, type WriteAnswer } from './use-repeat-writes';

const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

export const ReplaceCopyDialog = ({
  project,
  repeat,
  item,
  described,
  itemMadeAt,
  has,
  people,
  reads,
  onGone,
  onClose,
}: {
  readonly project: ProjectDetail;
  readonly repeat: ItemRepeat;
  readonly item: SnapshotItem;
  readonly described: boolean;
  readonly itemMadeAt: string;
  readonly has: ProjectItems;
  readonly people: readonly User[];
  readonly reads: RepeatReads;
  /** Somebody deleted it meanwhile: there is no copy left to replace. */
  readonly onGone: () => void;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  const { dayOf } = useWorkspaceDays();
  const cycle = useActionCycle();
  const writes = useRepeatWrites(project.id, reads);
  // Read again where somebody else had changed it, so what goes is what is there.
  const [now, setNow] = useState(repeat);
  const [refusal, setRefusal] = useState<string | null>(null);
  // A press whose answer did not come may have replaced it already.
  const unanswered = useRef(false);

  const underWords = (parentId: string | null): string => {
    const parent = has.items.find(({ id }) => id === parentId);
    return parent === undefined
      ? t('projects.itemRepeats.atTop')
      : t('projects.itemRepeats.madeUnder', { title: parent.title });
  };
  const goesOf = ({ definition, parentId }: ItemRepeat): readonly string[] => [
    ...heldWords(t, locale, factsOfTemplate(definition, has), valuesOfTemplate(definition, people)),
    underWords(parentId),
  ];
  const facts = factsOf(item, has, described);
  const contains = isContainer(project, item);
  const comes = [
    ...heldWords(t, locale, facts, valuesOfItem(item, has, dayOf(itemMadeAt), people)),
    underWords(contains ? null : item.parentId),
  ];
  const tooMany = facts.under > ITEM_TEMPLATE_ITEMS_UNDER_MAX;
  const key = itemKeyOf(project.key, item.number);

  const write = async (over: ItemRepeat, readAnew: boolean): Promise<WriteAnswer> => {
    const answer = await writes.update(
      over,
      { fromItemId: item.id },
      {
        lead: t('projects.itemRepeats.failed.replaced'),
        ...(contains ? { forbidden: t('projects.itemRepeats.failed.container') } : {}),
      },
    );
    if (answer.kind !== 'changed' || readAnew) return answer;
    const { now: theirs } = answer;
    // Only what it makes is replaced: somebody's other days stand in nobody's way, nor does an earlier press of this person's.
    const copyStands =
      same(theirs.definition, over.definition) && theirs.parentId === over.parentId;
    const isOwn =
      unanswered.current && theirs.title === item.title && theirs.itemsUnder === facts.under;
    return copyStands || isOwn ? await write(theirs, true) : answer;
  };
  const replace = async (): Promise<void> => {
    setRefusal(null);
    const answer = await write(now, false);
    switch (answer.kind) {
      case 'written':
        show({
          glyph: 'repeat',
          message: t('projects.itemRepeats.done.replaced', { title: now.title, key }),
        });
        return;
      case 'elsewhere':
        onGone();
        break;
      case 'changed':
        setNow(answer.now);
        setRefusal(t('projects.itemRepeats.replaceChanged'));
        break;
      case 'refused':
        unanswered.current = true;
        setRefusal(answer.refusal.words);
        break;
    }
    throw new Error(`not replaced: ${answer.kind}`);
  };
  const said = tooMany
    ? t('projects.itemRepeats.failed.tooManyUnder', {
        max: ITEM_TEMPLATE_ITEMS_UNDER_MAX,
        count: facts.under,
      })
    : refusal;
  return (
    <WorkDialog
      narrow
      pinnedFooter="always"
      onClose={onClose}
      title={t('projects.itemRepeats.replaceTitle')}
      description={t('projects.itemRepeats.replaceAbout')}
      closeLabel={t('common.close')}
      footer={
        // One group: the two keep together where the foot is narrow.
        <span className="flex gap-2">
          <WorkButton height="primary" phone="touch" onClick={onClose}>
            {t('common.cancel')}
          </WorkButton>
          <ActionButton
            tier="danger"
            height="primary"
            phone="touch"
            cycle={cycle}
            labels={saveLabels(t)}
            disabled={tooMany}
            toastSaysDone
            work={replace}
            afterDone={onClose}
          >
            {t('projects.itemRepeats.replaceConfirm')}
          </ActionButton>
        </span>
      }
    >
      <div className="mt-4">
        <HeldSide
          heading={t('projects.itemTemplates.goes')}
          title={now.title}
          holds={goesOf(now)}
        />
        <HeldSide
          heading={t('projects.itemTemplates.comes')}
          title={`${key} ${item.title}`}
          holds={comes}
        />
      </div>
      {said === null ? null : (
        <div ref={intoSight}>
          <FieldError>{said}</FieldError>
        </div>
      )}
    </WorkDialog>
  );
};
