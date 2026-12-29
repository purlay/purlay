/**
 * What the profile's form holds (D-131, D-330) and what of it a save sends. Words begun and left are there again (D-520): the
 * title, the time zone, the status line and when it clears.
 *
 * The status line is its words, an emoji and an end, and goes together whenever one of them is changed.
 */
import type { Profile, UpdateProfileRequest } from '@purlay/types';
import { begunForm } from '../../../data/use-begun-form';
import { statusLineAt } from '../../../lib/status-line';
import { statusEnd, type StatusClear } from './status-clears';

/** When the line clears itself; `keep` is the end it already has. */
export type ClearChoice = StatusClear | 'keep';

export interface ProfileFields {
  readonly title: string;
  readonly timeZone: string;
  readonly status: string;
  readonly statusEmoji: string;
  readonly clear: ClearChoice;
}

export const PROFILE_FIELDS = [
  'title',
  'timeZone',
  'status',
  'statusEmoji',
  'clear',
] as const satisfies readonly (keyof ProfileFields)[];

const LINE = ['status', 'statusEmoji', 'clear'] as const;

export const EDIT_PROFILE = begunForm<ProfileFields>(PROFILE_FIELDS);

/** The profile as the form shows it at `minute`: a line past its end is no line, whatever was read before. */
export const profileFieldsAt = (profile: Profile, minute: number): ProfileFields => {
  const line = statusLineAt(profile, minute);
  return {
    title: profile.title ?? '',
    timeZone: profile.timeZone ?? '',
    status: line?.words ?? '',
    statusEmoji: line?.emoji ?? '',
    clear: (line?.until ?? null) === null ? 'never' : 'keep',
  };
};

/** What changed under the person's words, but for a line that only ran out: nobody changed that. */
export const changedByOthers = (
  meanwhile: readonly (keyof ProfileFields)[],
  profile: Profile,
  minute: number,
): readonly (keyof ProfileFields)[] => {
  const ranOut = (profile.status ?? null) !== null && statusLineAt(profile, minute) === null;
  return ranOut ? meanwhile.filter((name) => !LINE.some((field) => field === name)) : meanwhile;
};

const orNull = (typed: string): string | null => (typed.trim() === '' ? null : typed.trim());

/** Only what differs from what is saved, the end of the line worked out at `minute`. */
export const profileRequestOf = (
  values: ProfileFields,
  saved: ProfileFields,
  {
    profile,
    minute,
    zone,
  }: {
    readonly profile: Profile;
    readonly minute: number;
    readonly zone: Parameters<typeof statusEnd>[2];
  },
): UpdateProfileRequest => ({
  ...(orNull(values.title) === orNull(saved.title) ? {} : { title: orNull(values.title) }),
  ...(orNull(values.timeZone) === orNull(saved.timeZone)
    ? {}
    : { timeZone: orNull(values.timeZone) }),
  ...(LINE.every((name) => values[name].trim() === saved[name])
    ? {}
    : {
        status: orNull(values.status),
        statusEmoji: orNull(values.statusEmoji),
        statusUntil:
          values.clear === 'keep'
            ? (statusLineAt(profile, minute)?.until ?? null)
            : statusEnd(values.clear, new Date(minute), zone),
      }),
});
