/** One more reminder on an item: a morning, some days before its due date, or a day and a time of one's own; the first is chosen. */
import { useEffect, useId, useRef, useState } from 'react';
import type { ItemReminder } from '@purlay/types';
import type { Formatters } from '../../../i18n/format';
import { useI18n } from '../../../i18n/i18n-provider';
import { morningsAhead, reminderBounds, validateReminder } from '../../../lib/remind-times';
import { systemClock } from '../../../system-clock';
import { Radio } from '../../../ui/checkbox';
import { cn } from '../../../ui/cn';
import { ActionButton, saveLabels } from '../parts/action-button';
import { useActionCycle } from '../parts/action-cycle';
import { DayField } from '../parts/day-field';
import { WorkButton } from '../parts/work-button';
import { WorkDialogParts } from '../parts/work-dialog';
import { FieldError, WorkInput, fieldLabelClasses, intoSight } from '../parts/work-field';
import { useWorkToast } from '../parts/work-toast';
import { useWorkspaceDays } from '../workspace-days';
import { choicesFor, type Choices, type When } from './reminder-choices';
import {
  dateWords,
  daysBeforeWords,
  momentWords,
  momentsByDue,
  workspaceClockWords,
  type RemindedItem,
  type Saying,
} from './reminder-words';
import { useReminderWrites } from './use-item-reminders';

const OTHER = 'other';
const DAY_LENGTH = 'YYYY-MM-DD'.length;
/** The day of a wall clock's `YYYY-MM-DDTHH:mm`. */
const dayOf = (wall: string): string => wall.slice(0, DAY_LENGTH);
const WRONG = {
  missing: 'projects.itemReminders.wrong.missing',
  past: 'projects.itemReminders.wrong.past',
  far: 'projects.itemReminders.wrong.far',
} as const;

/** Not set; why is said in the window already. */
class NotSet extends Error {}

const Choice = ({
  group,
  value,
  chosen,
  words,
  at,
  onChoose,
}: {
  readonly group: string;
  readonly value: string;
  readonly chosen: boolean;
  readonly words: string;
  /** The moment it comes to, in words. */
  readonly at: string | null;
  readonly onChoose: (value: string) => void;
}): React.JSX.Element => (
  <label
    className={cn(
      'flex min-h-control cursor-pointer items-center gap-3 rounded-md px-3 py-1 text-control transition-colors duration-hover ease-standard max-phone:min-h-touch',
      chosen ? 'bg-accent-soft' : 'hover:bg-table-hover',
    )}
  >
    {/* The shared radio stands 4 px down, for a line of text beside it: here it is centred. */}
    <span className="-mt-1 inline-flex">
      <Radio
        name={group}
        value={value}
        checked={chosen}
        onChange={() => {
          onChoose(value);
        }}
      />
    </span>
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
      <span className="text-ink">{words}</span>
      {at === null ? null : <span className="text-ink-secondary tabular-nums">{at}</span>}
    </span>
  </label>
);

/** A day and a time of one's own, on the person's clock. */
interface OwnTime {
  readonly day: string;
  readonly time: string;
}
type Wrong = keyof typeof WRONG;

