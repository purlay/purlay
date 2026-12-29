/**
 * Turning an idea into work (D-450 §11; approved design §2 "Dönüştür", §3 flow 4, §6): the Projects dialog, a sheet on a phone,
 * in two steps. Shape: one item or an epic with its named sub-items, in a project in use and an open status of it, the pickers New
 * item has. Preview: the rows as the project will list them, the link to the idea, a bug's priority, and Create: the work is made
 * here and the idea becomes Planned. Done is the idea's panel again, its heading taking the focus, and a toast with the key made.
 * GitHub is a step of its own once the workspace's app can open issues (plan PR 10); without it the bar says two steps.
 *
 * Only an owner or an admin, only an idea decided Yap, only once: any other idea, whether opened from its panel or by its address,
 * gets the sentence that says why instead of the steps. The convert is sent under an id made as the dialog opens, so a try again
 * after a lost answer is the same convert, never a second set of work.
 */
import {
  IDEA_CONVERT_CHILDREN_MAX,
  IDEA_TITLE_MAX,
  itemKeyOf,
  ideaKey,
  type ConvertedIdea,
  type Idea,
  type ProjectDetail,
  type ProjectStatus,
} from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { href } from '../../../router/routes';
import { useRoute } from '../../../router/router-provider';
import { systemClock } from '../../../system-clock';
import { useAnnounce } from '../../../ui/announcer';
import { cn } from '../../../ui/cn';
import { StatusGlyph } from '../../../ui/status-glyph';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useReferencedItem } from '../../content/references/use-referenced-item';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { useProjectOverview } from '../overview-query';
import {
  NO_PROJECT,
  PickerField,
  ProjectPicker,
  SelectButton,
  StatusPicker,
} from '../parts/item-pickers';
import { DOT_TEXT, hueOfTone, pillLook } from '../parts/pill';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkDialog } from '../parts/work-dialog';
import { FieldError, fieldLabelClasses, WorkInput } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkState } from '../parts/work-states';
import { useWorkToast } from '../parts/work-toast';
import { useProject } from '../project-work';
import { titleReason } from '../item-change';
import { newIdeaId } from './idea-id';
import { KindGlyph } from './idea-marks';
import { useDecidesIdeas, useIdeasApi } from './ideas-api';
import { listedIdea, putIdea, useIdeaDetail } from './ideas-queries';
import {
  convertPriority,
  convertProblem,
  convertRefusal,
  convertRequest,
  hasEpicType,
  namedChildren,
  openStatuses,
  roomForChild,
  type ChildRow,
  type ConvertDraft,
  type ConvertProblem,
  type ConvertRefusal,
  type ConvertShape,
} from './convert-model';
import { ofThePerson } from '../../../lib/page-person';

/** The steps the bar names: GitHub joins them once the workspace's app can open issues (plan PR 10). */
const STEPS = ['shape', 'preview'] as const;
type Step = (typeof STEPS)[number];

/** A step's two buttons, one group: where the footer wraps (a phone's sheet), they go to the next line together. */
const FOOT_BUTTONS = 'flex items-center gap-2';

/**
 * The project the person last turned an idea into work in, by person and workspace, for the page's life: the next convert opens
 * there, as ideas of one product mostly go to one project. Never stored.
 */
const lastProject = ofThePerson(new Map<string, string>());

interface ConvertDialogProps {
  readonly ideaId: string;
  readonly onClose: () => void;
  /** The work was made: the dialog is done and the idea's panel shows it Planned. */
  readonly onConverted: () => void;
  /** Where the focus goes when what opened the dialog is gone (the panel's convert button, after a convert). */
  readonly returnFocus: () => void;
}

