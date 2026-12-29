/**
 * Every fact a company's proof rests on, broken alone while all the others hold, is enough to refuse the session (D-309): asked
 * alone, with the session's directory already read, and for several sessions together.
 *
 * Some of these states the database refuses to store, by a key, a check or a trigger. The proof names them all the same, so they
 * are made here with those off: a rule that rests on another being kept is not one.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type RawBuilder,
  type Transaction,
} from '@purlay/db';
import { systemClock } from '../../../platform/clock';
import {
  buildCompanyProofBatch,
  capturedCompanySessionProof,
  liveCompanySessionProof,
} from '../../../platform/company-session';
import {
  originOf,
  throughADirectory,
  type DirectoryOrigin,
  type Origin,
} from './company-proof.testing';
import { companyWorkspaceMfaActor, workspaceMfaFixture } from './mfa.testing';

interface Facts {
  readonly workspace: string;
  /** Another workspace, with nothing of these people in it. */
  readonly elsewhere: string;
  /** Signed in by the provider alone: nothing provisions them. */
  readonly manual: Origin;
  /** A session of the same person's own, no company's. */
  readonly independent: string;
  /** Signed in through a directory, which provisions them. */
  readonly directory: DirectoryOrigin;
}

/** What is asked of the proof; the session's own workspace, person and connection where nothing is said. */
interface Asked {
  readonly session?: string;
  readonly workspace?: string;
  readonly person?: string;
  readonly connection?: string;
}

let clone: ClonedDatabase;
let facts: Facts;

/** The checks of the tables the proof reads; their keys stay. */
const withoutChecks = async (): Promise<void> => {
  const { rows } = await sql<{ of: string; name: string }>`
    select conrelid::regclass::text as of, conname as name from pg_constraint
    where contype = 'c' and conrelid::regclass::text in ('workspace_members', 'workspace_identity_domains',
      'workspace_identity_connections', 'workspace_identity_sessions', 'workspace_access_sources', 'workspace_directories',
      'workspace_admission_controls')`.execute(clone.db);
  for (const { of, name } of rows)
    await sql`alter table ${sql.table(of)} drop constraint ${sql.ref(name)}`.execute(clone.db);
};

beforeAll(async () => {
  clone = await cloneIntegrationDatabase();
  await withoutChecks();
  const fixture = await workspaceMfaFixture(clone.db);
  const other = await workspaceMfaFixture(clone.db);
  const dependencies = { ...fixture.dependencies, clock: systemClock };
  const manual = await companyWorkspaceMfaActor(dependencies, fixture.actor);
  const provisioned = await companyWorkspaceMfaActor(dependencies, fixture.member);
  const workspace = fixture.actor.context.workspaceId;
  facts = {
    workspace,
    elsewhere: other.actor.context.workspaceId,
    manual: await originOf(clone.db, manual.actor.sessionId),
    independent: fixture.actor.sessionId,
    directory: await throughADirectory(
      clone.db,
      workspace,
      await originOf(clone.db, provisioned.actor.sessionId),
    ),
  };
}, CLONE_HOOK_MS);

