/**
 * The ports a module is handed (`MODULES.md` §4, D-283 §3): those of the capabilities its manifest `uses`, as they stand for one
 * workspace. A port of a provider that is not run, that the administrator stopped (D-296) or that the workspace is not granted
 * (D-289) is `undefined`, so the type makes the caller say what that means, and the question is asked again for each workspace.
 * The composition makes one view for each module (`Composition.portsFor`) and hands it to the module's routes, workers and fact
 * consumers, each bound to the database of its own request or iteration.
 */
import type { Executor } from '@purlay/db';
import type { MessageIdeas } from './message-ideas';
import {
  UNAVAILABLE_REF,
  type ModuleRef,
  type RecordResolver,
  type ResolvedRef,
  type WorkspaceScope,
} from './record-ref';

/**
 * The capabilities a module may provide and the type of the port behind each. A record resolver is `<module id>.records` for any
 * module, so a new module that can be linked to adds nothing here; a new kind of port is a member, which a reviewer reads.
 * `<module id>.ideas` is the door that keeps the idea a chat message becomes (D-460; projects provides `projects.ideas`), named
 * as a record resolver is, so the core names no module.
 */
export type CapabilityPorts = Readonly<Record<`${string}.records`, RecordResolver>> &
  Readonly<Record<`${string}.ideas`, MessageIdeas>>;

export interface ModulePorts {
  /** The ports of the capabilities the module `uses` whose provider this workspace may use now; the others are absent. */
  readonly of: (scope: WorkspaceScope) => Readonly<Partial<CapabilityPorts>>;
  /**
   * Whether another module's record can be shown in the workspace, and under which label. It never throws for a provider that is
   * absent, stopped or not granted, for a capability the module does not `use`, or for a record that is not there: all are
   * `unavailable`. A failure of the database is not one of those and is thrown.
   */
  readonly resolveRef: (ref: ModuleRef, scope: WorkspaceScope) => Promise<ResolvedRef>;
  /**
   * `resolveRef` for several records: the answers in the order of `refs`, with one statement-bounded question to the provider for
   * each kind of record named (never one for each record), so a body with many references costs what a body with one does.
   */
  readonly resolveRefs: (
    refs: readonly ModuleRef[],
    scope: WorkspaceScope,
  ) => Promise<readonly ResolvedRef[]>;
  /**
   * The same view asking through `database`: a question asked inside a transaction is asked on that transaction's connection,
   * never on a second one while the first is held (D-391). The pool's share is the transaction's.
   */
  readonly on: (database: Executor) => ModulePorts;
}

/** The module's side of the question: what it `uses`, who provides each, and the implementations that run now. */
export interface PortSources {
  readonly uses: readonly string[];
  readonly providerOf: (capability: string) => string | undefined;
  readonly running: () => Readonly<Record<string, object>>;
}

/** Makes a module's view bound to a database; the composition gives one to whoever starts work for a module. */
export type PortsFor = (module: string, database: Executor) => ModulePorts;

/** The ports of a module that uses none: the view of a test of one module's pieces. */
export const noPorts: ModulePorts = {
  of: () => ({}),
  resolveRef: () => Promise.resolve(UNAVAILABLE_REF),
  resolveRefs: (refs) => Promise.resolve(refs.map(() => UNAVAILABLE_REF)),
  on: () => noPorts,
};

const isRecordResolver = (port: object): port is RecordResolver =>
  'resolveMany' in port && typeof port.resolveMany === 'function';

export const modulePorts = (sources: PortSources, database: Executor): ModulePorts => {
  const reachable = (scope: WorkspaceScope): Record<string, object> => {
    const running = sources.running();
    const reached: Record<string, object> = {};
    for (const capability of sources.uses) {
      const provider = sources.providerOf(capability);
      const port = running[capability];
      if (provider === undefined || port === undefined) continue;
      if (scope.modules !== null && !scope.modules.has(provider)) continue;
      reached[capability] = port;
    }
    return reached;
  };
  const resolveRefs = async (
    refs: readonly ModuleRef[],
    scope: WorkspaceScope,
  ): Promise<readonly ResolvedRef[]> => {
    const reached = reachable(scope);
    // One question to a provider for each kind of record the refs name, whatever their number.
    const kinds = new Map<string, { port: RecordResolver; type: string; ids: Set<string> }>();
    for (const { module, type, id } of refs) {
      const port = reached[`${module}.records`];
      if (port === undefined || !isRecordResolver(port)) continue;
      const kind = kinds.get(`${module}\u0000${type}`) ?? { port, type, ids: new Set<string>() };
      kind.ids.add(id);
      kinds.set(`${module}\u0000${type}`, kind);
    }
    const labels = new Map<string, ReadonlyMap<string, { readonly label: string }>>();
    for (const [key, { port, type, ids }] of kinds)
      labels.set(key, await port.resolveMany({ database, scope, type, ids: [...ids] }));
    return refs.map((ref) => {
      const found = labels.get(`${ref.module}\u0000${ref.type}`)?.get(ref.id);
      return found === undefined
        ? UNAVAILABLE_REF
        : { status: 'available', ref, label: found.label };
    });
  };
  return {
    // The map above holds only keys of `uses`, each the port its provider supplied under that capability.
    of: (scope) => reachable(scope) as Partial<CapabilityPorts>,
    resolveRef: async (ref, scope) => (await resolveRefs([ref], scope))[0] ?? UNAVAILABLE_REF,
    resolveRefs,
    on: (other) => modulePorts(sources, other),
  };
};
