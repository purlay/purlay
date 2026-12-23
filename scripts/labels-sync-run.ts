/** How the labels on GitHub become those of `issue-labels.ts` (D-474), over ports. `labels-sync.ts` wires the real ones. */
import type { Repair } from './repairs';

interface LabelPorts {
  /** Whether any issue or pull request, open or closed, carries it. */
  readonly isUsed: (label: string) => boolean;
  readonly create: (label: string) => void;
  readonly remove: (label: string) => void;
}

/** GitHub takes `API` and `api` for one label. */
const holds = (labels: readonly string[], label: string): boolean =>
  labels.some((other) => other.toLowerCase() === label.toLowerCase());

/** A label that is used is never deleted, for that takes it off every issue and cannot be undone: it is `inUse`. */
export const labelRepairs = (
  existing: readonly string[],
  wanted: readonly string[],
  ports: LabelPorts,
): { readonly repairs: readonly Repair[]; readonly inUse: readonly string[] } => {
  if (existing.length === 0) throw new Error('no label could be read: nothing is changed');
  const others = existing
    .filter((label) => !holds(wanted, label))
    .map((label) => ({ label, used: ports.isUsed(label) }));
  return {
    repairs: [
      ...wanted
        .filter((label) => !holds(existing, label))
        .map((label) => ({
          what: `label \`${label}\` is made`,
          run: (): void => {
            ports.create(label);
          },
        })),
      ...others
        .filter(({ used }) => !used)
        .map(({ label }) => ({
          what: `label \`${label}\` is deleted: no issue and no pull request carries it`,
          run: (): void => {
            ports.remove(label);
          },
        })),
    ],
    inUse: others.filter(({ used }) => used).map(({ label }) => label),
  };
};
