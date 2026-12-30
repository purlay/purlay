/**
 * New view (views spec §4, §11): a form that opens from "+", or from a changed view's Save as new view…, anchored to "+". A
 * name, a type among the views built, who sees it — only the person, or everyone in the project — and whether it starts from
 * what is on screen now. A name that is empty, a standard view's or taken is refused in words where it is typed.
 */
import { useEffect, useId, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { SAVED_VIEW_NAME_MAX, savedViewName, type SavedViewVisibility } from '@purlay/types';
import type { ShippedViewKind } from './shipped-views';
import { begunDraft, useBegunDraft } from '../../../data/use-begun-draft';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Checkbox } from '../../../ui/checkbox';
import { cn } from '../../../ui/cn';
import { useSession } from '../../session/session';
import { ActionButton, createLabels } from '../parts/action-button';
import { useActionCycle } from '../parts/action-cycle';
import { WorkButton } from '../parts/work-button';
import { FieldError, WorkInput } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import type { AddMode } from './view-bar';
import type { StandardView } from './project-views';

export interface NewViewAsk {
  /** The one id it is asked for under until it is answered, from a form opened again too: asked twice, it is made once. */
  readonly id: string;
  readonly name: string;
  readonly kind: ShippedViewKind;
  readonly visibility: SavedViewVisibility;
  readonly fromCurrent: boolean;
}

/** Its name refused, in words; or made, under the name it has: another than asked where an earlier press had made it. */
export type NewViewAnswer =
  | { readonly kind: 'refused'; readonly why: string }
  | { readonly kind: 'made'; readonly name: string };

interface NewViewProps {
  readonly projectId: string;
  readonly mode: AddMode;
  readonly kinds: readonly StandardView[];
  /** The type on screen now: what a view made from it starts as. */
  readonly kind: ShippedViewKind;
  readonly modified: boolean;
  /** Whether the person leads the project: the Everyone choice then says they alone change it. */
  readonly leads: boolean;
  /** Why a name is refused for that visibility, in words, or null. The view of the `id`, made by a press unanswered, is no other's. */
  readonly problem: (ask: Pick<NewViewAsk, 'id' | 'name' | 'visibility'>) => string | null;
  /** Makes the view; any failure but a refusal of its name throws. */
  readonly onCreate: (ask: NewViewAsk) => Promise<NewViewAnswer>;
  readonly onClose: () => void;
}

/** A view begun and not made, by project. Who sees it is chosen anew each time: nobody is shown a view by a choice left lying. */
const NEW_VIEW = begunDraft<
  Pick<NewViewAsk, 'name' | 'kind'> & {
    /** Whether everyone was chosen to see it: said when it comes back, never chosen for them. */
    readonly sharedChosen: boolean;
  }
>({
  keeps: ['name', 'kind', 'sharedChosen'],
  choices: ['kind', 'sharedChosen'],
});

const choiceClasses = (chosen: boolean): string =>
  cn(
    'chosen-forced flex items-center gap-2 rounded-row border-hairline text-left text-control font-normal text-ink transition duration-hover ease-standard',
    chosen
      ? 'border-accent bg-table-selected'
      : 'border-button-edge bg-table-surface hover:border-button-edge-hover',
  );