const ConvertDialog = ({
  ideaId,
  onClose,
  onConverted,
  returnFocus,
}: ConvertDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const decides = useDecidesIdeas();
  const detail = useIdeaDetail(ideaId);
  const describe = useDescribeFailure();
  const { navigate } = useRoute();
  const idea = detail.data?.idea ?? listedIdea(client, workspace.id, ideaId);

  /** A frame that only says something: back to the idea, and for an idea already made work, its work to open. */
  const frame = (
    body: React.ReactNode,
    about: string,
    work: string | null = null,
  ): React.JSX.Element => (
    <WorkDialog
      onClose={onClose}
      title={t('projects.ideas.convert.title')}
      description={about}
      closeLabel={t('projects.ideas.close')}
      returnFocus={returnFocus}
      footer={
        <>
          <WorkButton tier={work === null ? 'primary' : 'secondary'} onClick={onClose}>
            {t('projects.ideas.convert.backToIdea')}
          </WorkButton>
          {work === null ? null : (
            <WorkButton
              tier="primary"
              glyph="arrow-right"
              onClick={() => {
                navigate(href('workItem', { slug: workspace.slug, itemId: work }));
              }}
            >
              {t('projects.ideas.convert.openWork')}
            </WorkButton>
          )}
        </>
      }
    >
      {body}
    </WorkDialog>
  );

  if (idea === undefined)
    return frame(
      <WorkState
        as="h3"
        className="mt-4"
        glyph={detail.isError ? 'alert' : 'waiting'}
        title={t(
          detail.isError ? 'projects.ideas.panel.loadFailed' : 'projects.ideas.panel.loading',
        )}
        body={detail.isError ? describe(detail.error) : ''}
      />,
      t('projects.ideas.convert.about.shape'),
    );
  const refusal = convertRefusal(idea, decides);
  if (refusal !== null)
    return frame(
      <RefusalLine idea={idea} refusal={refusal} />,
      t('projects.ideas.convert.about.refused'),
      refusal.kind === 'converted' ? refusal.itemId : null,
    );
  return (
    <ConvertSteps
      idea={idea}
      onClose={onClose}
      onConverted={onConverted}
      returnFocus={returnFocus}
    />
  );
};

export default ConvertDialog;

/** Why this idea does not convert, in one sentence with a lock, as the panel says a member's limits. */
const RefusalLine = ({
  idea,
  refusal,
}: {
  readonly idea: Idea;
  readonly refusal: ConvertRefusal;
}): React.JSX.Element => {
  const { t } = useI18n();
  const key = ideaKey(idea.number);
  let words: string;
  switch (refusal.kind) {
    case 'decidersOnly':
      words = t('projects.ideas.convert.membersNote');
      break;
    case 'converted':
      return <ConvertedLine ideaKey={key} itemId={refusal.itemId} />;
    case 'merged':
      words = t('projects.ideas.convert.why.merged', { key });
      break;
    case 'undecided':
      words = t('projects.ideas.convert.why.undecided', { key });
      break;
    case 'notDo':
      words = t('projects.ideas.convert.why.notDo', {
        key,
        decision: t(`projects.ideas.decision.${refusal.value}`),
      });
      break;
  }
  return <LockedLine>{words}</LockedLine>;
};

const LockedLine = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <p className="m-0 mt-4 flex items-start gap-2 rounded-md bg-surface-well px-3 py-2-5 text-row text-ink">
    <WorkGlyph name="lock" size="sm" className="mt-0-5 shrink-0 text-ink-tertiary" />
    <span className="min-w-0 wrap-anywhere">{children}</span>
  </p>
);

