/**
 * The workspace's day (D-375, amended 2026-12-04): Projects puts every moment on the day it was in the workspace's zone — a
 * recorded line, a finish and its days late, today itself — so a screen, the API's log and the exports never disagree about a
 * day. The zone is the one the server resolved and sent with the session's workspace (`effectiveTimeZone`: the setting, else
 * UTC); this never works out one of its own, from the viewer or the browser, so two viewers read one day (r5 O1). The day is
 * put by the server's own `dayInZone`.
 */
import { dayInZone, zoneOfDays } from '@purlay/types';
import { useMemo } from 'react';
import { createFormatters, type Formatters } from '../../i18n/format';
import { useI18n } from '../../i18n/i18n-provider';
import { useSessionIfAny } from '../session/session';
import { useWorkspaceIfAny } from '../shell/workspace';
import type { DayOfInstant } from './health-words';

export interface WorkspaceDays {
  /** The zone the days are read in, by its IANA name: what the server is told a week or a finish is put on its day in. */
  readonly zone: string;
  /** The day an instant falls on there. */
  readonly dayOf: DayOfInstant;
  /** The formatters of the language read in that zone: a line's clock time, a day's first instant. */
  readonly format: Formatters;
}

/** The zone the workspace's days are in, as the session says the server resolved it; UTC where it says nothing. */
const useWorkspaceZone = (): string => {
  const scope = useWorkspaceIfAny();
  const session = useSessionIfAny();
  const resolved = session?.memberships.find(
    (membership) => membership.workspace.id === scope?.workspace.id,
  )?.effectiveTimeZone;
  // A zone the server knows and this browser cannot format in is UTC here too, rather than a day that cannot be drawn.
  return zoneOfDays(resolved);
};

export const useWorkspaceDays = (): WorkspaceDays => {
  const { locale, format } = useI18n();
  const zone = useWorkspaceZone();
  return useMemo(
    () => ({
      zone,
      dayOf: (instant: string): string => dayInZone(zone, instant),
      format: zone === format.zone ? format : createFormatters(locale, zone),
    }),
    [zone, locale, format],
  );
};
