/**
 * A project's health (design §6.5): its order and its word. Its shape and hue are drawn by `parts/pill` and `parts/health-pill`;
 * the health itself is the server's, from `project-overview`.
 */
import type { ProjectOverview } from '@purlay/types';

export type Health = ProjectOverview['rows'][number]['health'];

/** The order the overview groups by: what needs the meeting first. */
export const HEALTHS: readonly Health[] = ['late', 'at_risk', 'on_track', 'done'];

export const HEALTH_WORD = {
  late: 'projects.health.late',
  at_risk: 'projects.health.atRisk',
  on_track: 'projects.health.onTrack',
  done: 'projects.health.done',
} as const satisfies Readonly<Record<Health, string>>;
