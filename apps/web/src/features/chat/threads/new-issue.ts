/**
 * A GitHub issue begun from a thread and not made (D-246 §2, D-520): its words, the id it is asked for under and what GitHub
 * left open, kept until the person cancels it or the issue is there. The tick that lets a private channel's words out is never
 * kept: that it had been set is, so that it is asked for again.
 */
import { useState } from 'react';
import {
  GITHUB_ISSUE_BODY_MAX,
  GITHUB_ISSUE_TITLE_MAX,
  type GitHubIssueOutcome,
  type Message,
} from '@purlay/types';
import { begunDraft, useBegunDraft, type BegunDraft } from '../../../data/use-begun-draft';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';

/** The first line of the question, cut to what a title may be. */
const titleOf = (content: string): string =>
  (content.split('\n')[0] ?? '')
    .replace(/^[#>\s*_-]+/, '')
    .trim()
    .slice(0, GITHUB_ISSUE_TITLE_MAX);

/** What the issue starts as, in the person's own language: the question, its answer and decision, and the way back. */
const draftOf = (root: Message, address: string, t: ReturnType<typeof useI18n>['t']): string => {
  const knowledge = root.thread?.knowledge;
  const parts = [root.content];
  if (knowledge?.acceptedAnswer != null) {
    parts.push(`**${t('githubIssue.draft.answer')}**\n${knowledge.acceptedAnswer.content}`);
  }
  if (knowledge !== undefined && knowledge.decisionNote !== '') {
    parts.push(`**${t('githubIssue.draft.decision')}**\n${knowledge.decisionNote}`);
  }
  parts.push(`[${t('githubIssue.draft.source')}](${address})`);
  return parts.join('\n\n').slice(0, GITHUB_ISSUE_BODY_MAX);
};

/** What came of the last press, as the dialog says it. */
type IssueResult =
  | { readonly kind: 'none' }
  | { readonly kind: 'outcome'; readonly outcome: GitHubIssueOutcome }
  | { readonly kind: 'failed'; readonly words: string };

interface NewIssue {
  readonly repositoryId: number | null;
  readonly title: string;
  readonly body: string;
  /** Whether the words were allowed out of a private channel: said when it comes back, never allowed for them. */
  readonly copyChosen: boolean;
  /** What it was last asked for under; null before it was. */
  readonly requestId: string | null;
  /** What GitHub's last answer left open: nothing is changed until it is known. */
  readonly waiting: 'pending' | 'unknown' | null;
}

/** An issue begun and not made, by the thread's first message. */
const NEW_ISSUE = begunDraft<NewIssue>({
  keeps: ['repositoryId', 'title', 'body', 'copyChosen', 'requestId', 'waiting'],
  choices: ['repositoryId', 'copyChosen'],
});

const waitsOn = ({ status }: GitHubIssueOutcome): NewIssue['waiting'] =>
  status === 'pending' || status === 'unknown' ? status : null;

interface NewIssueState {
  readonly begun: BegunDraft<NewIssue>;
  readonly requestId: string;
  /** Whether a private channel's words may go: ticked in this opening, or as the request that waits for its answer was made. */
  readonly copy: boolean;
  readonly result: IssueResult;
  readonly setResult: (result: IssueResult) => void;
  readonly waiting: boolean;
  readonly edited: (patch: Partial<NewIssue>) => void;
  /** It is asked for: `answered` with what GitHub said. */
  readonly press: () => { readonly answered: (outcome: GitHubIssueOutcome) => void };
}

/** `here` is the thread's own address, which the issue leads back to. */
export const useNewIssue = (root: Message, here: string): NewIssueState => {
  const { t } = useI18n();
  // What the thread said as the dialog opened: a reply while it is open changes no word under the person's hands.
  const [empty] = useState<NewIssue>(() => ({
    repositoryId: null,
    title: titleOf(root.content),
    body: draftOf(root, `${window.location.origin}${here}`, t),
    copyChosen: false,
    requestId: null,
    waiting: null,
  }));
  const begun = useBegunDraft(NEW_ISSUE, {
    userId: useSession().user.id,
    about: root.id,
    empty,
  });
  const requestId = begun.draft.requestId ?? begun.id;
  const [copy, setCopy] = useState(false);
  const [result, setResult] = useState<IssueResult>(() =>
    begun.draft.waiting === null
      ? { kind: 'none' }
      : { kind: 'outcome', outcome: { status: begun.draft.waiting } },
  );

  const waiting = result.kind === 'outcome' && waitsOn(result.outcome) !== null;
  const edited = (patch: Partial<NewIssue>): void => {
    if (patch.copyChosen !== undefined) setCopy(patch.copyChosen);
    begun.change({
      ...patch,
      ...(result.kind === 'outcome' ? { requestId: crypto.randomUUID() } : {}),
    });
    if (result.kind === 'outcome' || result.kind === 'failed') setResult({ kind: 'none' });
  };

  return {
    begun,
    requestId,
    // Asked for already, and not answered: it is the same request, with what was allowed as it was made.
    copy: copy || (waiting && begun.draft.copyChosen),
    result,
    setResult,
    waiting,
    edited,
    press: (): ReturnType<NewIssueState['press']> => {
      begun.change({ requestId });
      const making = begun.press();
      return {
        answered: (outcome): void => {
          if (outcome.status === 'created') making.made();
          else begun.change({ waiting: waitsOn(outcome) });
          setResult({ kind: 'outcome', outcome });
        },
      };
    },
  };
};
