/**
 * One of a project's repeats in their window (D-521): what it makes, how often and when next, for whom and by whom, why it could not
 * be made, and for who may, the menu that changes it.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { User } from '@purlay/types';
import { knownRule, type ListedRepeat } from '../../../data/endpoints/projects-item-repeats';
import { useI18n } from '../../../i18n/i18n-provider';
import { leftWords } from '../item-templates/template-words';
import { ItemActionMenu, ItemMenuOpener } from '../parts/item-menu';
import { PlacePicker } from '../parts/place-picker';
import { WorkIconButton } from '../parts/work-button';
import { WorkConfirmDialog } from '../parts/work-dialog';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { WorkMenuItem, WorkMenuSeparator } from '../parts/work-menu';
import { useWorkToast } from '../parts/work-toast';
import type { Place } from '../project-work';
import { useToday } from '../today';
import { Standing } from './repeat-parts';
import { lineWords } from './repeat-words';
import type { ListedReads } from './repeats-query';
import { useRepeatWays } from './use-repeat-ways';
import { useRepeatWrites } from './use-repeat-writes';

const glyphOf = ({ pausedAt, nextOn }: ListedRepeat): WorkGlyphName =>
  pausedAt !== null ? 'pause' : nextOn === null ? 'calendar' : 'repeat';

/** What the row says under its title, a line each. */
const RowFacts = ({
  repeat,
  people,
}: {
  readonly repeat: ListedRepeat;
  readonly people: readonly User[];
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const today = useToday();
  const nameOf = (id: string | null): string | undefined =>
    people.find((each) => each.id === id)?.displayName;
  const assignee = nameOf(repeat.assigneeId);
  const setter = nameOf(repeat.setBy);
  const given =
    assignee !== undefined
      ? t('projects.itemRepeats.givenTo', { name: assignee })
      : t(
          repeat.assigneeId === null
            ? 'projects.itemRepeats.givenToNobody'
            : 'projects.items.assignedFormer',
        );
  const setBy =
    setter === undefined
      ? t('projects.itemRepeats.setByFormer')
      : t('projects.itemRepeats.setBy', { name: setter });
  const left = leftWords(t, locale, repeat.left);
  return (
    <>
      <span className="text-control text-ink-secondary wrap-anywhere">
        {lineWords(t, locale, { ...repeat, occursOn: repeat.startsOn }, today)}
      </span>
      <span className="text-meta text-ink-tertiary wrap-anywhere">
        {given} · {setBy}
      </span>
      {repeat.parentLeft ? (
        <span className="text-meta text-ink-tertiary">{t('projects.itemRepeats.parentLeft')}</span>
      ) : null}
      {left === null ? null : <span className="text-meta text-ink-tertiary">{left}</span>}
      {repeat.refusal === null || repeat.pausedAt !== null ? null : (
        <Standing repeat={repeat} mayChange />
      )}
    </>
  );
};

/** Its pause, its end and its delete, done at once from the row; what is refused is said over the window, which stays. */
const useRowWays = (
  projectId: string,
  repeat: ListedRepeat,
  reads: ListedReads,
): {
  readonly working: boolean;
  readonly turn: () => Promise<void>;
  readonly remove: () => Promise<void>;
} => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const { id, title, pausedAt } = repeat;
  const ways = useRepeatWays(useRepeatWrites(projectId, reads.readsOf(id)), title);
  const [working, setWorking] = useState(false);
  // One at a time: a second press before the first is answered would be made over what it is about to change.
  const busy = useRef(false);
  const once = async (work: () => Promise<string | null>): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    const words = await work();
    busy.current = false;
    setWorking(false);
    if (words === null) return;
    show({ tone: 'error', message: words });
    // Refused for what this window does not know yet: who may change it, or that the project is archived.
    await reads.readAgain();
  };
  return {
    working,
    turn: () =>
      once(async () => {
        const answer = await ways.setPaused(repeat, pausedAt === null);
        if (answer === null) return null;
        if (answer.kind === 'refused') return answer.refusal.words;
        return t(
          answer.kind === 'elsewhere'
            ? 'projects.itemRepeats.list.gone'
            : 'projects.itemRepeats.list.changed',
          { title },
        );
      }),
    remove: () =>
      once(async () => {
        const why = await ways.remove(repeat);
        return why?.words ?? null;
      }),
  };
};

