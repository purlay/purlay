/** Which milestones a release has finished with. `release-milestone.ts` asks GitHub and closes them. */

export interface OpenMilestone {
  readonly number: number;
  readonly title: string;
  readonly openIssues: number;
}

export interface Finished {
  readonly close: readonly OpenMilestone[];
  /** Their version is out while work planned for it is still open: somebody has to move it. */
  readonly unfinished: readonly OpenMilestone[];
}

/**
 * Every open milestone named as a release that is out, not only the last one's: a milestone whose last
 * issue is moved a week after the release is closed by the next look, with nobody to remember it.
 */
export const finishedBy = (
  released: readonly string[],
  milestones: readonly OpenMilestone[],
): Finished => {
  const out = milestones.filter(({ title }) => released.includes(title));
  return {
    close: out.filter(({ openIssues }) => openIssues === 0),
    unfinished: out.filter(({ openIssues }) => openIssues > 0),
  };
};
