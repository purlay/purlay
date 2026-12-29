/**
 * What a project's screen draws from: the project and its snapshot, as the server answers them or as the items in no project are
 * drawn as one.
 */
import { useMemo } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import type {
  LinkedItem,
  ProjectDetail,
  ProjectField,
  ProjectLabel,
  ProjectSnapshot,
  SnapshotItem,
  WorkItemLink,
} from '@purlay/types';
import { failureInPlace } from '../../data/held-read';
import { useI18n } from '../../i18n/i18n-provider';
import { NO_LINKED, NO_LINKS } from './blocking';
import { noProjectDetail, useNoProjectSnapshot } from './no-project';
import { useProjectSnapshot } from './project-store';
import { useProject } from './project-work';

interface ProjectRead extends Pick<
  UseQueryResult<ProjectDetail>,
  'data' | 'error' | 'isError' | 'errorUpdatedAt'
> {
  readonly refetch: () => Promise<unknown>;
}

/**
 * The two reads, for the component that makes them alone: a query tells its reader of the fields it reads, and a result handed on
 * as a prop has all of them read by React's development build, so the screen would be drawn again when the read grows stale.
 * What the screen's parts are given is `ProjectHeld` and `FailedRead`.
 */
export interface ProjectSource {
  readonly project: ProjectRead;
  readonly snapshot: UseQueryResult<ProjectSnapshot>;
}

/** A project of the server's, and its snapshot. */
export const useServerProject = (projectId: string): ProjectSource => ({
  project: useProject(projectId),
  snapshot: useProjectSnapshot(projectId),
});

/** The items in no project, and the project they are drawn as. */
export const useNoProject = (): ProjectSource => {
  const { t } = useI18n();
  const snapshot = useNoProjectSnapshot();
  const items = snapshot.data?.items;
  const data = useMemo(() => noProjectDetail(t, items), [t, items]);
  const project = useMemo(
    (): ProjectRead => ({
      data,
      error: null,
      isError: false,
      errorUpdatedAt: 0,
      refetch: snapshot.refetch,
    }),
    [data, snapshot.refetch],
  );
  return { project, snapshot };
};

/** A read that failed: why, and what asks for the project and its items again. */
export interface FailedRead {
  readonly failure: unknown;
  readonly retry: () => void;
}

/** The failed read of the project, or of its items (`of`); none where it did not fail, or what is held stays (D-515). */
export const failedRead = (source: ProjectSource, of: keyof ProjectSource): FailedRead | null =>
  failureInPlace(source[of])
    ? {
        failure: source[of].error,
        retry: (): void => {
          void source.project.refetch();
          void source.snapshot.refetch();
        },
      }
    : null;

export const NO_ITEMS: readonly SnapshotItem[] = [];
const NO_LABELS: readonly ProjectLabel[] = [];
const NO_FIELDS: readonly ProjectField[] = [];

/**
 * What has been read of a project so far. Each part is the same object while its answer is, so what is memoised over one of them
 * is worked out again only when that one changes; read each, not the whole, which is made at every drawing.
 */
export interface ProjectHeld {
  /** None until it is read. */
  readonly project: ProjectDetail | undefined;
  /** None until the snapshot is read. */
  readonly items: readonly SnapshotItem[] | undefined;
  /** The project's labels (D-439). */
  readonly labels: readonly ProjectLabel[];
  /** The project's own fields (D-457); no project has none. */
  readonly fields: readonly ProjectField[];
  readonly links: readonly WorkItemLink[];
  readonly linkedItems: readonly LinkedItem[];
}

export const heldOf = ({ project, snapshot }: ProjectSource, noProject: boolean): ProjectHeld => ({
  project: project.data,
  items: snapshot.data?.items,
  labels: snapshot.data?.labels ?? NO_LABELS,
  fields: noProject ? NO_FIELDS : (snapshot.data?.fields ?? NO_FIELDS),
  links: snapshot.data?.links ?? NO_LINKS,
  linkedItems: snapshot.data?.linkedItems ?? NO_LINKED,
});
