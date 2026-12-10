/**
 * The workspace-wide find in the palette (D-285, `MODULES.md` §10 step 14m): once three characters are typed, the words are
 * asked of every source of every module the server runs, and each source that found something is a section of its own, never
 * one ranked list. A source that is not run here (`off`) is simply not drawn; one that has more than it shows says "10+".
 * Asked a moment after the typing stops, so a word typed letter by letter is one request and not one per letter.
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SEARCH_QUERY_MAX, SEARCH_QUERY_MIN, type FindGroup, type FindHit } from '@purlay/types';
import type { GlyphName } from '../../components/icon';
import { useApi } from '../../data/api-provider';
import { keys } from '../../data/keys';
import type { Translate } from '../../i18n/types';
import { itemHref, projectHref } from '../../router/project-addresses';
import { messageHref } from '../../router/routes';
import { useWorkspace } from '../shell/workspace';
import { matchText } from './match';
import type { PaletteItem } from './rank';

/** How long the typing rests before the words are asked. */
const FIND_DELAY_MS = 200;

export interface Found {
  /** The sections, in the order the server answered them; empty while nothing is asked or nothing found. */
  readonly groups: readonly FindGroup[];
  /** Why the find failed, for the palette's error line; null while it has not. */
  readonly failure: unknown;
  /** A source that could have answered was slow or failed: what is shown is what finished in time. */
  readonly partial: boolean;
  /** The words are longer than the find takes: nothing is asked, and the palette says so instead of a refusal. */
  readonly tooLong: boolean;
}

/** What the palette's find answered for the words typed, once they have rested. */
export const useFind = (query: string): Found => {
  const api = useApi();
  const { workspace } = useWorkspace();
  const words = query.trim();
  const [asked, setAsked] = useState(words);
  useEffect(() => {
    const timer = setTimeout((): void => {
      setAsked(words);
    }, FIND_DELAY_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [words]);
  // Below the minimum the server would refuse: nothing is asked, and nothing is said. Past the maximum it would refuse too:
  // nothing is asked, and the limit is said.
  const length = Array.from(asked).length;
  const tooLong = length > SEARCH_QUERY_MAX;
  const enough = length >= SEARCH_QUERY_MIN && !tooLong;
  const find = useQuery({
    queryKey: keys.find(workspace.id, asked),
    queryFn: ({ signal }) => api.find(workspace.id, asked, signal),
    enabled: enough,
    retry: false,
  });
  // What was found for other words is not shown under these.
  if (!enough || asked !== words) {
    return { groups: [], failure: null, partial: false, tooLong: tooLong && asked === words };
  }
  return {
    groups: find.data?.groups.filter((group) => group.hits.length > 0) ?? [],
    failure: find.isError ? find.error : null,
    partial: find.data?.partial ?? false,
    tooLong: false,
  };
};

const SECTION_LABEL: Readonly<
  Record<string, 'projects.title' | 'palette.group.items' | 'palette.group.messages'>
> = {
  projects: 'projects.title',
  work_items: 'palette.group.items',
  messages: 'palette.group.messages',
};

/**
 * The sections in the client's order, messages first: the server answers in its modules' start order, which puts an optional
 * partner first (chat lists projects, D-388), and that order is not the screen's. A source not named here follows, as sent.
 */
const SECTION_ORDER: readonly string[] = ['messages', 'projects', 'work_items'];

const sectionRank = (source: string): number => {
  const at = SECTION_ORDER.indexOf(source);
  return at === -1 ? SECTION_ORDER.length : at;
};

/** A hit's quiet second line: what holds it, so a stage is never read as a project, then the words around the match. */
const hintOf = (hit: FindHit, t: Translate): string | undefined => {
  const parts = [
    ...(hit.within === undefined ? [] : [t('palette.found.within', { name: hit.within })]),
    ...(hit.excerpt === null ? [] : [hit.excerpt]),
  ];
  return parts.length === 0 ? undefined : parts.join(' · ');
};

const glyphOf = (target: FindHit['target']): GlyphName => {
  switch (target.type) {
    case 'message':
      return 'channel';
    case 'work_item':
      return 'item-item';
    case 'project':
      return 'table';
  }
};

/**
 * Where a hit leads. A message opens in its channel, as chat opens one. An item opens above the list of the items with no
 * project, asked for by its id wherever it stands; a project opens first on the Overview. Neither has a screen of its own yet.
 */
const runOf = (
  slug: string,
  navigate: (to: string) => void,
  target: FindHit['target'],
): PaletteItem['run'] => {
  switch (target.type) {
    case 'message':
      return () => {
        navigate(messageHref(slug, target.channelId, target.messageId));
      };
    case 'project':
      return () => {
        navigate(projectHref(slug, target.projectId));
      };
    case 'work_item':
      return () => {
        navigate(itemHref(slug, target.itemId));
      };
  }
};

/**
 * A section's hits, the best match of the words first: a title that starts with them, then one with a word that does, then
 * one that holds them, then one found by its body alone; the source's own order (newest first) among equals. So the project
 * named what was typed is the row Enter opens, not a newer one that only mentions it.
 */
const bestFirst = (hits: readonly FindHit[], words: string): FindHit[] => {
  const score = (hit: FindHit): number => matchText(words, hit.title)?.score ?? -1;
  return hits
    .map((hit, at) => ({ hit, at, score: score(hit) }))
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .map(({ hit }) => hit);
};

/** The find's sections as palette rows, each under its source's heading, with "10+" where the source had more. */
export const foundItems = (
  groups: readonly FindGroup[],
  context: {
    readonly t: Translate;
    readonly slug: string;
    readonly navigate: (to: string) => void;
    /** The words the find was asked: each section's best match of them is its first row. */
    readonly words: string;
  },
): PaletteItem[] =>
  [...groups]
    .sort((a, b) => sectionRank(a.source) - sectionRank(b.source))
    .flatMap((group) => {
      const named = SECTION_LABEL[group.source];
      const heading = named === undefined ? group.source : context.t(named);
      const label = group.more
        ? `${heading} · ${context.t('palette.more', { count: group.hits.length })}`
        : heading;
      return bestFirst(group.hits, context.words).map((hit): PaletteItem => {
        const hint = hintOf(hit, context.t);
        return {
          id: `find:${group.source}:${hit.id}`,
          group: 'found',
          section: { id: group.source, label },
          label: hit.title,
          ...(hint === undefined ? {} : { hint }),
          glyph: glyphOf(hit.target),
          recency: hit.at,
          run: runOf(context.slug, context.navigate, hit.target),
        };
      });
    });
