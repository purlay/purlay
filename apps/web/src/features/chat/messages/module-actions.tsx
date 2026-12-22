/**
 * What the modules run here add to a message (D-460): an item in its More menu (Projects' Fikre dönüştür) and the note one of
 * them wrote under it for this person. Chat names no module: the items are the registry's (`messageActionsOf`), each drawn from
 * its manifest's words while its own chunk loads and then by that chunk, and the notes are the core's (`message-notes`), so a
 * feed draws them without loading any module.
 *
 * A guest is offered no item a module keeps for full members, and its chunk is never asked for: no request a guest's menu would
 * make, no code it would load.
 */
import type { Message } from '@purlay/types';
import { Fragment, useEffect, useMemo } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { Icon } from '../../../components/icon';
import { useChannelType } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import type { MessageActionItem, ModuleMessageAction } from '../../../modules/manifest';
import { useMessageNote } from '../../../modules/message-notes';
import { messageActionsOf, type MessageActionOf } from '../../../modules/registry';
import { handledByBrowser, useRoute } from '../../../router/router-provider';
import { MenuItem } from '../../../ui/menu';
import { useModulesIfAny } from '../../session/session';
import { RenderBoundary } from '../../shell/failure-boundary';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { useWorkspaceIfAny } from '../../shell/workspace';

type Load = ModuleMessageAction['load'];

/**
 * Each chunk's item once it is here, for the page's life: every row's menu draws the same one. Asked for once; a chunk that
 * failed is not in the map and is asked for again the next time a bar is shown. A store, not `lazy`, so a menu that opens
 * after the chunk came draws the item at once, with no frame of its stand-in.
 */
const loaded = createStore<ReadonlyMap<Load, MessageActionItem>>(() => new Map());
const asked = new Set<Load>();

const loadItem = (load: Load): void => {
  if (asked.has(load) || loaded.getState().has(load)) return;
  asked.add(load);
  load()
    .then(({ default: Item }) => {
      loaded.setState((items) => new Map(items).set(load, Item), true);
    })
    // Its item stays drawn as its manifest says it, not to be chosen; the next bar shown asks again.
    .catch(() => undefined)
    .finally(() => {
      asked.delete(load);
    });
};

/**
 * The items the modules run here add to the menu of a message in this channel, for whoever is signed in to this workspace. Until
 * the channel list says the channel is public, it is taken for one that is not: an item for public channels is never offered on
 * a guess.
 */
export const useMessageActions = (channelId: string): readonly MessageActionOf[] => {
  const modules = useModulesIfAny();
  const scope = useWorkspaceIfAny();
  const access = scope?.access.kind ?? null;
  const publicChannel =
    useChannelType(scope?.workspace.id ?? '', channelId, scope !== null) === 'public';
  // Outside a workspace (a row drawn alone) there is nobody to offer them to.
  return useMemo(
    () => (access === null ? [] : messageActionsOf(modules, access === 'guest', publicChannel)),
    [modules, access, publicChannel],
  );
};

/**
 * Asks for the items' chunks once a message's bar is shown, before its menu can open, so the menu finds them there. A chunk
 * that fails to load leaves its item drawn as its manifest says it, and not to be chosen, until a bar asks again.
 */
export const usePreloadedMessageActions = (
  actions: readonly MessageActionOf[],
  shown: boolean,
): void => {
  useEffect(() => {
    if (!shown) return;
    for (const { action } of actions) loadItem(action.load);
  }, [actions, shown]);
};

/** The item as its manifest says it, while its chunk is on its way: drawn where it will be, not yet chosen. */
const Waiting = ({ action }: { readonly action: ModuleMessageAction }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <MenuItem
      glyph={action.glyph}
      {...(action.shortcut === undefined ? {} : { shortcut: action.shortcut })}
      disabled
      onSelect={() => undefined}
    >
      {t(action.label)}
    </MenuItem>
  );
};

/** The message's row, given the focus: where a dialog opened from its menu leaves it, the menu's button gone with the menu. */
const refocusOf = (messageId: string) => (): void => {
  const row = document.querySelector(
    `[data-message-row][data-message-id="${CSS.escape(messageId)}"]`,
  );
  if (row instanceof HTMLElement) row.focus();
};

/**
 * The action as its item may draw it: its letter is gone while single keys are off (D-453), so neither its key cap, its
 * `aria-keyshortcuts` nor the letter that chooses it is there. Chat applies the gate in this one place for every module's item
 * (its stand-in included), on every render, so a menu that is open when the setting changes is drawn again with it.
 */
const gated = (
  action: ModuleMessageAction,
  shown: (shortcut: string) => string | undefined,
): ModuleMessageAction => {
  const { shortcut, ...rest } = action;
  const key = shortcut === undefined ? undefined : shown(shortcut);
  return key === undefined ? rest : { ...rest, shortcut: key };
};

export const ModuleMessageItems = ({
  actions,
  message,
}: {
  readonly actions: readonly MessageActionOf[];
  readonly message: Message;
}): React.JSX.Element => {
  const { shown } = useSingleKeys();
  const items = useStore(loaded);
  // A menu opened before any bar was shown (from the keyboard) asks for them itself.
  useEffect(() => {
    for (const { action } of actions) loadItem(action.load);
  }, [actions]);
  return (
    <>
      {actions.map(({ module, action }) => {
        const Item = items.get(action.load);
        const drawn = gated(action, shown);
        const waiting = <Waiting action={drawn} />;
        if (Item === undefined) return <Fragment key={module}>{waiting}</Fragment>;
        return (
          <RenderBoundary key={module} fallback={waiting}>
            <Item action={drawn} message={message} refocus={refocusOf(message.id)} />
          </RenderBoundary>
        );
      })}
    </>
  );
};

/** The note a module wrote under this message for this person: a link to what it made. */
export const ModuleMessageNote = ({
  messageId,
  meId,
}: {
  readonly messageId: string;
  readonly meId: string;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const { navigate } = useRoute();
  const scope = useWorkspaceIfAny();
  const note = useMessageNote(meId, messageId);
  if (note === null || scope === null) return null;
  const address = `/w/${scope.workspace.slug}/${note.path}`;
  return (
    <a
      href={address}
      data-message-note=""
      onClick={(event) => {
        if (handledByBrowser(event)) return;
        event.preventDefault();
        navigate(address);
      }}
      className="inline-flex items-center gap-1 rounded-sm text-caption text-ink-subtle underline-offset-2 hover:text-ink hover:underline"
    >
      <Icon name={note.glyph} size="sm" />
      {note.words(t)}
    </a>
  );
};
