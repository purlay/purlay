/** Personal navigation forms use the existing dialog, field and native select primitives. */
import { useId, useRef, useState } from 'react';
import { CHANNEL_GROUP_NAME_MAX, type Channel, type ChannelGroup } from '@purlay/types';
import { codeOf, useDescribeFailure } from '../../../data/failure';
import { begunDraft, useBegunDraft } from '../../../data/use-begun-draft';
import { begunForm, useBegunForm } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { CancelBegun } from '../../../ui/cancel-begun';
import { Dialog } from '../../../ui/dialog';
import { useStillHere } from '../../../ui/per-opening';
import { Select } from '../../../ui/select';
import { TextField } from '../../../ui/text-field';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { useChannelGroups } from './groups-data';
import { useGroupActions } from './group-actions';

interface Door {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly returnFocus?: () => HTMLElement | null;
}

/** A group's name begun and not made, by workspace; and one being changed, by the group (D-520). */
const NEW_GROUP = begunDraft<{ readonly name: string }>({ keeps: ['name'] });
const EMPTY = { name: '' };
const RENAMED_GROUP = begunForm<{ readonly name: string }>(['name']);

/** What the two forms differ in: where their words are kept, and what a save of them ends. */
interface GroupWords {
  readonly name: string;
  readonly back: boolean;
  readonly meanwhile: boolean;
  readonly change: (name: string) => void;
  readonly clear: () => void;
  readonly done: () => void;
  /** Save was pressed: the id to save under, and what to call once the server took it. */
  readonly press: () => { readonly id: string; readonly saved: () => void };
}