export const RepeatRow = ({
  projectId,
  projectKey,
  repeat,
  people,
  mayChange,
  reading,
  itemPlaces,
  reads,
  onEdit,
  onReplace,
  goHome,
}: {
  readonly projectId: string;
  readonly projectKey: string;
  readonly repeat: ListedRepeat;
  readonly people: readonly User[];
  readonly mayChange: boolean;
  /** Being read to be opened. */
  readonly reading: boolean;
  /** The items its copy can be replaced with. */
  readonly itemPlaces: readonly Place[];
  readonly reads: ListedReads;
  readonly onEdit: () => void;
  readonly onReplace: (itemId: string) => void;
  /** Where the focus goes from a row that has gone. */
  readonly goHome: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { working, turn, remove } = useRowWays(projectId, repeat, reads);
  const row = useRef<HTMLLIElement>(null);
  const home = useRef(goHome);
  home.current = goHome;
  useLayoutEffect(() => {
    const leaving = row.current;
    return (): void => {
      // Deleted here or by somebody else: only who was on it is taken to the window's name.
      if (leaving?.contains(document.activeElement) === true) home.current();
    };
  }, []);
  const { title } = repeat;
  const busy = reading || working;
  const readable = knownRule(repeat.rule) !== null;
  const menuName = t('projects.itemTemplates.rowMenu', { name: title });
  return (
    <li
      ref={row}
      data-window-row={repeat.id}
      className="flex min-h-14 items-start gap-3 border-b-hairline border-table-divider py-3"
    >
      <WorkGlyph
        name={busy ? 'waiting' : glyphOf(repeat)}
        className={
          busy
            ? 'action-spin mt-hair shrink-0 text-ink-tertiary'
            : 'mt-hair shrink-0 text-ink-tertiary'
        }
      />
      <span className="flex min-w-0 flex-1 flex-col gap-hair">
        <span className="text-row font-medium text-ink wrap-anywhere">{title}</span>
        <RowFacts repeat={repeat} people={people} />
      </span>
      {mayChange ? (
        <PlacePicker
          label={t('projects.itemRepeats.replacePick', { title })}
          projectKey={projectKey}
          places={itemPlaces}
          outLabel={null}
          value={null}
          open={picking}
          onOpenChange={setPicking}
          onChange={(itemId) => {
            if (itemId !== null) onReplace(itemId);
          }}
          trigger={
            <ItemActionMenu
              label={menuName}
              trigger={<WorkIconButton glyph="more" label={menuName} />}
            >
              {/* A rhythm of a later release is neither shown nor written by this one; that it goes is all that can be asked. */}
              {readable ? (
                <>
                  <WorkMenuItem glyph="edit" onSelect={onEdit}>
                    {t('projects.itemTemplates.edit')}
                  </WorkMenuItem>
                  <ItemMenuOpener
                    glyph="refresh"
                    onOpen={() => {
                      setPicking(true);
                    }}
                  >
                    {t('projects.itemTemplates.replace')}
                  </ItemMenuOpener>
                  {repeat.pausedAt === null && repeat.nextOn === null ? null : (
                    <WorkMenuItem
                      glyph={repeat.pausedAt === null ? 'pause' : 'repeat'}
                      onSelect={() => {
                        void turn();
                      }}
                    >
                      {t(
                        repeat.pausedAt === null
                          ? 'projects.itemRepeats.pause'
                          : 'projects.itemRepeats.resume',
                      )}
                    </WorkMenuItem>
                  )}
                  <WorkMenuSeparator />
                </>
              ) : null}
              <WorkMenuItem
                glyph="trash"
                danger
                onSelect={() => {
                  setDeleting(true);
                }}
              >
                {t('projects.itemRepeats.deleteNow')}
              </WorkMenuItem>
            </ItemActionMenu>
          }
        />
      ) : null}
      <WorkConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('projects.itemRepeats.deleteTitle')}
        description={t('projects.itemRepeats.deleteAbout', { title })}
        confirmLabel={t('projects.itemRepeats.deleteNow')}
        confirmGlyph="trash"
        returnFocus={goHome}
        onConfirm={() => {
          void remove();
        }}
      />
    </li>
  );
};
