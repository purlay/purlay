/**
 * A GitHub issue begun from a thread and not made (D-246 §2, D-520): its words, and the request as it was sent, kept until
 * the person cancels it or the issue is there. A request's id is of one exact body: sent again as it was it is the same request,
 * whatever the thread says since; other words, or a refusal for good, end it. The tick that lets a private channel's words out is never
 * kept: that it had been set is, so that it is asked for again.
 */
import { useState } from 'react';
import {
  GITHUB_ISSUE_BODY_MAX,
  GITHUB_ISSUE_TITLE_MAX,
  type CreateGitHubIssueRequest,
  type GitHubIssueOutcome,
  type GitHubRepository,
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

interface Words {
  readonly title: string;
  readonly body: string;
}

/** A request GitHub may have taken: the server knows its id by these exact words, and asks for no other under it. */
interface Asked {
  readonly request: CreateGitHubIssueRequest;
  /** The repository's name, for one that is not offered any more. */
  readonly repository: string;
  /** What GitHub's last answer left open: nothing is changed until it is known. */
  readonly waiting: 'pending' | 'unknown' | null;
}

interface NewIssue {
  readonly repositoryId: number | null;
  /** What the person wrote, or was sent; `null` is what the thread says today. */
  readonly words: Words | null;
  /** Whether the words were allowed out of a private channel: said when it comes back, never allowed for them. */
  readonly copyChosen: boolean;
  readonly asked: Asked | null;
}

/** An issue begun and not made, by the thread's first message. */
const NEW_ISSUE = begunDraft<NewIssue>({
  keeps: ['repositoryId', 'words', 'copyChosen', 'asked'],
  choices: ['repositoryId', 'copyChosen'],
});
const EMPTY: NewIssue = { repositoryId: null, words: null, copyChosen: false, asked: null };

const waitsOn = ({ status }: GitHubIssueOutcome): Asked['waiting'] =>
  status === 'pending' || status === 'unknown' ? status : null;

const sameWords = (one: CreateGitHubIssueRequest, other: CreateGitHubIssueRequest): boolean =>
  one.repositoryId === other.repositoryId &&
  one.title === other.title &&
  one.body === other.body &&
  one.copyPrivateText === other.copyPrivateText;

export interface NewIssueState {
  readonly begun: Pick<BegunDraft<NewIssue>, 'back' | 'done'>;
  readonly words: Words;
  /** The repository it goes to, or `null` where the one chosen is not offered any more and another is to be chosen. */
  readonly repository: Pick<GitHubRepository, 'id' | 'fullName'> | null;
  /** Whether a private channel's words may go: ticked in this opening, or as the request that waits for its answer was made. */
  readonly copy: boolean;
  /** What had been chosen and is to be chosen again. */
  readonly again: readonly ('repository' | 'copy')[];
  /** Whether there is all that a request needs. */
  readonly ready: boolean;
  /** Exactly what a press sends: what is waiting for its answer as it was, and the same words under the id they had. */
  readonly request: CreateGitHubIssueRequest;
  readonly result: IssueResult;
  readonly setResult: (result: IssueResult) => void;
  readonly waiting: boolean;
  readonly write: (patch: Partial<Words>) => void;
  readonly chooseRepository: (repositoryId: number) => void;
  readonly allowCopy: (copy: boolean) => void;
  readonly clear: () => void;
  /** `request` is asked for: `answered` with what GitHub said, or `refused` for good by this server. */
  readonly press: () => {
    readonly answered: (outcome: GitHubIssueOutcome) => void;
    readonly refused: () => void;
  };
}

/** Where a request that waits goes, or the one chosen while it is offered; the first until one is chosen. */
const repositoryOf = (
  waits: Asked | null,
  chosen: number | null,
  choices: readonly GitHubRepository[],
): NewIssueState['repository'] => {
  if (waits !== null) return { id: waits.request.repositoryId, fullName: waits.repository };
  const wanted = chosen === null ? choices[0] : choices.find((choice) => choice.id === chosen);
  return wanted ?? null;
};

export const useNewIssue = (
  root: Message,
  {
    here,
    channelIsPublic,
    choices,
  }: {
    /** The thread's own address, which the issue leads back to. */
    readonly here: string;
    readonly channelIsPublic: boolean;
    readonly choices: readonly GitHubRepository[];
  },
): NewIssueState => {
  const { t } = useI18n();
  // What the thread said as the dialog opened: a reply while it is open changes no word under the person's hands.
  const [fromThread] = useState<Words>(() => ({
    title: titleOf(root.content),
    body: draftOf(root, `${window.location.origin}${here}`, t),
  }));
  const begun = useBegunDraft(NEW_ISSUE, {
    userId: useSession().user.id,
    about: root.id,
    empty: EMPTY,
  });
  const { asked, copyChosen, repositoryId } = begun.draft;
  const words = begun.draft.words ?? fromThread;
  const [freeId, setFreeId] = useState(() => crypto.randomUUID());
  const [ticked, setTicked] = useState(false);
  const [result, setResult] = useState<IssueResult>(() =>
    asked === null || asked.waiting === null
      ? { kind: 'none' }
      : { kind: 'outcome', outcome: { status: asked.waiting } },
  );

  const waits = asked !== null && asked.waiting !== null ? asked : null;
  const repository = repositoryOf(waits, repositoryId, choices);
  const written: CreateGitHubIssueRequest = {
    clientRequestId: freeId,
    repositoryId: repository?.id ?? 0,
    title: words.title.trim(),
    body: words.body,
    copyPrivateText: !channelIsPublic && ticked,
  };
  const request =
    asked !== null && (waits !== null || sameWords(asked.request, written))
      ? asked.request
      : written;
  const change = (patch: Partial<NewIssue>): void => {
    begun.change(patch);
    setResult({ kind: 'none' });
  };

  return {
    begun,
    words,
    repository,
    copy: waits === null ? ticked : waits.request.copyPrivateText,
    again: [
      ...(repository === null ? ['repository' as const] : []),
      ...(!channelIsPublic && copyChosen && !ticked ? ['copy' as const] : []),
    ],
    ready:
      waits !== null ||
      (repository !== null && request.title !== '' && (channelIsPublic || ticked)),
    request,
    result,
    setResult,
    waiting: waits !== null,
    write: (patch): void => {
      const next = { ...words, ...patch };
      const isTheThreads = next.title === fromThread.title && next.body === fromThread.body;
      change({ words: isTheThreads && asked === null ? null : next });
    },
    chooseRepository: (id): void => {
      change({ repositoryId: id });
    },
    allowCopy: (copy): void => {
      setTicked(copy);
      change({ copyChosen: copy });
    },
    clear: (): void => {
      begun.clear();
      // One that is not offered any more would hold Create back with nothing left to clear.
      if (repository === null) begun.change({ repositoryId: null });
      setResult({ kind: 'none' });
    },
    press: (): ReturnType<NewIssueState['press']> => {
      const now: Asked = {
        request,
        repository: repository?.fullName ?? '',
        waiting: waits?.waiting ?? null,
      };
      begun.change({ words, repositoryId: request.repositoryId, asked: now });
      if (request === written) setFreeId(crypto.randomUUID());
      const making = begun.press();
      return {
        answered: (outcome): void => {
          const waiting = waitsOn(outcome);
          if (outcome.status === 'created') making.made();
          else begun.change({ asked: waiting === null ? null : { ...now, waiting } });
          setResult({ kind: 'outcome', outcome });
        },
        refused: (): void => {
          begun.change({ asked: null });
        },
      };
    },
  };
};