/** Only the person, or everyone in the project; to a lead it says that they alone change it. */
const WhoSees = ({
  visibility,
  leads,
  onChoose,
}: {
  readonly visibility: SavedViewVisibility;
  readonly leads: boolean;
  readonly onChoose: (visibility: SavedViewVisibility) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const label = useId();
  return (
    <>
      <p id={label} className="mt-3-5 mb-1 text-pill-small font-medium text-ink">
        {t('projects.views.who')}
      </p>
      <div role="radiogroup" aria-labelledby={label} className="flex flex-col gap-1">
        {(['personal', 'shared'] as const).map((each) => (
          <button
            key={each}
            type="button"
            role="radio"
            aria-checked={visibility === each}
            onClick={() => {
              onChoose(each);
            }}
            className={cn(choiceClasses(visibility === each), 'items-start px-3 py-2')}
          >
            <span
              aria-hidden="true"
              className={cn(
                'mt-hair inline-grid size-icon-md shrink-0 place-items-center rounded-pill border-hairline',
                visibility === each ? 'border-accent' : 'border-border-strong',
              )}
            >
              {visibility === each ? (
                <span className="size-2 rounded-pill bg-accent mark-forced" />
              ) : null}
            </span>
            <span className="min-w-0">
              <span className="block font-medium">
                {t(each === 'personal' ? 'projects.views.onlyMe' : 'projects.views.everyone')}
              </span>
              <span className="block text-pill-small text-ink-tertiary">
                {t(
                  each === 'personal'
                    ? 'projects.views.onlyMeSub'
                    : leads
                      ? 'projects.views.everyoneSubLead'
                      : 'projects.views.everyoneSub',
                )}
              </span>
            </span>
          </button>
        ))}
      </div>
    </>
  );
};

/** A name brought back is written on, never replaced by the first key. */
const useCaretAtEnd = (field: React.RefObject<HTMLInputElement | null>): void => {
  useEffect(() => {
    const end = field.current?.value.length ?? 0;
    field.current?.setSelectionRange(end, end);
  }, [field]);
};

export const NewView = ({
  projectId,
  mode,
  kinds,
  kind: onScreen,
  modified,
  leads,
  problem,
  onCreate,
  onClose,
}: NewViewProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const ids = { title: useId(), name: useId(), why: useId(), type: useId() };
  const begun = useBegunDraft(NEW_VIEW, {
    userId: useSession().user.id,
    about: projectId,
    empty: { name: '', kind: onScreen, sharedChosen: false },
  });
  const { name, kind, sharedChosen } = begun.draft;
  const field = useRef<HTMLInputElement>(null);
  useCaretAtEnd(field);
  const [who, setWho] = useState<SavedViewVisibility | null>(null);
  const visibility = who ?? 'personal';
  const [fromCurrent, setFromCurrent] = useState(modified || mode === 'save');
  const [refusal, setRefusal] = useState<string | null>(null);
  const cycle = useActionCycle();

  /** Asks for the view; settles once answered, for Create view to show. A refusal is said under the name. */
  const create = async (): Promise<void> => {
    const making = begun.press();
    const asked = savedViewName(name);
    const answer = await onCreate({ id: making.id, name: asked, kind, visibility, fromCurrent });
    if (answer.kind === 'refused') {
      setRefusal(answer.why);
      throw new Error(answer.why);
    }
    making.made(answer.name === asked ? undefined : { next: false, as: { name: answer.name } });
  };

  const submit = (): void => {
    const why = problem({ id: begun.id, name, visibility });
    if (why !== null) {
      setRefusal(why);
      return;
    }
    // A second press while the first is on its way is ignored (the cycle's), so the view is made once.
    cycle.press(create, onClose);
  };

  return (
    <Popover.Portal>
      <Popover.Content
        side="bottom"
        align="end"
        sideOffset={6}
        collisionPadding={16}
        aria-labelledby={ids.title}
        onEscapeKeyDown={onClose}
        className="work-type work-surface z-popover w-view-form-fit rounded-popover card-edge-forced bg-table-surface p-4 text-ink shadow-float-edge data-[state=open]:animate-pop-in"
      >
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <h2 id={ids.title} className="text-counter font-semibold">
            {t(mode === 'save' ? 'projects.views.saveAsNewTitle' : 'projects.views.new')}
          </h2>
          <p className="mt-1 text-pill-small text-ink-tertiary">{t('projects.views.newSub')}</p>
          <label
            htmlFor={ids.name}
            className="mt-3-5 mb-1 flex text-pill-small font-medium text-ink"
          >
            {t('projects.views.name')}
            <span className="ml-auto font-normal text-ink-tertiary tabular-nums">
              {format.number(name.length)}/{format.number(SAVED_VIEW_NAME_MAX)}
            </span>
          </label>
          <WorkInput
            ref={field}
            id={ids.name}
            autoFocus
            autoComplete="off"
            maxLength={SAVED_VIEW_NAME_MAX}
            placeholder={t('projects.views.namePlaceholder')}
            value={name}
            invalid={refusal !== null}
            aria-describedby={refusal === null ? undefined : ids.why}
            onChange={(event) => {
              begun.change({ name: event.target.value });
              setRefusal(null);
            }}
            className="h-primary rounded-md px-3 text-row"
          />
          {refusal === null ? null : <FieldError id={ids.why}>{refusal}</FieldError>}
          <BegunNotice
            back={begun.back}
            again={sharedChosen && who === null ? [t('projects.views.who')] : []}
            className="mt-3"
            onClear={() => {
              begun.clear();
              setRefusal(null);
              field.current?.focus();
            }}
          />
          <p id={ids.type} className="mt-3-5 mb-1 text-pill-small font-medium text-ink">
            {t('projects.views.type')}
          </p>
          <div role="radiogroup" aria-labelledby={ids.type} className="grid grid-cols-2 gap-2">
            {kinds.map((each) => (
              <button
                key={each.id}
                type="button"
                role="radio"
                aria-checked={kind === each.id}
                onClick={() => {
                  begun.change({ kind: each.id });
                }}
                className={cn(choiceClasses(kind === each.id), 'h-primary px-3')}
              >
                <WorkGlyph
                  name={each.glyph}
                  className={kind === each.id ? 'text-accent-text' : 'text-ink-tertiary'}
                />
                {t(each.label)}
              </button>
            ))}
          </div>
          <WhoSees
            visibility={visibility}
            leads={leads}
            onChoose={(each) => {
              setWho(each);
              begun.change({ sharedChosen: each === 'shared' });
              setRefusal(null);
            }}
          />
          <label className="mt-3 flex items-start gap-2 text-control font-normal text-ink-secondary">
            <Checkbox
              checked={fromCurrent}
              onChange={(event) => {
                setFromCurrent(event.target.checked);
              }}
            />
            <span className="mt-0-5">{t('projects.views.fromCurrent')}</span>
          </label>
          <div className="mt-4 flex justify-end gap-2">
            <WorkButton
              height="primary"
              onClick={() => {
                begun.done();
                onClose();
              }}
            >
              {t('common.cancel')}
            </WorkButton>
            <ActionButton
              type="submit"
              cycle={cycle}
              labels={createLabels(t)}
              afterDone={onClose}
              toastSaysDone
            >
              {t('projects.views.create')}
            </ActionButton>
          </div>
        </form>
      </Popover.Content>
    </Popover.Portal>
  );
};
