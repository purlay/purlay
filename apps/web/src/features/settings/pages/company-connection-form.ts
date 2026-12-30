/**
 * What the company's sign-in connection is typed as (D-275), a new one's and a saved one's alike. Begun and left, it is there
 * again (D-520) but for its client secret: that is this mounted form's alone, and only that there was one is remembered, so the
 * notice can ask for it.
 */
import type { CompanyIdentityConnection } from '@purlay/types/workspace-identity';
import { useBegunForm, type BegunFields } from '../../../data/use-begun-form';
import { useSession } from '../../session/session';
import { connectionForm } from '../connection-keeping';

export interface ConnectionFields {
  readonly name: string;
  readonly issuer: string;
  readonly domainId: string;
  readonly clientId: string;
  readonly clientSecret: string;
}

export const CONNECTION_FIELDS = [
  'name',
  'issuer',
  'domainId',
  'clientId',
  'clientSecret',
] as const satisfies readonly (keyof ConnectionFields)[];

const COMPANY_CONNECTION = connectionForm<ConnectionFields>({
  name: 'text',
  issuer: 'address',
  domainId: 'choice',
  clientId: 'text',
  clientSecret: 'secret',
});

export const useCompanyConnectionForm = (
  initial: CompanyIdentityConnection | null,
  { workspaceId, firstDomain }: { readonly workspaceId: string; readonly firstDomain: string },
): { readonly begun: BegunFields<ConnectionFields>; readonly opened: ConnectionFields } => {
  const { user } = useSession();
  const opened: ConnectionFields = {
    name: initial?.name ?? '',
    issuer: initial?.issuer ?? '',
    domainId: initial?.domainId ?? firstDomain,
    clientId: initial?.clientId ?? '',
    clientSecret: '',
  };
  const begun = useBegunForm(COMPANY_CONNECTION, {
    userId: user.id,
    about: initial?.id ?? `new:${workspaceId}`,
    now: opened,
  });
  return { begun, opened };
};