/** An idea already turned into work names it by its key once the item is read, and plainly until then. */
const ConvertedLine = ({
  ideaKey: key,
  itemId,
}: {
  readonly ideaKey: string;
  readonly itemId: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const item = useReferencedItem(workspace.id, itemId);
  const itemKey = item.kind === 'item' ? item.item.key : null;
  return (
    <LockedLine>
      {itemKey === null
        ? t('projects.ideas.convert.why.convertedPlain', { key })
        : t('projects.ideas.convert.why.converted', { key, item: itemKey })}
    </LockedLine>
  );
};

/** The two steps over an idea that converts. */
const ConvertSteps = ({
  idea,
  onClose,
  onConverted,
  returnFocus,
}: {
  readonly idea: Idea;
  readonly onClose: () => void;
  readonly onConverted: () => void;
  readonly returnFocus: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const announce = useAnnounce();
  const api = useIdeasApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const { navigate } = useRoute();
  const toast = useWorkToast();
  const describe = useDescribeFailure();
  const fieldId = useId();
  const rememberedAt = `${user.id}/${workspace.id}`;
  const rows = useProjectOverview().data?.rows;
  const [step, setStep] = useState<Step>('shape');
  const [shape, setShape] = useState<ConvertShape>('single');
  const [chosenProject, setChosenProject] = useState<string | null>(null);
  const [statusId, setStatusId] = useState<string | null>(null);
  const [children, setChildren] = useState<readonly ChildRow[]>([]);
  const nextKey = useRef(0);
  const [problem, setProblem] = useState<ConvertProblem | null>(null);
  // Made once, as the dialog opens: a try again after a lost answer is the same convert (`200`, the work it made).
  const [requestId] = useState(newIdeaId);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const projectButton = useRef<HTMLButtonElement>(null);
  const shapeGroup = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const childFields = useRef(new Map<number, HTMLInputElement>());

  // The project last used, while it is still in use; else the first the Overview lists.
  const remembered = lastProject.get(rememberedAt);
  const projectId =
    chosenProject ??
    rows?.find((row) => row.projectId === remembered)?.projectId ??
    rows?.[0]?.projectId ??
    NO_PROJECT;
  const projectRead = useProject(projectId);
  const project = projectRead.data;
  const statuses = project === undefined ? [] : openStatuses(project);
  const status = statuses.find((each) => each.id === statusId) ?? statuses[0];
  const epicAllowed = project !== undefined && hasEpicType(project);
  const draft: ConvertDraft = { shape, projectId, statusId, children };
  // A preview names the project's key and its status: it waits for the project's read.
  const ready = projectId === NO_PROJECT || project !== undefined;

  // The preview gives its heading the focus and says which step it is; Back gives it to the shape chosen, as the dialog opened
  // (spec §6). Never left on the footer, where a second Enter would close the draft.
  const stepped = useRef(false);
  const open = useRef(true);
  // Set on every mount, not only the first: StrictMode mounts, unmounts and mounts again.
  useEffect(() => {
    open.current = true;
    return (): void => {
      open.current = false;
    };
  }, []);
  useEffect(() => {
    if (!stepped.current) {
      stepped.current = true;
      return;
    }
    if (step === 'preview') {
      title.current?.focus();
      announce(
        'polite',
        t('projects.ideas.convert.stepSaid', {
          at: STEPS.indexOf(step) + 1,
          of: STEPS.length,
          step: t(`projects.ideas.convert.step.${step}`),
        }),
      );
    } else shapeGroup.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, [step, t, announce]);

  const addChild = (at: number = children.length): void => {
    if (!roomForChild(children)) return;
    const key = nextKey.current++;
    setChildren((was) => [...was.slice(0, at), { key, title: '' }, ...was.slice(at)]);
    setProblem(null);
    requestAnimationFrame(() => childFields.current.get(key)?.focus());
  };

  const removeChild = (index: number): void => {
    const rest = children.filter((_, at) => at !== index);
    setChildren(rest);
    setProblem(null);
    // The row in its place takes its name too, so the removal is said, not only seen.
    announce('polite', t('projects.ideas.convert.child.removed'));
    // The focus stays in the list: the row now in its place, else the one before it, else Add.
    const next = rest[Math.min(index, rest.length - 1)];
    requestAnimationFrame(() => {
      if (next === undefined) addButton.current?.focus();
      else childFields.current.get(next.key)?.focus();
    });
  };

  const chooseShape = (next: ConvertShape): void => {
    setShape(next);
    setProblem(null);
    if (next === 'epic' && children.length === 0) {
      // An epic opens with a row to name its first sub-item in; the focus stays on the choice.
      setChildren([{ key: nextKey.current++, title: '' }]);
    }
  };

  /** The field of the first problem takes the focus, its message already under it (spec §6). */
  const focusProblem = (found: ConvertProblem): void => {
    requestAnimationFrame(() => {
      // A project with no open status is mended by choosing another: its picker takes the focus.
      if (found.field === 'project' || found.field === 'status') projectButton.current?.focus();
      else if (found.field === 'shape')
        shapeGroup.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
      else {
        const row = children[found.index];
        const field = row === undefined ? undefined : childFields.current.get(row.key);
        if (field === undefined) addButton.current?.focus();
        else field.focus();
      }
    });
  };

  const toPreview = (): void => {
    if (!ready) return;
    const found = convertProblem(draft, {
      epic: epicAllowed,
      openStatus: projectId === NO_PROJECT || status !== undefined,
    });
    setProblem(found);
    if (found !== null) {
      focusProblem(found);
      return;
    }
    setFailure(null);
    setStep('preview');
  };

  const done = (converted: ConvertedIdea): void => {
    putIdea(client, workspace.id, converted.idea);
    void client.invalidateQueries({ queryKey: keys.ideas(workspace.id) });
    void client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
    lastProject.set(rememberedAt, projectId);
    // The contract's answer holds one item at least: the idea's own, first.
    const first = converted.items[0];
    const itemKey =
      first === undefined
        ? ideaKey(converted.idea.number)
        : project === undefined || first.number === null
          ? first.title
          : itemKeyOf(project.key, first.number);
    // The decision's toast goes with its Undo: the idea is being acted on now (spec §12, S8).
    toast.show({
      message: t('projects.ideas.convert.created', {
        key: itemKey,
        idea: ideaKey(converted.idea.number),
      }),
      glyph: 'check',
      ...(first === undefined
        ? {}
        : {
            actionLabel: t('projects.ideas.convert.openWork'),
            onAction: (): void => {
              navigate(href('workItem', { slug: workspace.slug, itemId: first.id }));
            },
          }),
      tag: `idea-decision-${idea.id}`,
    });
    // Closed while it sent, the person has moved on: the work is made and said, but the screen's address is left where it is.
    if (open.current) onConverted();
  };

  const create = async (): Promise<void> => {
    if (sending) return;
    setSending(true);
    setFailure(null);
    try {
      done(await api.convertIdea(workspace.id, idea.id, convertRequest(requestId, draft)));
    } catch (refused) {
      setSending(false);
      // The idea moved meanwhile (converted, decided again, merged): it is read again, and the dialog says why it stops.
      if (isApiError(refused) && refused.status === 409)
        void client.invalidateQueries({ queryKey: keys.ideas(workspace.id) });
      const said = t('projects.ideas.convert.failed', { reason: describe(refused) });
      setFailure(said);
      announce('assertive', said);
    }
  };

  const count = shape === 'epic' ? namedChildren(children).length + 1 : 1;
  const stepBar = <StepBar step={step} />;
  const projectName =
    projectId === NO_PROJECT
      ? t('projects.ideas.convert.project.none')
      : (rows?.find((row) => row.projectId === projectId)?.name ?? project?.name ?? '');

  if (step === 'preview' && project !== undefined && status !== undefined)
    return (
      <WorkDialog
        onClose={onClose}
        title={t('projects.ideas.convert.title')}
        titleRef={title}
        aside={stepBar}
        description={t('projects.ideas.convert.about.preview', { project: projectName })}
        closeLabel={t('projects.ideas.close')}
        returnFocus={returnFocus}
        note={t('projects.ideas.convert.createdHere')}
        pinnedFooter
        footer={
          <div className={FOOT_BUTTONS}>
            <WorkButton
              height="primary"
              glyph="arrow-left"
              onClick={() => {
                setStep('shape');
                setFailure(null);
              }}
            >
              {t('projects.ideas.convert.back')}
            </WorkButton>
            <WorkButton
              tier="primary"
              aria-disabled={sending || undefined}
              onClick={() => {
                void create();
              }}
            >
              {sending
                ? t('projects.ideas.convert.creating')
                : shape === 'single'
                  ? t('projects.ideas.convert.createOne')
                  : t('projects.ideas.convert.create', { count })}
            </WorkButton>
          </div>
        }
      >
        <ConvertPreview
          idea={idea}
          project={project}
          status={status}
          shape={shape}
          childTitles={shape === 'epic' ? namedChildren(children) : []}
        />
        {failure === null ? null : <FieldError>{failure}</FieldError>}
      </WorkDialog>
    );

  const noProjects = rows?.length === 0;
  const projectProblem = problem?.field === 'project';
  const statusProblem = problem?.field === 'status';
  // No status to draw: none to read with no project, none open in a project read, else the project is still being read.
  const statusWord =
    projectId === NO_PROJECT || project !== undefined
      ? '—'
      : t('projects.ideas.convert.status.waiting');
  const shapeProblem = problem?.field === 'shape';
  const childProblem = problem?.field === 'children' ? problem : null;
  const childMessage =
    childProblem === null
      ? null
      : childProblem.problem === 'none'
        ? t('projects.ideas.convert.children.none')
        : titleReason(t, children[childProblem.index]?.title ?? '', true);

  return (
    <WorkDialog
      onClose={onClose}
      title={t('projects.ideas.convert.title')}
      titleRef={title}
      aside={stepBar}
      description={t('projects.ideas.convert.about.shape')}
      closeLabel={t('projects.ideas.close')}
      returnFocus={returnFocus}
      note={t('projects.ideas.convert.createdHere')}
      pinnedFooter
      footer={
        <div className={FOOT_BUTTONS}>
          <WorkButton height="primary" onClick={onClose}>
            {t('projects.ideas.cancel')}
          </WorkButton>
          <WorkButton tier="primary" aria-disabled={!ready || undefined} onClick={toPreview}>
            {t('projects.ideas.convert.preview')}
          </WorkButton>
        </div>
      }
    >
      <SourceCard idea={idea} />
      <span id={`${fieldId}-shape`} className={fieldLabelClasses}>
        {t('projects.ideas.convert.shape')}
      </span>
      <ShapeChoice
        groupRef={shapeGroup}
        labelledBy={`${fieldId}-shape`}
        shape={shape}
        epicAllowed={epicAllowed || project === undefined}
        {...(shapeProblem ? { describedBy: `${fieldId}-shape-error` } : {})}
        onChoose={chooseShape}
      />
      {shapeProblem ? (
        <FieldError id={`${fieldId}-shape-error`}>
          {t('projects.ideas.convert.shape.pickSingle')}
        </FieldError>
      ) : null}
      <div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-3-5 max-phone:grid-cols-1">
        <PickerField label={t('projects.newItem.project')}>
          <ProjectPicker
            triggerRef={projectButton}
            projectId={projectId}
            rows={rows ?? []}
            name={projectName}
            withNoProject={false}
            invalid={projectProblem || statusProblem}
            {...(projectProblem ? { describedBy: `${fieldId}-project-error` } : {})}
            {...(statusProblem ? { describedBy: `${fieldId}-status-error` } : {})}
            onChoose={(next) => {
              setChosenProject(next);
              setStatusId(null);
              setProblem(null);
            }}
          />
        </PickerField>
        <PickerField label={t('projects.panel.status')}>
          {status === undefined ? (
            <SelectButton
              disabled
              glyph={<WorkGlyph name="waiting" size="sm" />}
              aria-label={`${t('projects.panel.status')}: ${statusWord}`}
            >
              {statusWord}
            </SelectButton>
          ) : (
            <StatusPicker
              statuses={statuses}
              status={status}
              onChoose={(each) => {
                // The first open status is the server's own: not sent when chosen back.
                setStatusId(each.id === statuses[0]?.id ? null : each.id);
              }}
            />
          )}
        </PickerField>
      </div>
      {projectProblem || noProjects ? (
        <FieldError id={`${fieldId}-project-error`}>
          {t(
            noProjects
              ? 'projects.ideas.convert.project.empty'
              : 'projects.ideas.convert.project.needed',
          )}
        </FieldError>
      ) : null}
      {statusProblem ? (
        <FieldError id={`${fieldId}-status-error`}>
          {t('projects.ideas.convert.status.none')}
        </FieldError>
      ) : null}
      {projectRead.isError ? <FieldError>{t('projects.newItem.projectFailed')}</FieldError> : null}
      {shape === 'epic' ? (
        <ChildList
          fieldId={fieldId}
          rows={children}
          problemAt={childProblem?.index ?? null}
          message={childMessage}
          fields={childFields.current}
          addRef={addButton}
          onChange={(index, typed) => {
            setChildren((was) =>
              was.map((row, at) => (at === index ? { ...row, title: typed } : row)),
            );
            if (problem?.field === 'children') setProblem(null);
          }}
          onAdd={addChild}
          onRemove={removeChild}
        />
      ) : null}
    </WorkDialog>
  );
};

/** The steps, the current one marked; a step done says so to a screen reader and shows a check. */
const StepBar = ({ step }: { readonly step: Step }): React.JSX.Element => {
  const { t } = useI18n();
  const now = STEPS.indexOf(step);
  return (
    <ol
      aria-label={t('projects.ideas.convert.steps')}
      className="m-0 flex shrink-0 list-none items-center gap-2 p-0 text-meta text-ink-tertiary"
    >
      {STEPS.map((each, at) => {
        const current = at === now;
        const past = at < now;
        return (
          <li
            key={each}
            {...(current ? { 'aria-current': 'step' as const } : {})}
            className="flex items-center gap-2"
          >
            {at === 0 ? null : (
              <span aria-hidden="true" className="h-hair w-4 bg-edge-strong max-phone:w-2" />
            )}
            <span
              aria-hidden="true"
              className={cn(
                'inline-grid size-5 place-items-center rounded-pill text-fine font-semibold tabular-nums',
                current
                  ? 'bg-accent text-on-accent'
                  : past
                    ? 'bg-accent-soft text-accent-text'
                    : 'border-hairline border-edge-strong text-ink-tertiary',
              )}
            >
              {past ? <WorkGlyph name="check" size="xs" /> : String(at + 1)}
            </span>
            <span
              className={cn(
                current ? 'font-medium text-ink' : 'max-phone:hidden',
                past && 'text-ink-secondary',
              )}
            >
              {t(`projects.ideas.convert.step.${each}`)}
              {past ? (
                <VisuallyHidden>{t('projects.ideas.convert.stepDone')}</VisuallyHidden>
              ) : null}
            </span>
            {/* On a phone only the current step is drawn by name; the others are still read. */}
            {current ? null : (
              <span className="hidden max-phone:contents">
                <VisuallyHidden>
                  {t(`projects.ideas.convert.step.${each}`)}
                  {past ? t('projects.ideas.convert.stepDone') : ''}
                </VisuallyHidden>
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
};

/** The idea being converted: its kind, key and title, and the Yap with who gave it, when, and why. */
const SourceCard = ({ idea }: { readonly idea: Idea }): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const members = useMembers(workspace.id).data;
  const decision = idea.state.status === 'decided' ? idea.state.decision : null;
  const decider =
    decision === null
      ? null
      : members?.find((member) => member.user.id === decision.decidedBy)?.user.displayName;
  return (
    <div className="mt-4 flex items-start gap-3 rounded-xl border-hairline border-edge-container px-4 py-3">
      <span className="mt-0-5 shrink-0 text-ink-tertiary">
        <KindGlyph kind={idea.detail.kind} size="sm" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-row">
          <span className="text-ink-tertiary tabular-nums">{ideaKey(idea.number)}</span>
          <span className="min-w-0 font-medium text-ink wrap-anywhere">{idea.title}</span>
        </p>
        {decision === null ? null : (
          <p className="m-0 mt-1 text-meta text-ink-secondary">
            {t('projects.ideas.convert.decided', {
              name: decider ?? t('user.erased'),
              when: format.time(decision.decidedAt, systemClock.now()),
            })}
            {decision.reason === null ? null : (
              <span className="mt-1 block border-l-marker border-pill-green-dot pl-2 text-ink wrap-anywhere">
                {decision.reason}
              </span>
            )}
          </p>
        )}
      </div>
    </div>
  );
};

const SHAPES: readonly ConvertShape[] = ['single', 'epic'];

/**
 * One item or an epic, as two cards of a radio group: one Tab stop, the arrows move the choice (spec §6, A11). An epic is
 * offered only where the project has an epic type, and says so where it has none.
 */
const ShapeChoice = ({
  groupRef,
  labelledBy,
  describedBy,
  shape,
  epicAllowed,
  onChoose,
}: {
  readonly groupRef: React.RefObject<HTMLDivElement | null>;
  readonly labelledBy: string;
  readonly describedBy?: string;
  readonly shape: ConvertShape;
  readonly epicAllowed: boolean;
  readonly onChoose: (shape: ConvertShape) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const open = (each: ConvertShape): boolean => each === 'single' || epicAllowed;
  const move = (event: React.KeyboardEvent<HTMLButtonElement>, from: ConvertShape): void => {
    const by =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (by === 0) return;
    event.preventDefault();
    const at = SHAPES.indexOf(from);
    const next = SHAPES[(at + by + SHAPES.length) % SHAPES.length];
    if (next === undefined || !open(next)) return;
    onChoose(next);
    groupRef.current?.querySelector<HTMLElement>(`[data-shape="${next}"]`)?.focus();
  };
  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-labelledby={labelledBy}
      {...(describedBy === undefined ? {} : { 'aria-describedby': describedBy })}
      className="grid grid-cols-2 gap-3 max-phone:grid-cols-1"
    >
      {SHAPES.map((each) => {
        const chosen = shape === each;
        const offered = open(each);
        return (
          <button
            key={each}
            type="button"
            role="radio"
            data-shape={each}
            aria-checked={chosen}
            {...(offered ? {} : { 'aria-disabled': true })}
            tabIndex={chosen ? 0 : -1}
            onClick={() => {
              if (offered) onChoose(each);
            }}
            onKeyDown={(event) => {
              move(event, each);
            }}
            className={cn(
              'chosen-forced press relative flex min-h-touch items-start gap-3 rounded-card border-hairline p-3 pr-10 text-left transition-colors duration-hover ease-standard',
              chosen
                ? 'border-accent bg-accent-soft'
                : 'border-table-border bg-table-surface hover:border-edge-strong',
              !offered && 'cursor-not-allowed hover:border-table-border',
            )}
          >
            <span
              className={cn(
                'mt-0-5 inline-grid size-8 shrink-0 place-items-center rounded-md',
                chosen ? 'bg-table-surface text-accent-text' : 'bg-surface-well text-ink-secondary',
                !offered && 'text-disabled-ink',
              )}
            >
              <WorkGlyph name={each === 'epic' ? 'layers' : 'task'} size="md" />
            </span>
            <span className="flex min-w-0 flex-col gap-0-5">
              <span
                className={cn('text-row font-medium', offered ? 'text-ink' : 'text-disabled-ink')}
              >
                {t(`projects.ideas.convert.shape.${each}`)}
              </span>
              <span className="text-meta text-ink-tertiary">
                {offered
                  ? t(
                      each === 'epic'
                        ? 'projects.ideas.convert.shape.epicAbout'
                        : 'projects.ideas.convert.shape.singleAbout',
                    )
                  : t('projects.ideas.convert.shape.noEpic')}
              </span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'absolute top-3 right-3 inline-grid size-5 place-items-center rounded-pill bg-accent text-on-accent',
                !chosen && 'invisible',
              )}
            >
              <WorkGlyph name="check" size="xs" />
            </span>
          </button>
        );
      })}
    </div>
  );
};

/**
 * An epic's sub-items: a named field each, with Remove (44 on a phone), and Add under them. Enter in a field adds the next
 * row below it, so a list is typed without the pointer.
 */
const ChildList = ({
  fieldId,
  rows,
  problemAt,
  message,
  fields,
  addRef,
  onChange,
  onAdd,
  onRemove,
}: {
  readonly fieldId: string;
  readonly rows: readonly ChildRow[];
  readonly problemAt: number | null;
  readonly message: string | null;
  readonly fields: Map<number, HTMLInputElement>;
  readonly addRef: React.RefObject<HTMLButtonElement | null>;
  readonly onChange: (index: number, typed: string) => void;
  readonly onAdd: (at?: number) => void;
  readonly onRemove: (index: number) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const room = roomForChild(rows);
  const errorId = `${fieldId}-children-error`;
  return (
    <div>
      <div className={cn(fieldLabelClasses, 'flex items-baseline justify-between gap-2')}>
        <span id={`${fieldId}-children`}>{t('projects.ideas.convert.children')}</span>
        <span className="text-meta font-normal text-ink-tertiary">
          {t('projects.ideas.convert.children.least')}
        </span>
      </div>
      <ul aria-labelledby={`${fieldId}-children`} className="m-0 flex list-none flex-col gap-2 p-0">
        {rows.map((row, index) => {
          const number = index + 1;
          const wrong = problemAt === index;
          return (
            <li key={row.key} className="flex items-center gap-2">
              <WorkGlyph name="sub" size="sm" className="shrink-0 text-ink-tertiary" />
              <WorkInput
                ref={(field) => {
                  if (field === null) fields.delete(row.key);
                  else fields.set(row.key, field);
                }}
                value={row.title}
                autoComplete="off"
                enterKeyHint="next"
                aria-label={t('projects.ideas.convert.child', { number })}
                placeholder={t('projects.ideas.convert.child.placeholder')}
                // A paste is bounded far past the limit, which is said in words under the list rather than cut short here.
                maxLength={IDEA_TITLE_MAX * 2}
                invalid={wrong}
                {...(wrong && message !== null ? { 'aria-describedby': errorId } : {})}
                className="h-primary rounded-md max-phone:h-touch"
                onChange={(event) => {
                  onChange(index, event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  // An unnamed row adds no other: Enter held down does not fill the list with empty rows.
                  if (row.title.trim() === '') return;
                  onAdd(index + 1);
                }}
              />
              <WorkIconButton
                glyph="close"
                label={t('projects.ideas.convert.child.remove', { number })}
                onClick={() => {
                  onRemove(index);
                }}
              />
            </li>
          );
        })}
      </ul>
      {message === null ? null : <FieldError id={errorId}>{message}</FieldError>}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <WorkButton
          ref={addRef}
          tier="ghost"
          glyph="plus"
          {...(room ? {} : { 'aria-disabled': true, 'aria-describedby': `${fieldId}-full` })}
          // Its plus stands in the rows' column of sub glyphs, past the button's own padding.
          className="-ml-3 max-phone:h-touch"
          onClick={() => {
            onAdd();
          }}
        >
          {t('projects.ideas.convert.child.add')}
        </WorkButton>
        {room ? null : (
          <span id={`${fieldId}-full`} className="text-meta text-ink-tertiary">
            {t('projects.ideas.convert.children.full', { max: IDEA_CONVERT_CHILDREN_MAX })}
          </span>
        )}
      </div>
    </div>
  );
};

/** What the project will list, keys to come: the idea's item, an epic's sub-items under it, each in the status chosen. */
const ConvertPreview = ({
  idea,
  project,
  status,
  shape,
  childTitles,
}: {
  readonly idea: Idea;
  readonly project: ProjectDetail;
  readonly status: ProjectStatus;
  readonly shape: ConvertShape;
  readonly childTitles: readonly string[];
}): React.JSX.Element => {
  const { t } = useI18n();
  const priority = convertPriority(idea);
  const severity = idea.detail.kind === 'bug' ? idea.detail.severity : null;
  const keyToCome = `${project.key}-?`;
  const statusPill = (
    <span className={cn(pillLook('neutral', 'sm'), 'shrink-0')}>
      <span className={DOT_TEXT[hueOfTone(status.tone)]}>
        <StatusGlyph shape={status.glyph} size="sm" />
      </span>
      {status.name}
    </span>
  );
  // The keys stand in one column; a sub-item is indented by its glyph alone. The key to come is not read out: the description
  // above says keys are given on create.
  const line = (
    title: string,
    glyph: 'layers' | 'task' | 'sub',
    child: boolean,
  ): React.JSX.Element => (
    <div className="flex min-h-11 items-center gap-3 px-4 py-2 max-phone:items-start">
      <span
        aria-hidden="true"
        className="w-14 shrink-0 text-meta text-ink-tertiary tabular-nums max-phone:w-12"
      >
        {keyToCome}
      </span>
      <WorkGlyph
        name={glyph}
        size="sm"
        className={cn(
          'shrink-0 text-ink-tertiary max-phone:mt-0-5',
          child && 'ml-6 max-phone:ml-3',
        )}
      />
      {/* On a phone the status goes under the title: the title keeps the row's width to be read whole. */}
      <div className="flex min-w-0 flex-1 items-center gap-3 max-phone:flex-col max-phone:items-start max-phone:gap-1">
        <span
          className={cn(
            'min-w-0 flex-1 text-row wrap-anywhere max-phone:flex-none',
            child ? 'text-ink' : 'font-medium text-ink',
          )}
        >
          {title}
        </span>
        {statusPill}
      </div>
    </div>
  );
  return (
    <>
      <div className="mt-4 overflow-hidden rounded-xl border-hairline border-edge-container">
        <div
          aria-hidden="true"
          className="flex h-8 items-center gap-3 border-b-hairline border-table-divider bg-surface-well px-4 text-meta text-ink-tertiary"
        >
          {/* Over the titles, past the keys' column and the glyph's. */}
          <span className="w-14 shrink-0 max-phone:w-12" />
          <span className="size-4 shrink-0" />
          <span className="flex-1">{t('projects.ideas.convert.table.work')}</span>
          <span className="max-phone:hidden">{t('projects.ideas.convert.table.status')}</span>
        </div>
        {/* An epic's sub-items are a list in its row, so a screen reader says they are its. */}
        <ul className="m-0 list-none p-0">
          <li>
            {line(idea.title, shape === 'epic' ? 'layers' : 'task', false)}
            {childTitles.length === 0 ? null : (
              <ul className="m-0 list-none p-0">
                {childTitles.map((title, at) => (
                  <li key={at} className="border-t-hairline border-table-divider">
                    {line(title, 'sub', true)}
                  </li>
                ))}
              </ul>
            )}
          </li>
        </ul>
      </div>
      <dl className="m-0 mt-4 flex flex-col gap-2 text-row">
        <Fact term={t('projects.ideas.convert.link')}>
          {t(
            shape === 'single'
              ? 'projects.ideas.convert.linkValueOne'
              : 'projects.ideas.convert.linkValue',
            { key: ideaKey(idea.number) },
          )}
        </Fact>
        {priority === null || severity === null ? null : (
          <Fact term={t('projects.ideas.convert.priority')}>
            {t('projects.ideas.convert.priorityFrom', {
              priority: t(`projects.priority.${priority}`),
              severity: t(`projects.ideas.severity.${severity}`),
            })}
          </Fact>
        )}
        <Fact term={t('projects.ideas.convert.description')}>
          {t('projects.ideas.convert.descriptionValue')}
        </Fact>
        <Fact term={t('projects.ideas.convert.assignee')} quiet>
          {t('projects.ideas.convert.assigneeValue')}
        </Fact>
      </dl>
    </>
  );
};

/** One line of what the convert does beyond the rows: its name in a column of its own, what it will be beside it. */
const Fact = ({
  term,
  quiet = false,
  children,
}: {
  readonly term: string;
  readonly quiet?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div className="flex items-start gap-4 max-phone:flex-col max-phone:gap-0-5">
    {/* As wide as an item's property names in its panel: the work's own facts read in the same column. */}
    <dt className="w-props-label shrink-0 text-ink-secondary">{term}</dt>
    <dd className={cn('m-0 min-w-0', quiet ? 'text-ink-tertiary' : 'text-ink')}>{children}</dd>
  </div>
);
