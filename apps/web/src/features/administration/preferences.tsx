/**
 * What the server is called and where its help is (`identity`), and who may make an account on it. The first, begun and left, is
 * there again (D-520); the second is not kept, for it decides who gets in.
 */
import { Fragment, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Value } from '@sinclair/typebox/value';
import { ServerPreferencesRequest, type ServerPreferences } from '@purlay/types';
import { begunForm, useBegunForm } from '../../data/use-begun-form';
import { useI18n } from '../../i18n/i18n-provider';
import { BegunNotice } from '../../ui/begun-notice';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { TextField } from '../../ui/text-field';
import { SettingsCard } from '../settings/page';
import { ChangeFailure, Inset } from '../settings/server-parts';
import { useSession } from '../session/session';
import { useAdministrationClient } from './context';
import { QueryState } from './parts';
import { keys } from '../../data/keys';

export const ServerPreferencesCard = ({
  identity = false,
}: {
  readonly identity?: boolean;
}): React.JSX.Element => {
  const client = useAdministrationClient();
  const query = useQuery({
    queryKey: keys.serverPreferences,
    queryFn: async ({ signal }) => await client.preferences(signal),
    // No frame tells of another administrator's change.
    refetchOnMount: 'always',
    retry: false,
  });
  return (
    <QueryState query={query}>
      {(data) => (identity ? <IdentityForm current={data} /> : <AdmissionForm current={data} />)}
    </QueryState>
  );
};

type Outcome = 'saved' | 'invalid' | 'changed' | { readonly failure: unknown } | null;

/** Sends one change and says what came of it; `work` answers the request, or that nothing was sent. */
const usePreferencesSave = (): {
  readonly busy: boolean;
  readonly outcome: Outcome;
  readonly edited: () => void;
  /** The words went: what was said of them goes too. */
  readonly cleared: () => void;
  readonly save: (
    work: () => Promise<
      { readonly input: ServerPreferencesRequest; readonly saved: () => void } | 'changed'
    >,
  ) => Promise<void>;
} => {
  const client = useAdministrationClient();
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  return {
    busy,
    outcome,
    edited: (): void => {
      setOutcome((before) => (before === 'saved' ? null : before));
    },
    cleared: (): void => {
      setOutcome(null);
    },
    save: async (work): Promise<void> => {
      if (busy) return;
      setOutcome(null);
      setBusy(true);
      try {
        const wanted = await work();
        if (wanted === 'changed') {
          setOutcome('changed');
          return;
        }
        const { input, saved } = wanted;
        if (!Value.Check(ServerPreferencesRequest, input)) {
          setOutcome('invalid');
          return;
        }
        await client.savePreferences(input);
        // Keep the confirmed change if reading the server again fails.
        queries.setQueryData<ServerPreferences>(keys.serverPreferences, (before) =>
          before === undefined ? undefined : { ...before, ...input },
        );
        saved();
        setOutcome('saved');
        await queries.invalidateQueries({ queryKey: ['instance'] });
        // The list of domains decides whether people can be added by a link, which the question before a disconnect says.
        await queries.invalidateQueries({ queryKey: keys.serverSettings });
        await queries.invalidateQueries({ queryKey: keys.serverAudit });
      } catch (failure) {
        setOutcome({ failure });
      } finally {
        setBusy(false);
      }
    },
  };
};

/** The card both forms stand in: its fields, what came of the last save, and the button that saves. */
const PreferencesCard = ({
  title,
  description,
  busy,
  outcome,
  onSave,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly busy: boolean;
  readonly outcome: Outcome;
  readonly onSave: () => void;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <SettingsCard title={title} description={description}>
      <Inset>
        <form
          className="flex max-w-dialog flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
        >
          {children}
          {(outcome === 'invalid' || outcome === 'changed') && (
            <p role="alert" className="text-body text-danger-text">
              {t(outcome === 'invalid' ? 'admin.preferencesInvalid' : 'begun.notSaved')}
            </p>
          )}
          {typeof outcome === 'object' && outcome !== null && (
            <ChangeFailure failure={outcome.failure} />
          )}
          {outcome === 'saved' && (
            <p role="status" className="text-body text-ink-muted">
              {t('admin.saved')}
            </p>
          )}
          <Button type="submit" variant="primary" busy={busy} className="self-start">
            {t('admin.savePreferences')}
          </Button>
        </form>
      </Inset>
    </SettingsCard>
  );
};

interface IdentityFields {
  readonly name: string;
  readonly support: string;
  readonly privacy: string;
  readonly terms: string;
}
/** In the order they stand on the screen, each with its label and the most it may hold. */
const IDENTITY = [
  { field: 'name', label: 'admin.identity.name', max: 100 },
  {
    field: 'support',
    label: 'admin.identity.support',
    hint: 'admin.identity.supportHint',
    max: 2048,
  },
  {
    field: 'privacy',
    label: 'admin.identity.privacy',
    hint: 'admin.identity.legalHint',
    max: 2048,
  },
  { field: 'terms', label: 'admin.identity.terms', hint: 'admin.identity.legalHint', max: 2048 },
] as const satisfies readonly {
  readonly field: keyof IdentityFields;
  readonly [more: string]: unknown;
}[];
const IDENTITY_FIELDS = IDENTITY.map(({ field }) => field);
const IDENTITY_LABELS = Object.fromEntries(
  IDENTITY.map(({ field, label }) => [field, label]),
) as Readonly<Record<keyof IdentityFields, (typeof IDENTITY)[number]['label']>>;
const EDIT_IDENTITY = begunForm<IdentityFields>(IDENTITY_FIELDS);

