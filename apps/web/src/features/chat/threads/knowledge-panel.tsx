import { useEffect, useRef, useState } from 'react';
import type { Message, ThreadKnowledge } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { messageHref } from '../../../router/routes';
import { useRoute } from '../../../router/router-provider';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { Button } from '../../../ui/button';
import { useWorkspace } from '../../shell/workspace';
import { renderContent } from '../../content/render-content';
import { EXTERNAL_LINK } from '../../../ui/external-link';
import { KnowledgeForm } from './knowledge-form';

/** Whether anything was decided: an answer, a reason or a link. A marked question alone is not. */
const isDecided = (kept: ThreadKnowledge | undefined): boolean =>
  kept !== undefined &&
  (kept.acceptedAnswer !== null || kept.decisionNote !== '' || kept.decisionUrl !== null);

/** The decision is read with its source; editing is a deliberate, versioned form (`knowledge-form.tsx`). */
export const KnowledgePanel = ({
  root,
  replies,
  member,
}: {
  readonly root: Message;
  readonly replies: readonly Message[];
  readonly member: boolean;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (!editing && wasEditing.current) {
      focusOnArrival(editButton.current);
      wasEditing.current = false;
    }
  }, [editing]);
  const kept = root.thread?.knowledge;
  if (root.deletedAt !== null) return null;
  const start = (): void => {
    wasEditing.current = true;
    setEditing(true);
  };
  const selected = kept?.acceptedAnswer;
  const decided = isDecided(kept);
  return (
    <section
      className="mx-2 mt-3 flex flex-col gap-3 rounded-row border-hairline border-border-subtle bg-surface-050 p-3"
      aria-label={t('knowledge.title')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-label font-semibold text-ink">{t('knowledge.title')}</h3>
        {member && !editing && (
          // Its padding hangs into the card's, as the thread line's does: a whole control's height
          // and inset made the heading's top margin twice the card's other three.
          <Button ref={editButton} variant="ghost" className="-my-1 -mr-2" onClick={start}>
            {t(decided ? 'knowledge.edit' : 'knowledge.add')}
          </Button>
        )}
      </div>
      {selected != null && (
        <div className="flex flex-col gap-1">
          <span className="text-caption font-semibold text-success-text">
            {t('knowledge.accepted')}
          </span>
          <div className="line-clamp-4 break-words text-body text-ink">
            {renderContent(selected.content)}
          </div>
          <button
            type="button"
            className="w-fit text-label text-accent-text hover:underline"
            onClick={() => {
              navigate(messageHref(workspace.slug, root.channelId, selected.id));
            }}
          >
            {t('knowledge.source')}
          </button>
        </div>
      )}
      {kept?.decisionNote !== undefined && kept.decisionNote !== '' && (
        <p className="whitespace-pre-wrap break-words text-body text-ink">{kept.decisionNote}</p>
      )}
      {kept?.decisionUrl != null && (
        <a
          href={kept.decisionUrl}
          {...EXTERNAL_LINK}
          className="break-all text-label text-accent-text hover:underline"
        >
          {t('knowledge.reference')}
        </a>
      )}
      {!editing && selected == null && !kept?.decisionNote && (
        <p className="text-caption text-ink-muted">{t('knowledge.hint')}</p>
      )}
      {editing && (
        <KnowledgeForm
          root={root}
          replies={replies}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
    </section>
  );
};
