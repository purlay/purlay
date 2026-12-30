/**
 * The keyboard shortcuts, as a reference a person can open from the keyboard
 * (`Cmd/Ctrl+/`, `UX.md` §7).
 *
 * **Only shortcuts that exist are listed.** A reference that promises `E` for edit when
 * editing is not built (O-1) is worse than none: it teaches a person to press a key
 * that does nothing. Each row is a sentence and one or more key sequences (`↑` *or*
 * `↓`), the modifiers spelled for the platform in front of them. With single keys turned off
 * (D-453) a letter or a digit is not a shortcut, so it is not listed either; the switch for them
 * is at the top of the dialog.
 */
import { Fragment } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import type { ModuleShortcut } from '../../modules/manifest';
import { MODULES, running } from '../../modules/registry';
import { moduleOf, type Match } from '../../router/routes';
import { cn } from '../../ui/cn';
import { Dialog } from '../../ui/dialog';
import { Kbd } from '../../ui/kbd';
import { keysInWords } from '../../ui/keys';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { keyLabels, type KeyLabels } from './platform';
import { isSingleKeySequence } from './single-keys';
import { useSingleKeys } from './single-keys-context';
import { SingleKeysSwitch } from './single-keys-switch';

export interface ShortcutsDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Whether to print ⌘ ⇧ ⌥ rather than Ctrl, Shift, Alt. */
  readonly mac: boolean;
  /** The modules the server runs (D-250): the keys of one that is not run are not listed. */
  readonly modules: readonly string[];
  /** The route of the screen it is opened over: that place's keys are listed first (`groupsFor`). */
  readonly here?: Match['name'];
}

interface Row {
  readonly label: PlainKey;
  /** Where the keys do this, under the label, where the same keys do something else elsewhere. */
  readonly scope?: PlainKey;
  /** The route whose own keys these are: opened there, the row comes first in its group. */
  readonly place?: string;
  /** Alternatives; each is the keys pressed together, in order. */
  readonly keys: (k: KeyLabels) => readonly (readonly string[])[];
}

interface Group {
  readonly title: PlainKey;
  readonly rows: readonly Row[];
}

/** The core's keys. A module's rows are in its manifest (D-250), placed where it says. */
const CORE_GROUPS: readonly Group[] = [
  {
    title: 'shortcuts.group.navigation',
    rows: [
      { label: 'shortcuts.palette', keys: (k) => [[k.mod, 'K']] },
      { label: 'shortcuts.reference', keys: (k) => [[k.mod, '/']] },
      { label: 'shortcuts.settings', keys: (k) => [[k.mod, ',']] },
      { label: 'shortcuts.close', keys: (k) => [[k.escape]] },
      { label: 'shortcuts.deepWork', keys: (k) => [[k.mod, k.shift, 'D']] },
      { label: 'nav.sidebar.shortcut', keys: (k) => [[k.mod, '\\']] },
    ],
  },
];

/**
 * The groups of the modules a server runs: the core's, with each module's rows after the row its manifest names
 * (or last in its group), and a group of its own where no core group has the name.
 */
const allGroupsFor = (modules: readonly string[]): readonly Group[] =>
  running(modules)
    .flatMap((module): readonly ModuleShortcut[] => module.shortcuts)
    .reduce<readonly Group[]>((groups, row) => {
      if (!groups.some((group) => group.title === row.group)) {
        return [...groups, { title: row.group, rows: [row] }];
      }
      return groups.map((group) => {
        if (group.title !== row.group) return group;
        const after = group.rows.findIndex((own) => own.label === row.after);
        const at = after === -1 ? group.rows.length : after + 1;
        return { ...group, rows: [...group.rows.slice(0, at), row, ...group.rows.slice(at)] };
      });
    }, CORE_GROUPS);

/**
 * The groups as read where the reference is opened (`here`, the screen's route): the core's first as always, then the groups
 * of the module whose screen it is, the one with that very place's keys before its others (Fikirler's, in Fikirler), then the
 * rest; in each, the rows of that place first. With no place, or a core one, the order is the manifests'.
 */
