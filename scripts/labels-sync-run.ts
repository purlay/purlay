/** How the labels on GitHub become those of `issue-labels.ts` (D-474), over ports. `labels-sync.ts` wires the real ones. */
import type { Repair } from './repairs';

export interface Label {
  readonly name: string;
  /** How many issues and pull requests carry it, open and closed; null when GitHub did not say. */
  readonly uses: number | null;
}

interface LabelPorts {
  /** Counted again right before the label is deleted. */
  readonly usesOf: (label: string) => number | null;
  readonly create: (label: string) => void;
  readonly remove: (label: string) => void;
}

/** GitHub takes `API` and `api` for one label. */
const holds = (labels: readonly string[], label: string): boolean =>
  labels.some((other) => other.toLowerCase() === label.toLowerCase());

/** Why a label outside the set stays; undefined when it is certain that nothing carries it. */
const whyItStays = ({ name, uses }: Label): string | undefined => {
  if (uses === null) return 'how many carry it is not known';
  if (uses > 0) return `${String(uses)} issues and pull requests carry it`;
  // GitHub's list and its search read a comma as "and": such a label is easily taken for one nobody uses.
  if (name.includes(',')) return 'its name holds a comma, so a person has to look';
  return undefined;
};

/** Deleting a label takes it off every issue and cannot be undone, so one that may be used `stays` and is named. */
export const labelRepairs = (
  existing: readonly Label[],
  wanted: readonly string[],
  ports: LabelPorts,
): { readonly repairs: readonly Repair[]; readonly stays: readonly string[] } => {
  if (existing.length === 0) throw new Error('no label could be read: nothing is changed');
  const names = existing.map(({ name }) => name);
  const others = existing
    .filter(({ name }) => !holds(wanted, name))
    .map((label) => ({ name: label.name, why: whyItStays(label) }));
  return {
    repairs: [
      ...wanted
        .filter((label) => !holds(names, label))
        .map((label) => ({
          what: `label \`${label}\` is made`,
          run: (): boolean => {
            ports.create(label);
            return true;
          },
        })),
      ...others
        .filter(({ why }) => why === undefined)
        .map(({ name }) => ({
          what: `label \`${name}\` is deleted: no issue and no pull request carries it`,
          run: (): boolean => {
            if (ports.usesOf(name) !== 0) return false;
            ports.remove(name);
            return true;
          },
        })),
    ],
    stays: others.flatMap(({ name, why }) =>
      why === undefined
        ? []
        : [`label \`${name}\` is not in scripts/issue-labels.ts and stays: ${why}`],
    ),
  };
};
