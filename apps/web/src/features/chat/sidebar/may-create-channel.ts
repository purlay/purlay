import { useWorkspace } from '../../shell/workspace';

/**
 * Whether the person may make a channel: every member may, and a guest, who sees only the channels they were added to, is
 * refused by the server. Whatever offers New channel asks here, so that no door to it is left open to a guest.
 */
export const useMayCreateChannel = (): boolean => useWorkspace().access.kind !== 'guest';
