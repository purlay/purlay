import type { Channel } from '@purlay/types';
import { useWorkspace } from '../../shell/workspace';

/**
 * Whether this person brings people into the channel: a full member who is in it (D-104), never a guest, whom the server
 * refuses; a direct message stays between its two people.
 */
export const useMayAddPeople = (channel: Channel): boolean => {
  const { access } = useWorkspace();
  return channel.type !== 'direct_message' && channel.state !== null && access.kind !== 'guest';
};