const GroupForm = ({
  open,
  onOpenChange,
  returnFocus,
  renaming,
  words,
}: Door & { readonly renaming: boolean; readonly words: GroupWords }): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const { save } = useGroupActions();
  const [error, setError] = useState<{
    readonly field: 'name' | 'form';
    readonly message: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const stillHere = useStillHere();
  const field = useRef<HTMLInputElement>(null);
  const form = useId();
  const { name } = words;
  const submit = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (pending.current) return;
    if (name.trim() === '') {
      setError({ field: 'name', message: t('channelGroups.nameRequired') });
      return;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    const saving = words.press();
    try {
      await save(saving.id, name);
      saving.saved();
      if (stillHere()) onOpenChange(false);
    } catch (failure) {
      const code = codeOf(failure);
      setError({
        field:
          code === 'CHANNEL_GROUP_NAME_TAKEN' || code === 'VALIDATION_FAILED' ? 'name' : 'form',
        message: describe(failure),
      });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t(renaming ? 'channelGroups.rename' : 'channelGroups.create')}
      {...(returnFocus === undefined ? {} : { returnFocus })}
      description={t('channelGroups.description')}
      closeLabel={t('common.close')}
      footer={
        <>
          <CancelBegun
            begun={words}
            onClose={() => {
              onOpenChange(false);
            }}
          />
          <Button type="submit" form={form} variant="primary" busy={busy}>
            {t(renaming ? 'channelGroups.save' : 'channelGroups.createButton')}
          </Button>
        </>
      }
    >
      <form
        id={form}
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <TextField
          ref={field}
          label={t('channelGroups.name')}
          value={name}
          maxLength={CHANNEL_GROUP_NAME_MAX}
          required
          autoComplete="off"
          {...(error?.field === 'name' ? { error: error.message } : {})}
          onChange={(event) => {
            words.change(event.target.value);
          }}
        />
        <BegunNotice
          back={words.back}
          meanwhile={words.meanwhile ? [t('channelGroups.name')] : []}
          onClear={() => {
            words.clear();
            setError(null);
            field.current?.focus();
          }}
        />
        {error?.field === 'form' && (
          <p role="alert" className="text-label text-danger-text">
            {error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
};

const NewGroup = (door: Door): React.JSX.Element => {
  const { workspace } = useWorkspace();
  const begun = useBegunDraft(NEW_GROUP, {
    userId: useSession().user.id,
    about: workspace.id,
    empty: EMPTY,
  });
  return (
    <GroupForm
      {...door}
      renaming={false}
      words={{
        name: begun.draft.name,
        back: begun.back,
        meanwhile: false,
        change: (name): void => {
          begun.change({ name });
        },
        clear: begun.clear,
        done: begun.done,
        press: () => {
          const making = begun.press();
          return {
            id: making.id,
            saved: (): void => {
              making.made();
            },
          };
        },
      }}
    />
  );
};

const RenamedGroup = ({
  group,
  ...door
}: Door & { readonly group: ChannelGroup }): React.JSX.Element => {
  const now = { name: group.name };
  const begun = useBegunForm(RENAMED_GROUP, {
    userId: useSession().user.id,
    about: group.id,
    now,
  });
  return (
    <GroupForm
      {...door}
      renaming
      words={{
        name: begun.values.name,
        back: begun.back,
        meanwhile: begun.meanwhile.length > 0,
        change: (name): void => {
          begun.change({ name });
        },
        clear: begun.clear,
        done: begun.done,
        press: () => {
          const saving = begun.press()(now);
          return {
            id: group.id,
            saved: (): void => {
              saving.saved(['name'], { name: begun.values.name });
            },
          };
        },
      }}
    />
  );
};

export const ChannelGroupEditor = ({
  group = null,
  ...door
}: Door & {
  readonly group?: ChannelGroup | null;
}): React.JSX.Element =>
  group === null ? <NewGroup {...door} /> : <RenamedGroup group={group} {...door} />;

export const DeleteChannelGroupDialog = ({
  open,
  onOpenChange,
  group,
  returnFocus,
}: Door & {
  readonly group: ChannelGroup;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const { remove } = useGroupActions();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const submit = async (): Promise<void> => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await remove(group);
      onOpenChange(false);
    } catch (failure) {
      setError(describe(failure));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('channelGroups.deleteTitle', { name: group.name })}
      {...(returnFocus === undefined ? {} : { returnFocus })}
      description={t('channelGroups.deleteDescription')}
      closeLabel={t('common.close')}
      focusFirst="dialog"
      footer={
        <>
          <Button
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            busy={busy}
            onClick={() => {
              void submit();
            }}
          >
            {t('channelGroups.delete')}
          </Button>
        </>
      }
    >
      {error !== null && (
        <p role="alert" className="text-label text-danger-text">
          {error}
        </p>
      )}
    </Dialog>
  );
};

export const MoveChannelGroupDialog = ({
  open,
  onOpenChange,
  channel,
  returnFocus,
}: Door & {
  readonly channel: Channel;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const groups = useChannelGroups();
  const { move } = useGroupActions();
  const [selected, setSelected] = useState(channel.sidebarGroupId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const field = useId();
  const submit = async (): Promise<void> => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await move(channel, selected === '' ? null : selected);
      onOpenChange(false);
    } catch (failure) {
      setError(describe(failure));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('channelGroups.moveTitle', { name: channel.name ?? '' })}
      {...(returnFocus === undefined ? {} : { returnFocus })}
      description={t('channelGroups.moveDescription')}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={groups.isPending || groups.isError}
            onClick={() => {
              void submit();
            }}
          >
            {t('channelGroups.moveButton')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <label htmlFor={field} className="text-label font-medium text-ink">
          {t('channelGroups.name')}
        </label>
        <Select
          id={field}
          value={selected}
          disabled={groups.isPending || groups.isError}
          onChange={(event) => {
            setSelected(event.target.value);
          }}
        >
          <option value="">{t('sidebar.channels')}</option>
          {(groups.data?.data ?? []).map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </Select>
        {groups.isPending && (
          <p role="status" className="text-caption text-ink-muted">
            {t('channelGroups.loading')}
          </p>
        )}
        {groups.isError && (
          <>
            <p role="alert" className="text-label text-danger-text">
              {t('channelGroups.loadFailed')}
            </p>
            <Button
              onClick={() => {
                void groups.refetch();
              }}
            >
              {t('common.retry')}
            </Button>
          </>
        )}
        {groups.isSuccess && groups.data.data.length === 0 && (
          <p className="text-caption text-ink-muted">{t('channelGroups.createHint')}</p>
        )}
        {error !== null && (
          <p role="alert" className="text-label text-danger-text">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
};