afterAll(async () => {
  await clone.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

/** The proof's answer, asked in each of the ways it is asked. */
const answers = async (
  db: Transaction,
  { session, workspace, person, connection }: Required<Omit<Asked, 'connection'>> & Asked,
): Promise<Record<'alone' | 'captured' | 'together', boolean>> => {
  const live = (): RawBuilder<boolean> =>
    liveCompanySessionProof(session, workspace, person, connection);
  const origin = await db
    .selectFrom('sessions')
    .select('directory_id')
    .where('id', '=', session)
    .executeTakeFirst();
  const { alone, captured } = await db
    .selectNoFrom([
      live().as('alone'),
      capturedCompanySessionProof(session, workspace, person, origin?.directory_id).as('captured'),
    ])
    .executeTakeFirstOrThrow();
  const batch = buildCompanyProofBatch([session], () => [sql<boolean>`(select ${live()})`]);
  const [query] = batch.queries;
  if (query === undefined) throw new Error('the batch asks nothing');
  const { together } = await db
    .with(batch.name, () => batch.source)
    .selectNoFrom(query.as('together'))
    .executeTakeFirstOrThrow();
  // The captured form names no connection: where one is asked for, it has nothing to say.
  return { alone, captured: connection === undefined ? captured : alone, together };
};

const REFUSED = { alone: false, captured: false, together: false };
const STANDS = { alone: true, captured: true, together: true };

/** The answers once `changes` are made, of the session asked about; nothing of it is kept. */
const answeredAfter = async (
  origin: Origin,
  changes: readonly RawBuilder<unknown>[],
  asked: Asked = {},
): Promise<Record<string, boolean>> => {
  let seen: Record<string, boolean> | undefined;
  const undo = new Error('undone');
  await clone.db
    .transaction()
    .execute(async (transaction) => {
      await sql`set local session_replication_role = replica`.execute(transaction);
      for (const change of changes) await change.execute(transaction);
      seen = await answers(transaction, {
        session: origin.session,
        workspace: facts.workspace,
        person: origin.person,
        ...asked,
      });
      throw undo;
    })
    .catch((error: unknown) => {
      if (error !== undo) throw error;
    });
  if (seen === undefined) throw new Error('nothing was asked');
  return seen;
};

type Change = (known: Facts) => readonly RawBuilder<unknown>[];
/** By the fact it breaks. */
type Table = Readonly<Record<string, Change>>;

const ANOTHER = sql`gen_random_uuid()`;

/** What both ways in rest on; broken for the person nothing provisions. */
const OF_EVERY_SESSION: Table = {
  'the connection is of the workspace': ({ manual, elsewhere }) => [
    sql`update workspace_identity_connections set workspace_id = ${elsewhere} where id = ${manual.connection}`,
    sql`update workspace_identity_domains set workspace_id = ${elsewhere} where id = ${manual.domain}`,
  ],

  'the connection is the one signed in through, not another as good': ({ manual }) => [
    sql`insert into workspace_identity_connections select (jsonb_populate_record(twin,
        jsonb_build_object('id', gen_random_uuid(), 'name', 'Twin'))).* from workspace_identity_connections as twin
        where twin.id = ${manual.connection}`,
    sql`update workspace_identity_connections set enabled = false where id = ${manual.connection}`,
  ],

  'the domain is of the workspace': ({ manual, elsewhere }) => [
    sql`update workspace_identity_domains set workspace_id = ${elsewhere} where id = ${manual.domain}`,
  ],

  'the domain is the connection’s, not another of the workspace': ({ manual }) => [
    sql`update workspace_identity_connections set domain_id = ${ANOTHER} where id = ${manual.connection}`,
  ],

  'the binding is of the workspace': ({ manual, elsewhere }) => [
    sql`update workspace_identity_bindings set workspace_id = ${elsewhere} where id = ${manual.binding}`,
  ],

  'the binding is of the connection': ({ manual }) => [
    sql`update workspace_identity_bindings set connection_id = ${ANOTHER} where id = ${manual.binding}`,
  ],

  'the binding is the one signed in with, not one made since': ({ manual }) => [
    sql`update workspace_identity_bindings set id = ${ANOTHER} where id = ${manual.binding}`,
  ],

  'the binding is of the connection’s issuer': ({ manual }) => [
    sql`update workspace_identity_bindings set issuer = 'https://other.example' where id = ${manual.binding}`,
  ],

  'the proof is not revoked': ({ manual }) => [
    sql`update workspace_identity_sessions set revoked_at = now() where session_id = ${manual.session}`,
  ],

  'the proof came as the session did, which has a directory since': ({ manual, directory }) => [
    sql`update sessions set directory_id = ${directory.id} where id = ${manual.session}`,
  ],

  'the connection is on': ({ manual }) => [
    sql`update workspace_identity_connections set enabled = false where id = ${manual.connection}`,
  ],

  'the connection is not deleted': ({ manual }) => [
    sql`update workspace_identity_connections set deleted_at = now() where id = ${manual.connection}`,
  ],

  'the connection signs in as it did then': ({ manual }) => [
    sql`update workspace_identity_connections set (authentication_revision, tested_authentication_revision) =
        (select one, one from gen_random_uuid() as one) where id = ${manual.connection}`,
  ],

  'the connection was tested as it signs in now': ({ manual }) => [
    sql`update workspace_identity_connections set tested_authentication_revision = ${ANOTHER} where id = ${manual.connection}`,
  ],

  'the domain is verified': ({ manual }) => [
    sql`update workspace_identity_domains set verified_at = null where id = ${manual.domain}`,
  ],

  'the domain is not revoked': ({ manual }) => [
    sql`update workspace_identity_domains set revoked_at = now() where id = ${manual.domain}`,
  ],

  'the membership is of the workspace': ({ manual, elsewhere }) => [
    sql`update workspace_members set workspace_id = ${elsewhere} where user_id = ${manual.person}`,
  ],

  'the membership is the person’s': ({ manual }) => [
    sql`delete from workspace_members where user_id = ${manual.person}`,
  ],

  'the membership is a full one': ({ manual }) => [
    sql`update workspace_members set access_kind = 'guest' where user_id = ${manual.person}`,
  ],

  'the account may sign in': ({ manual }) => [
    sql`update users set suspended_at = now() where id = ${manual.person}`,
  ],

  'the workspace is not deleted': ({ workspace }) => [
    sql`update workspaces set deleted_at = now() where id = ${workspace}`,
  ],
};

const control = (
  workspace: string,
  person: string,
  blocked: RawBuilder<unknown> = sql`null`,
): RawBuilder<unknown> => sql`insert into workspace_admission_controls
  (workspace_id, user_id, initialized_at, blocked_at, last_builtin_role, last_access_kind, updated_at)
  values (${workspace}, ${person}, now(), ${blocked}, 'member', 'member', now())`;
const source = (
  workspace: string,
  person: string,
  kind = 'manual',
  state = 'active',
): RawBuilder<unknown> => sql`insert into workspace_access_sources
  (workspace_id, user_id, kind, state, access_kind, admitted_at, created_at, updated_at)
  values (${workspace}, ${person}, ${kind}, ${state}, 'member', now(), now(), now())`;

/** What a person nothing provisions rests on besides, once the workspace keeps who it admits. */
const OF_A_MANUAL_SESSION: Table = {
  'the connection has no directory': ({ manual, directory }) => [
    sql`update workspace_identity_connections set directory_id = ${directory.id}, directory_claim = 'sub'
        where id = ${manual.connection}`,
  ],

  'the proof has no directory': ({ manual, directory }) => [
    sql`update sessions set directory_id = ${directory.id} where id = ${manual.session}`,
    sql`update workspace_identity_sessions set directory_id = ${directory.id} where session_id = ${manual.session}`,
  ],

  'the person is not blocked': ({ workspace, manual }) => [
    control(workspace, manual.person, sql`now()`),
    source(workspace, manual.person),
  ],

  'somebody admitted them': ({ workspace, manual }) => [control(workspace, manual.person)],
  'they were admitted to this workspace': ({ workspace, elsewhere, manual }) => [
    control(workspace, manual.person),
    source(elsewhere, manual.person),
  ],

  'it is they who were admitted': ({ workspace, manual, directory }) => [
    control(workspace, manual.person),
    source(workspace, directory.person),
  ],

  'they were admitted by hand': ({ workspace, manual }) => [
    control(workspace, manual.person),
    source(workspace, manual.person, 'directory'),
  ],

  'the admission is active': ({ workspace, manual }) => [
    control(workspace, manual.person),
    source(workspace, manual.person, 'manual', 'inactive'),
  ],
};

/** What a person a directory provisions rests on besides. */
const OF_A_DIRECTORY_SESSION: Table = {
  'the connection is of the directory': ({ directory }) => [
    sql`update workspace_identity_connections set directory_id = ${ANOTHER} where id = ${directory.connection}`,
  ],

  'the directory is of the workspace': ({ directory, elsewhere }) => [
    sql`update workspace_directories set workspace_id = ${elsewhere} where id = ${directory.id}`,
    sql`update workspace_access_sources set workspace_id = ${elsewhere} where id = ${directory.source}`,
    sql`update workspace_admission_controls set workspace_id = ${elsewhere} where user_id = ${directory.person}`,
    sql`update workspace_directory_identity_links set workspace_id = ${elsewhere} where user_id = ${directory.person}`,
    sql`update workspace_directory_scim_users set provisioning_domain_id = ${elsewhere} where id = ${directory.resource}`,
  ],

  'the directory is the one signed in through': ({ directory }) => {
    const other = crypto.randomUUID();
    return [
      sql`update workspace_directories set id = ${other} where id = ${directory.id}`,
      sql`update workspace_access_sources set directory_id = ${other} where id = ${directory.source}`,
      sql`update workspace_directory_identity_links set directory_id = ${other} where user_id = ${directory.person}`,
      sql`update workspace_directory_scim_users set connection_id = ${other} where id = ${directory.resource}`,
    ];
  },

  'the directory is of the connection': ({ directory }) => [
    sql`update workspace_directories set connection_id = ${ANOTHER} where id = ${directory.id}`,
  ],

  'the directory names people by the connection’s claim': ({ directory }) => [
    sql`update workspace_directories set claim = 'oid' where id = ${directory.id}`,
  ],

  'the directory is authorized as it was then': ({ directory }) => [
    sql`update workspace_directories set authorization_revision = ${ANOTHER} where id = ${directory.id}`,
  ],

  'the directory is on': ({ directory }) => [
    sql`update workspace_directories set enabled = false where id = ${directory.id}`,
  ],

  'the directory is not deleted': ({ directory }) => [
    sql`update workspace_directories set deleted_at = now() where id = ${directory.id}`,
  ],

  'the source is of the workspace': ({ directory, elsewhere }) => [
    sql`update workspace_access_sources set workspace_id = ${elsewhere} where id = ${directory.source}`,
    sql`update workspace_admission_controls set workspace_id = ${elsewhere} where user_id = ${directory.person}`,
  ],

  'the source is of the directory': ({ directory }) => [
    sql`update workspace_access_sources set directory_id = ${ANOTHER} where id = ${directory.source}`,
  ],

  'the source is the one signed in by': ({ directory }) => [
    sql`update workspace_access_sources set id = ${ANOTHER} where id = ${directory.source}`,
  ],

  'the source is of the directory’s record': ({ directory }) => [
    sql`update workspace_access_sources set directory_link_reference = ${ANOTHER} where id = ${directory.source}`,
  ],

  'the source is authorized as it was then': ({ directory }) => [
    sql`update workspace_access_sources set authorization_revision = ${ANOTHER} where id = ${directory.source}`,
  ],

  'the source is a directory’s': ({ directory }) => [
    sql`update workspace_access_sources set kind = 'manual' where id = ${directory.source}`,
  ],

  'the source is active': ({ directory }) => [
    sql`update workspace_access_sources set state = 'inactive' where id = ${directory.source}`,
  ],

  'the source is the person’s': ({ directory, manual }) => [
    sql`update workspace_access_sources set user_id = ${manual.person} where id = ${directory.source}`,
    sql`update workspace_admission_controls set user_id = ${manual.person} where user_id = ${directory.person}`,
  ],

  'the workspace keeps that it admitted them': ({ directory, elsewhere }) => [
    sql`update workspace_admission_controls set workspace_id = ${elsewhere} where user_id = ${directory.person}`,
  ],

  'it is they whom it admitted': ({ directory, manual }) => [
    sql`update workspace_admission_controls set user_id = ${manual.person} where user_id = ${directory.person}`,
  ],

  'the person is not blocked': ({ directory }) => [
    sql`update workspace_admission_controls set blocked_at = now() where user_id = ${directory.person}`,
  ],

  'the directory’s record is the one signed in by': ({ directory }) => [
    sql`update workspace_directory_scim_users set id = ${ANOTHER} where id = ${directory.resource}`,
  ],

  'the directory’s record is of the directory': ({ directory }) => [
    sql`update workspace_directory_scim_users set connection_id = 'other' where id = ${directory.resource}`,
  ],

  'the directory’s record is of the workspace': ({ directory }) => [
    sql`update workspace_directory_scim_users set provisioning_domain_id = 'other' where id = ${directory.resource}`,
  ],

  'the directory’s record is the person’s': ({ directory, manual }) => [
    sql`update workspace_directory_scim_users set user_id = ${manual.person} where id = ${directory.resource}`,
  ],

  'the directory’s record is active': ({ directory }) => [
    sql`update workspace_directory_scim_users set active = false where id = ${directory.resource}`,
  ],

  'the link is of the directory': ({ directory }) => [
    sql`update workspace_directory_identity_links set directory_id = ${ANOTHER} where user_id = ${directory.person}`,
  ],

  'the link is of the workspace': ({ directory, elsewhere }) => [
    sql`update workspace_directory_identity_links set workspace_id = ${elsewhere} where user_id = ${directory.person}`,
  ],

  'the link is the person’s': ({ directory, manual }) => [
    sql`update workspace_directory_identity_links set user_id = ${manual.person} where user_id = ${directory.person}`,
  ],

  'the link names the directory’s record': ({ directory }) => [
    sql`update workspace_directory_identity_links set external_id = 'other' where user_id = ${directory.person}`,
  ],
};

describe('integration: what a company’s proof rests on', () => {
  test('it stands as it was made, by hand and through a directory', async () => {
    expect(await answeredAfter(facts.manual, [])).toEqual(STANDS);
    expect(await answeredAfter(facts.directory, [])).toEqual(STANDS);
  });

  test('it is of one session, workspace, person and connection', async () => {
    const { manual, independent, elsewhere, directory } = facts;
    for (const asked of [
      { session: independent },
      { workspace: elsewhere },
      { person: directory.person },
      { connection: directory.connection },
    ])
      expect({ asked, ...(await answeredAfter(manual, [], asked)) }).toEqual({ asked, ...REFUSED });
    expect(await answeredAfter(manual, [], { connection: manual.connection })).toEqual(STANDS);
  });

  test('it is of its own workspace, for somebody who is as good a member of the other', async () => {
    const { manual, elsewhere } = facts;
    const memberOfBoth = sql`insert into workspace_members (workspace_id, user_id, role)
      values (${elsewhere}, ${manual.person}, 'member')`;
    expect(await answeredAfter(manual, [memberOfBoth])).toEqual(STANDS);
    expect(await answeredAfter(manual, [memberOfBoth], { workspace: elsewhere })).toEqual(REFUSED);
  });

  test('what a workspace keeps of an admission is that person’s, in that workspace', async () => {
    const { manual, workspace, elsewhere, directory } = facts;
    for (const changes of [
      [control(workspace, manual.person), source(workspace, manual.person)],
      [control(elsewhere, manual.person, sql`now()`)],
      [
        sql`update workspace_admission_controls set blocked_at = now() where user_id = ${directory.person}`,
      ],
    ])
      expect(await answeredAfter(manual, changes)).toEqual(STANDS);
  });

  test.each(Object.entries({ ...OF_EVERY_SESSION, ...OF_A_MANUAL_SESSION }))(
    'by hand, refused unless %s',
    async (_fact, change) => {
      expect(await answeredAfter(facts.manual, change(facts))).toEqual(REFUSED);
    },
  );

  test.each(Object.entries(OF_A_DIRECTORY_SESSION))(
    'through a directory, refused unless %s',
    async (_fact, change) => {
      expect(await answeredAfter(facts.directory, change(facts))).toEqual(REFUSED);
    },
  );
});