const OwnTimeFields = ({
  id,
  value,
  bounds,
  wrong,
  onChange,
}: {
  readonly id: string;
  readonly value: OwnTime;
  readonly bounds: { readonly min: string; readonly max: string };
  readonly wrong: Wrong | null;
  readonly onChange: (value: OwnTime) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const wrongId = `${id}-wrong`;
  return (
    // On a phone under the choices' own edge, the time as narrow as it is: the day is read whole in the narrowest window.
    <div className="mt-1 flex flex-wrap gap-x-3 pl-7 max-phone:pl-0">
      <div className="min-w-0 flex-1">
        <label htmlFor={`${id}-day`} className={cn(fieldLabelClasses, 'mt-1')}>
          {t('projects.itemReminders.day')}
        </label>
        <DayField
          id={`${id}-day`}
          label={t('projects.itemReminders.day')}
          value={value.day === '' ? null : value.day}
          min={dayOf(bounds.min)}
          max={dayOf(bounds.max)}
          invalid={wrong !== null}
          describedBy={wrong === null ? undefined : wrongId}
          onChange={(day) => {
            onChange({ ...value, day: day ?? '' });
          }}
        />
      </div>
      <div className="flex-1 max-phone:w-28 max-phone:flex-none">
        <label htmlFor={`${id}-time`} className={cn(fieldLabelClasses, 'mt-1')}>
          {t('projects.itemReminders.time')}
        </label>
        <WorkInput
          id={`${id}-time`}
          type="time"
          value={value.time}
          invalid={wrong !== null}
          aria-describedby={wrong === null ? undefined : wrongId}
          className="tabular-nums"
          onChange={(event) => {
            onChange({ ...value, time: event.target.value });
          }}
        />
      </div>
      {wrong === null ? null : (
        <div className="w-full">
          <FieldError id={wrongId}>{t(WRONG[wrong])}</FieldError>
        </div>
      )}
    </div>
  );
};

interface ChosenMoment {
  readonly choices: Choices;
  /** When those before the due date come, on the workspace's clocks. */
  readonly workspace: Formatters;
  readonly chosen: string;
  readonly choose: (value: string) => void;
  readonly own: OwnTime;
  readonly setOwn: (value: OwnTime) => void;
  /** Why the person's own time will not do, once it was tried. */
  readonly wrong: Wrong | null;
  /** What to ask for as Set is pressed; null where nothing may be, which is said from then on. */
  readonly ask: () => When | null;
}

const useChosenMoment = (
  item: RemindedItem,
  set: readonly ItemReminder[],
  now: Date,
): ChosenMoment => {
  const { format } = useI18n();
  const { zone, format: workspace } = useWorkspaceDays();
  const choices = choicesFor(item, set, now, { person: format, workspace: zone });
  const offered = [...choices.mornings, ...choices.byDue];
  const [picked, setPicked] = useState<string | null>(null);
  const [own, setOwn] = useState<OwnTime>(() => {
    const morning = format.inputValue(morningsAhead(now, format)[0]?.at ?? now);
    return { day: dayOf(morning), time: morning.slice(DAY_LENGTH + 1) };
  });
  const [wrong, setWrong] = useState<Wrong | null>(null);
  // One that is offered no longer (its moment passed, it was set on another device) gives way to the first that is.
  const choice =
    picked === OTHER ? undefined : (offered.find(({ id }) => id === picked) ?? offered[0]);
  return {
    choices,
    workspace,
    chosen: choice?.id ?? OTHER,
    choose: (value): void => {
      setPicked(value);
      setWrong(null);
    },
    own,
    setOwn: (value): void => {
      setOwn(value);
      setWrong(null);
    },
    wrong,
    ask: (): When | null => {
      if (choice !== undefined) return choice.when;
      // By the clock of the press: the window may have stood open for long.
      const typed = validateReminder(`${own.day}T${own.time}`, systemClock.now(), format);
      if (typed.ok) return { remindAt: typed.at };
      setWrong(typed.reason);
      return null;
    },
  };
};

const ChoiceList = ({
  group,
  moment: { choices, chosen, choose },
  saying,
}: {
  readonly group: string;
  readonly moment: ChosenMoment;
  readonly saying: Saying;
}): React.JSX.Element => {
  const { t } = saying;
  const rows = [
    ...choices.mornings.map(({ id, morning, at }) => ({
      id,
      at,
      words: t(`projects.itemReminders.${morning}`),
    })),
    ...choices.byDue.map(({ id, daysBefore, at }) => ({
      id,
      at,
      words: daysBeforeWords(t, daysBefore),
    })),
    { id: OTHER, at: null, words: t('projects.itemReminders.other') },
  ];
  return (
    <div className="-mx-3 flex flex-col gap-0-5">
      {rows.map(({ id, at, words }) => (
        <Choice
          key={id}
          group={group}
          value={id}
          chosen={chosen === id}
          words={words}
          at={at === null ? null : dateWords(saying, at)}
          onChoose={choose}
        />
      ))}
    </div>
  );
};

/** Sets what was asked for: says when it comes, or keeps why it was refused. */
const useSetOne = (
  item: RemindedItem,
  saying: Saying,
): {
  readonly refusal: string | null;
  readonly clear: () => void;
  readonly setOne: (when: When) => Promise<void>;
} => {
  const { t } = saying;
  const { show } = useWorkToast();
  const writes = useReminderWrites(item.id);
  const [refusal, setRefusal] = useState<string | null>(null);
  return {
    refusal,
    clear: (): void => {
      setRefusal(null);
    },
    setOne: async (when): Promise<void> => {
      setRefusal(null);
      const answer = await writes.set(when);
      if (answer.kind === 'refused') {
        setRefusal(answer.words);
        throw new NotSet(answer.words);
      }
      const { tellsAt } = answer.reminder;
      show({
        glyph: 'reminder',
        message:
          tellsAt === null
            ? t('projects.itemReminders.done.setOnly')
            : t('projects.itemReminders.done.set', {
                // By the clock of the answer: the day may have turned since the window was drawn.
                when: momentWords({ ...saying, now: systemClock.now() }, tellsAt),
              }),
      });
    },
  };
};

export const RemindForm = ({
  item,
  set,
  saying,
  titleRef,
  hold,
  onClose,
  children,
}: {
  readonly item: RemindedItem;
  readonly set: readonly ItemReminder[];
  readonly saying: Saying;
  readonly titleRef: React.Ref<HTMLHeadingElement>;
  /** Whether the window stays as it is, whatever is read meanwhile. */
  readonly hold: (holding: boolean) => void;
  readonly onClose: () => void;
  /** What stands over the form: the reminders there are. */
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { t, format, now } = saying;
  const cycle = useActionCycle();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const moment = useChosenMoment(item, set, now);
  const { refusal, clear, setOne } = useSetOne(item, saying);

  useEffect(() => {
    // What the window was read under is gone, and the focus with it: Enter sets what is chosen.
    form.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
  }, []);

  const submit = (): void => {
    const when = moment.ask();
    if (when !== null) {
      cycle.press(async () => {
        hold(true);
        try {
          await setOne(when);
        } catch (refused) {
          hold(false);
          throw refused;
        }
      }, onClose);
      return;
    }
    requestAnimationFrame(() => {
      form.current?.querySelector<HTMLElement>('input[type="time"]')?.focus();
    });
  };

  return (
    <WorkDialogParts
      titleRef={titleRef}
      title={t('projects.itemReminders.title')}
      description={item.title}
      footer={
        <>
          <WorkButton height="primary" phone="touch" onClick={onClose}>
            {t('common.cancel')}
          </WorkButton>
          <ActionButton
            type="submit"
            form={id}
            height="primary"
            phone="touch"
            cycle={cycle}
            labels={saveLabels(t)}
            toastSaysDone
          >
            {t('projects.itemReminders.set')}
          </ActionButton>
        </>
      }
    >
      {children}
      <form
        ref={form}
        id={id}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <fieldset aria-describedby={`${id}-about`} className="mt-4 min-w-0">
          <legend className="mb-2 text-control font-medium text-ink">
            {t(set.length === 0 ? 'projects.itemReminders.when' : 'projects.itemReminders.another')}
          </legend>
          <ChoiceList
            group={`${id}-choice`}
            moment={{
              ...moment,
              choose: (value): void => {
                moment.choose(value);
                clear();
              },
            }}
            saying={saying}
          />
          {moment.chosen === OTHER ? (
            <OwnTimeFields
              id={id}
              value={moment.own}
              bounds={reminderBounds(now, format)}
              wrong={moment.wrong}
              onChange={moment.setOwn}
            />
          ) : null}
        </fieldset>
        <p id={`${id}-about`} className="m-0 mt-4 text-control text-ink-secondary">
          {[
            t('projects.itemReminders.notTold'),
            moment.choices.byDue.length === 0 ? null : t('projects.itemReminders.follows'),
            workspaceClockWords(saying, moment.workspace, [
              ...moment.choices.byDue.map(({ at }) => at),
              ...momentsByDue(set),
            ]),
          ]
            .filter((words) => words !== null)
            .join(' ')}
        </p>
        {refusal === null ? null : (
          <div ref={intoSight}>
            <FieldError>{refusal}</FieldError>
          </div>
        )}
      </form>
    </WorkDialogParts>
  );
};
