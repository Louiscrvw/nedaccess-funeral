import { AsyncLocalStorage } from 'async_hooks';

type RequestActorStore = { actorUserId: string };

const storage = new AsyncLocalStorage<RequestActorStore>();

/** Bind the authenticated user for the remainder of the request lifecycle. */
export function runWithActorContext<T>(actorUserId: string, fn: () => T): T {
  return storage.run({ actorUserId }, fn);
}

/** Returns the user id for the current HTTP request, when set by auth middleware. */
export function getActorUserId(): string | undefined {
  return storage.getStore()?.actorUserId;
}