const groupsFor = (modules: readonly string[], here?: Match['name']): readonly Group[] => {
  const groups = allGroupsFor(modules);
  const home = here === undefined || here === 'notFound' ? null : moduleOf(here);
  if (home === null) return groups;
  // The address is the home module's, so it runs: its manifest is read as it is.
  const homeGroups = new Set(
    MODULES.find((module) => module.id === home)?.shortcuts.map((row) => row.group),
  );
  const rank = (group: Group): number => {
    if (CORE_GROUPS.some((core) => core.title === group.title)) return 0;
    if (!homeGroups.has(group.title)) return 3;
    return group.rows.some((row) => row.place === here) ? 1 : 2;
  };
  return groups
    .map((group) => ({
      ...group,
      rows: group.rows.toSorted((a, b) => Number(b.place === here) - Number(a.place === here)),
    }))
    .toSorted((a, b) => rank(a) - rank(b));
};

/** The reference itself: the groups and their rows, as the dialog and the settings page both show it. */
export const ShortcutList = ({
  mac,
  modules,
  here,
  level = 3,
}: {
  readonly mac: boolean;
  readonly modules: readonly string[];
  /** The route of the screen the list is opened over; the settings page has none. */
  readonly here?: Match['name'];
  /** The groups' heading level: below a dialog's title, or a page's. */
  readonly level?: 2 | 3;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { on } = useSingleKeys();
  const labels = keyLabels(mac);
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <>
      {groupsFor(modules, here).map((group) => (
        <section key={group.title} aria-labelledby={group.title} className="flex flex-col gap-2">
          <Heading id={group.title} className="text-label text-ink-muted">
            {t(group.title)}
          </Heading>
          <ul className="flex flex-col gap-2">
            {group.rows.map((row) => {
              // Only keys that work are listed: with single keys off, a letter or a digit is left out, and a row left
              // with none says so where its keys were (D-453).
              const sequences = row
                .keys(labels)
                .filter((sequence) => on || !isSingleKeySequence(sequence));
              const off = sequences.length === 0;
              return (
                // A row is a cap's height and a line's. Where the keys would leave the label less than its column, as four
                // chords do on a phone, they go under it, still at the row's end; and they wrap rather than scroll it sideways.
                <li key={row.label} className="flex min-h-6 flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="flex min-w-0 grow basis-props-label flex-col">
                    <span
                      data-shortcut-label=""
                      className={cn('text-body', off ? 'text-ink-muted' : 'text-ink')}
                    >
                      {t(row.label)}
                    </span>
                    {row.scope === undefined ? null : (
                      <span className="text-caption text-ink-muted">
                        {keysInWords(t(row.scope), mac)}
                      </span>
                    )}
                  </span>
                  <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
                    {off ? (
                      // "Off" alone, read after the row's words, would say the act is off: a reader hears that its key is.
                      <span className="whitespace-nowrap text-caption text-ink-muted">
                        <span aria-hidden="true">{t('shortcuts.singleKeysOff')}</span>
                        <VisuallyHidden>{t('shortcuts.singleKeysOffSaid')}</VisuallyHidden>
                      </span>
                    ) : null}
                    {sequences.map((sequence, at) => (
                      <Fragment key={sequence.join('+')}>
                        {at > 0 && (
                          <span className="whitespace-nowrap text-caption text-ink-muted">
                            {t('shortcuts.or')}
                          </span>
                        )}
                        {/* One chord, spelled by the cap itself: a Mac's modifiers in its own order (⇧⌘R). */}
                        <Kbd mac={mac} touch="show">
                          {sequence.join('+')}
                        </Kbd>
                      </Fragment>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
};

export const ShortcutsDialog = ({
  open,
  onOpenChange,
  mac,
  modules,
  here,
}: ShortcutsDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('shortcuts.title')}
      description={t('shortcuts.description')}
      closeLabel={t('common.close')}
    >
      {/* First, so the first focus is on it (D-453): a person who opens the list learns the keys can be turned off,
          and one Escape still closes the dialog (a check box has no tooltip to take it). */}
      <SingleKeysSwitch mac={mac} />
      {/* Focusable on purpose: the list scrolls, and a keyboard reaches it by a stop of its own — never the close
          button, whose tooltip would take the first Escape. */}
      <div
        role="region"
        tabIndex={0}
        aria-label={t('shortcuts.title')}
        // The padding is the ring's room: a list focused on open is ringed around it, not on its words.
        className="-m-2 flex flex-col gap-6 rounded-row p-2"
      >
        <ShortcutList mac={mac} modules={modules} {...(here === undefined ? {} : { here })} />
      </div>
    </Dialog>
  );
};