const identityOf = (preferences: ServerPreferences): IdentityFields => ({
  name: preferences.displayName,
  support: preferences.supportUrl ?? '',
  privacy: preferences.privacyUrl ?? '',
  terms: preferences.termsUrl ?? '',
});

const IdentityForm = ({ current }: { readonly current: ServerPreferences }): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const client = useAdministrationClient();
  const queries = useQueryClient();
  const { busy, outcome, edited, cleared, save } = usePreferencesSave();
  const begun = useBegunForm(EDIT_IDENTITY, {
    userId: user.id,
    about: 'server',
    now: identityOf(current),
  });
  const first = useRef<HTMLInputElement>(null);

  // No frame tells of another administrator's change, so what is saved is read once more before a save.
  const submit = async (): Promise<void> => {
    const against = begun.press();
    await save(async () => {
      const fresh = await queries.query({
        queryKey: keys.serverPreferences,
        queryFn: async ({ signal }) => await client.preferences(signal),
        staleTime: 0,
      });
      const saved = identityOf(fresh);
      const sending = against(saved);
      if (sending.unsaid.length > 0) return 'changed';
      const { name, support, privacy, terms } = { ...saved, ...sending.changes };
      const input = {
        displayName: name.trim(),
        supportUrl: support.trim() || null,
        ...(privacy.trim() === saved.privacy ? {} : { privacyUrl: privacy.trim() || null }),
        ...(terms.trim() === saved.terms ? {} : { termsUrl: terms.trim() || null }),
      };
      return {
        input,
        saved: (): void => {
          sending.saved(IDENTITY_FIELDS, identityOf({ ...fresh, ...input }));
        },
      };
    });
  };

  return (
    <PreferencesCard
      title={t('admin.identity')}
      description={t('admin.identity.body')}
      busy={busy}
      outcome={outcome}
      onSave={() => {
        void submit();
      }}
    >
      {IDENTITY.map(({ field, label, max, ...rest }, at) => (
        <Fragment key={field}>
          <TextField
            {...(at === 0 ? { ref: first } : {})}
            label={t(label)}
            {...('hint' in rest ? { hint: t(rest.hint) } : {})}
            value={begun.values[field]}
            readOnly={busy}
            maxLength={max}
            onChange={(event) => {
              edited();
              begun.change({ [field]: event.target.value });
            }}
          />
          {at === 0 && (
            <BegunNotice
              back={begun.back}
              meanwhile={begun.meanwhile.map((name) => t(IDENTITY_LABELS[name]))}
              onClear={() => {
                begun.clear();
                cleared();
                first.current?.focus();
              }}
            />
          )}
        </Fragment>
      ))}
    </PreferencesCard>
  );
};

const AdmissionForm = ({ current }: { readonly current: ServerPreferences }): React.JSX.Element => {
  const { t } = useI18n();
  const { busy, outcome, edited, save } = usePreferencesSave();
  const [dirty, setDirty] = useState(false);
  const [domains, setDomains] = useState(current.allowedEmailDomains.join(', '));
  const [approval, setApproval] = useState(current.requireAccountApproval);
  useEffect(() => {
    if (dirty) return;
    setDomains(current.allowedEmailDomains.join(', '));
    setApproval(current.requireAccountApproval);
  }, [current, dirty]);
  const submit = async (): Promise<void> => {
    await save(() =>
      Promise.resolve({
        input: {
          allowedEmailDomains: [
            ...new Set(
              domains
                .split(/[,\s]+/)
                .map((domain) => domain.trim().toLowerCase())
                .filter(Boolean),
            ),
          ],
          requireAccountApproval: approval,
        },
        saved: (): void => {
          setDirty(false);
        },
      }),
    );
  };
  return (
    <PreferencesCard
      title={t('admin.admissionPolicy')}
      description={t('admin.admissionPolicy.body')}
      busy={busy}
      outcome={outcome}
      onSave={() => {
        void submit();
      }}
    >
      <TextField
        label={t('admin.domains')}
        hint={t('admin.domainsHint')}
        value={domains}
        readOnly={busy}
        onChange={(event) => {
          setDirty(true);
          edited();
          setDomains(event.target.value);
        }}
      />
      <label className="flex items-start gap-3 text-body text-ink">
        <Checkbox
          checked={approval}
          disabled={busy}
          onChange={(event) => {
            setDirty(true);
            edited();
            setApproval(event.target.checked);
          }}
        />
        {t('admin.approvalRequired')}
      </label>
    </PreferencesCard>
  );
};
