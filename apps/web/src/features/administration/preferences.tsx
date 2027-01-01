/**
 * What the server is called and where its help is (`identity`), and who may make an account on it. The first, begun and left, is
 * there again (D-520); the second is not kept, for it decides who gets in.
 */
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ALLOWED_EMAIL_DOMAINS_MAX,
  type ServerPreferences,
  type ServerPreferencesRequest,
} from '@purlay/types';
import { begunForm, useBegunForm } from '../../data/use-begun-form';
import { useI18n } from '../../i18n/i18n-provider';
import { BegunNotice } from '../../ui/begun-notice';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { TextField } from '../../ui/text-field';
import { SaveOutcome, SettingsCard } from '../settings/page';
import { ChangeFailure, Inset } from '../settings/server-parts';
import { isSetupFailure } from '../setup/client';
import { allowedDomains } from './allowed-domains';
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

type PreferenceField = keyof ServerPreferencesRequest;

/** `wrong`: the fields that were refused, here or by the server, each said at its own. */
type Outcome =
  | 'saved'
  | 'changed'
  | { readonly failure: unknown }
  | { readonly wrong: readonly PreferenceField[] }
  | null;

const isWrong = (outcome: Outcome, field: PreferenceField): boolean =>
  typeof outcome === 'object' &&
  outcome !== null &&
  'wrong' in outcome &&
  outcome.wrong.includes(field);

/** The form's fields a refusal names; none, and the refusal is said as a whole. */
const refusedFields = (
  failure: unknown,
  fields: readonly PreferenceField[],
): readonly PreferenceField[] =>
  isSetupFailure(failure) && failure.code === 'VALIDATION_FAILED'
    ? fields.filter((field) => field in failure.fields)
    : [];

/** What a form wants saved, or why nothing is sent. */
type Wanted =
  | { readonly input: ServerPreferencesRequest; readonly saved: () => void }
  | { readonly wrong: readonly PreferenceField[] }
  | 'changed';

/** Sends one change and says what came of it; `work` answers the request, or that nothing is sent. */
const usePreferencesSave = (
  fields: readonly PreferenceField[],
): {
  readonly busy: boolean;
  readonly outcome: Outcome;
  readonly edited: () => void;
  /** The words went: what was said of them goes too. */
  readonly cleared: () => void;
  readonly save: (work: () => Promise<Wanted>) => Promise<void>;
} => {
  const client = useAdministrationClient();
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  return {
    busy,
    outcome,
    edited: (): void => {
      setOutcome((before) =>
        before === 'saved' || (typeof before === 'object' && before !== null && 'wrong' in before)
          ? null
          : before,
      );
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
        if (wanted === 'changed' || 'wrong' in wanted) {
          setOutcome(wanted);
          return;
        }
        const { input, saved } = wanted;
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
        const wrong = refusedFields(failure, fields);
        setOutcome(wrong.length === 0 ? { failure } : { wrong });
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
  const form = useRef<HTMLFormElement>(null);
  const formId = useId();
  useEffect(() => {
    if (typeof outcome === 'object' && outcome !== null && 'wrong' in outcome)
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [outcome]);
  return (
    // The button stands in the card's foot, as every other card's save does, and sends the form by its id.
    <SettingsCard
      title={title}
      description={description}
      footer={
        <>
          <SaveOutcome
            outcome={outcome === 'saved' ? { ok: true, words: t('admin.saved') } : null}
          />
          <Button type="submit" form={formId} variant="primary" busy={busy}>
            {t('admin.savePreferences')}
          </Button>
        </>
      }
    >
      <Inset>
        <form
          id={formId}
          ref={form}
          className="flex max-w-dialog flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
        >
          {children}
          {outcome === 'changed' && (
            <p role="alert" className="text-body text-danger-text">
              {t('begun.notSaved')}
            </p>
          )}
          {typeof outcome === 'object' && outcome !== null && 'failure' in outcome && (
            <ChangeFailure failure={outcome.failure} />
          )}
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
/** In the order they stand on the screen, each with its label, the most it may hold, its name in the contract and why it is refused. */
const IDENTITY = [
  {
    field: 'name',
    sent: 'displayName',
    label: 'admin.identity.name',
    refused: 'admin.identity.nameWrong',
    max: 100,
  },
  {
    field: 'support',
    sent: 'supportUrl',
    refused: 'admin.identity.supportWrong',
    label: 'admin.identity.support',
    hint: 'admin.identity.supportHint',
    max: 2048,
  },
  {
    field: 'privacy',
    sent: 'privacyUrl',
    refused: 'admin.identity.legalWrong',
    label: 'admin.identity.privacy',
    hint: 'admin.identity.legalHint',
    max: 2048,
  },
  {
    field: 'terms',
    sent: 'termsUrl',
    refused: 'admin.identity.legalWrong',
    label: 'admin.identity.terms',
    hint: 'admin.identity.legalHint',
    max: 2048,
  },
] as const satisfies readonly {
  readonly field: keyof IdentityFields;
  readonly [more: string]: unknown;
}[];
const IDENTITY_FIELDS = IDENTITY.map(({ field }) => field);
const IDENTITY_SENT = IDENTITY.map(({ sent }) => sent);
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
  const { busy, outcome, edited, cleared, save } = usePreferencesSave(IDENTITY_SENT);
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
      if (input.displayName === '') return { wrong: ['displayName'] };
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
      {IDENTITY.map(({ field, sent, label, refused, max, ...rest }, at) => (
        <Fragment key={field}>
          <TextField
            {...(at === 0 ? { ref: first } : {})}
            label={t(label)}
            {...('hint' in rest ? { hint: t(rest.hint) } : {})}
            {...(isWrong(outcome, sent) ? { error: t(refused) } : {})}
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

const ADMISSION_SENT = ['allowedEmailDomains'] as const;

const AdmissionForm = ({ current }: { readonly current: ServerPreferences }): React.JSX.Element => {
  const { t } = useI18n();
  const { busy, outcome, edited, save } = usePreferencesSave(ADMISSION_SENT);
  const [dirty, setDirty] = useState(false);
  const [domains, setDomains] = useState(current.allowedEmailDomains.join(', '));
  const [approval, setApproval] = useState(current.requireAccountApproval);
  useEffect(() => {
    if (dirty) return;
    setDomains(current.allowedEmailDomains.join(', '));
    setApproval(current.requireAccountApproval);
  }, [current, dirty]);
  const typed = allowedDomains(domains);
  const submit = async (): Promise<void> => {
    await save(() =>
      Promise.resolve(
        typed.refused.length > 0 || typed.taken.length > ALLOWED_EMAIL_DOMAINS_MAX
          ? { wrong: ADMISSION_SENT }
          : {
              input: { allowedEmailDomains: [...typed.taken], requireAccountApproval: approval },
              saved: (): void => {
                setDirty(false);
              },
            },
      ),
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
        {...(isWrong(outcome, 'allowedEmailDomains')
          ? {
              error:
                typed.refused.length > 0
                  ? t('admin.domainsWrong', { domains: typed.refused.join(', ') })
                  : t('admin.domainsMany', { count: ALLOWED_EMAIL_DOMAINS_MAX }),
            }
          : {})}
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
