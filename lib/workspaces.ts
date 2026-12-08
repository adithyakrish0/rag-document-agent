import { env } from '@/lib/env';

/**
 * Workspace scoping. The schema already keys every table by `workspace_id`, so
 * isolation is a matter of which workspace a request is allowed to touch:
 *
 *   demo            the shared, read-only demo corpus (visible to everyone)
 *   visitor_<id>    one browser session's uploads, chats and memory
 */
export const DEMO_WORKSPACE = env.workspaceId;

export function visitorWorkspace(sessionId: string): string {
  return `visitor_${sessionId}`;
}

/** What this visitor may read: the demo corpus plus their own workspace. */
export function visibleWorkspaces(sessionId: string): string[] {
  return [DEMO_WORKSPACE, visitorWorkspace(sessionId)];
}
