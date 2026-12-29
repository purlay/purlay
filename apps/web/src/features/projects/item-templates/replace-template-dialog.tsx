/**
 * Replacing what a template holds with an item (D-516), asked before it is done: what goes and what comes in its place, side by side
 * in the same words, since nothing brings the first back.
 */
import { useState } from 'react';
import {
  ITEM_TEMPLATE_ITEMS_UNDER_MAX,
  itemKeyOf,
  type ItemTemplate,
  type SnapshotItem,
  type User,
} from '@purlay/types';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { knownPeople } from '../projects-api';
import { useWorkspaceDays } from '../workspace-days';
import type { Translate } from '../../../i18n/types';
import { ActionButton, saveLabels } from '../parts/action-button';
import { useActionCycle } from '../parts/action-cycle';
import { WorkButton } from '../parts/work-button';
import { WorkDialog } from '../parts/work-dialog';
import { FieldError, intoSight } from '../parts/work-field';
import { useWorkToast } from '../parts/work-toast';
import {
  factsOf,
  factsOfTemplate,
  heldWords,
  valuesOfItem,
  valuesOfTemplate,
  type ProjectItems,
} from './template-facts';
import { itemItself } from './template-fill';
import type { ChangeAnswer, TemplateChanges } from './use-template-changes';

/** One side of it: its item's title, and under it what is held. */
const Side = ({
  heading,
  title,
  holds,
}: {
  readonly heading: string;
  readonly title: string;
  readonly holds: readonly string[];
}): React.JSX.Element => (
  <section className="flex flex-col gap-1 border-t-hairline border-table-divider py-4">
    <h3 className="m-0 text-control font-normal text-ink-tertiary">{heading}</h3>
    <p className="m-0 text-row font-medium text-ink wrap-anywhere">{title}</p>
    <ul role="list" className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
      {holds.map((words) => (
        <li key={words} className="text-control text-ink-secondary wrap-anywhere">
          {words}
        </li>
      ))}
    </ul>
  </section>
);

const refusedWords = (
  t: Translate,
  answer: Exclude<ChangeAnswer, { readonly kind: 'saved' }>,
): string => {
  if (answer.kind === 'failed') return answer.words;
  if (answer.kind === 'gone') return t('projects.itemTemplates.replaceGone');
  // A replacement sends no name, so the name is never what is refused.
  return t(
    answer.kind === 'changed' && answer.now !== null
      ? 'projects.itemTemplates.changedShown'
      : 'projects.itemTemplates.changedByAnother',
  );
};

export const ReplaceTemplateDialog = ({
  projectKey,
  template,
  item,
  described,
  madeAt,
  has,
  told,
  changes,
  onClose,
}: {
  readonly projectKey: string;
  readonly template: ItemTemplate;
  readonly item: SnapshotItem;
  readonly described: boolean;
  readonly madeAt: string;
  readonly has: ProjectItems;
  /** The people the project names, beside the workspace's members. */
  readonly told: readonly User[] | undefined;
  readonly changes: TemplateChanges;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  const cycle = useActionCycle();
  // Read again where somebody else had changed it, so what goes is what is there.
  const [now, setNow] = useState(template);
  const [refusal, setRefusal] = useState<string | null>(null);
  const { workspace } = useWorkspace();
  const people = knownPeople(useMembers(workspace.id).data, told) ?? [];
  const { dayOf } = useWorkspaceDays();
  const comes = factsOf(item, has, described);
  const tooMany = comes.under > ITEM_TEMPLATE_ITEMS_UNDER_MAX;
  const key = itemKeyOf(projectKey, item.number);
  const replace = async (): Promise<void> => {
    setRefusal(null);
    const answer = await changes.update(now, { fromItemId: item.id });
    if (answer.kind !== 'saved') {
      if (answer.kind === 'changed' && answer.now !== null) setNow(answer.now);
      const words = refusedWords(t, answer);
      setRefusal(words);
      throw new Error(words);
    }
    show({
      glyph: 'check',
      message: t('projects.itemTemplates.replaced', { name: now.name, key }),
    });
  };
  const said = tooMany
    ? t('projects.itemTemplates.tooManyUnder', {
        max: ITEM_TEMPLATE_ITEMS_UNDER_MAX,
        count: comes.under,
      })
    : refusal;
  return (
    <WorkDialog
      narrow
      pinnedFooter="always"
      onClose={onClose}
      title={t('projects.itemTemplates.replaceTitle', { name: now.name })}
      description={t('projects.itemTemplates.replaceAbout')}
      closeLabel={t('common.close')}
      footer={
        <>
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
            {t('projects.itemTemplates.replaceConfirm')}
          </ActionButton>
        </>
      }
    >
      <div className="mt-4">
        <Side
          heading={t('projects.itemTemplates.goes')}
          title={itemItself(now.definition).title}
          holds={heldWords(
            t,
            locale,
            factsOfTemplate(now.definition, has),
            valuesOfTemplate(now.definition, people),
          )}
        />
        <Side
          heading={t('projects.itemTemplates.comes')}
          title={`${key} ${item.title}`}
          holds={heldWords(t, locale, comes, valuesOfItem(item, has, dayOf(madeAt), people))}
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
