/** A module's current live subscription authority, enforced before any payload is written. */
import type { ServerFrame } from '@purlay/types';
import type { Executor } from '@purlay/db';
import type { Clock } from '../clock';
import type { readonlyWorkspaceAccess } from '../tenancy';

export interface ChannelDeliveryScope {
  /** Stable for the same server-authorized grant; an unchanged resubscription keeps pending frames. */
  readonly key: string;
  readonly expiresAt: number | null;
  /** A missed membership change may have replaced this deadline; a positive check only requests reauthorization. */
  readonly expiry?: {
    readonly workspaceId: string;
    readonly recheck: (signal: AbortSignal) => Promise<boolean>;
  };
}

/** Optional on older transports; guarded channel subscriptions are refused when this gate is absent. */
export interface ChannelDeliveryGate {
  readonly restrictChannel?: (
    socketId: string,
    channelId: string,
    scope: ChannelDeliveryScope,
  ) => void;
  readonly releaseChannels?: (socketId: string, channelIds: readonly string[]) => void;
}

/** Origin captured from native session resolution, never from a client frame. */
export interface CompanyDeliveryIdentity {
  readonly sessionId: string;
  readonly userId: string;
  readonly workspaceId: string;
}

export type CompanyFrameProjector = (
  identity: CompanyDeliveryIdentity,
  frame: ServerFrame,
  signal: AbortSignal,
) => Promise<ServerFrame | undefined>;

/**
 * What a socket is written of a frame. `channelScope` is what it subscribed to the frame's channel under: whether that still
 * stands is part of the answer. The check never changes a workspace's proof or activity, and a failure of it is not an answer:
 * the socket is closed to read again.
 */
export type WorkspaceFrameProjector = (
  identity: {
    readonly sessionId: string;
    readonly userId: string;
    readonly companyWorkspaceId?: string;
  },
  subscribedChannelIds: readonly string[],
  frame: ServerFrame,
  signal: AbortSignal,
  channelScope?: ChannelDeliveryScope,
) => Promise<
  | { readonly frame: ServerFrame | undefined }
  | { readonly restart: ServerFrame }
  /** The channel is no longer theirs, or is under another access than the one they subscribed with. */
  | { readonly subscription: 'revoked' | 'changed' }
  | {
      readonly workspaceId: string;
      readonly channelIds: readonly string[];
    }
>;

/** What the module that owns channel content checks each live frame by before a socket writes it (`realtime/hub.ts`). */
interface FrameProjectors {
  readonly companyFrame: CompanyFrameProjector;
  readonly workspaceFrame: WorkspaceFrameProjector;
}

/** Makes a node's projectors once, for its socket hub (D-352). */
export type FrameProjection = (source: {
  readonly database: Executor;
  readonly clock: Clock;
  /** How long a session lives, read as each frame is checked. */
  readonly lifetime: Parameters<typeof readonlyWorkspaceAccess>[2];
}) => FrameProjectors;
