/// <reference lib="webworker" />
/**
 * Sandbox helpers shared by the workers that run user code.
 *
 * 1. `lockDownWorkerGlobals` removes network, storage and messaging APIs from
 *    the worker's global scope for its whole lifetime.
 * 2. `SHADOWED_GLOBALS` are passed to `new Function` as parameters set to
 *    `undefined`, so user code that names them directly gets `undefined`.
 */

const BLOCKED_GLOBALS = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "indexedDB",
  "openDatabase",
  "caches",
  "cookieStore",
  "BroadcastChannel",
  "SharedWorker",
  "Notification",
] as const;

export function lockDownWorkerGlobals(scope: DedicatedWorkerGlobalScope): void {
  for (const name of BLOCKED_GLOBALS) {
    try {
      Object.defineProperty(scope, name, {
        value: undefined,
        writable: false,
        configurable: false,
        enumerable: false,
      });
    } catch {
      try {
        (scope as unknown as Record<string, unknown>)[name] = undefined;
      } catch {
        /* ignore */
      }
    }
  }
}

export const SHADOWED_GLOBALS = [
  "window",
  "document",
  "localStorage",
  "sessionStorage",
  "location",
  "history",
  "navigator",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "indexedDB",
  "openDatabase",
  "Worker",
  "SharedWorker",
  "ServiceWorker",
  "Notification",
  "alert",
  "confirm",
  "prompt",
] as const;
