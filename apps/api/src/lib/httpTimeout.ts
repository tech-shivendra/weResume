/**
 * Wraps the global `fetch` implementation with an upper-bound abort timeout so
 * stalled upstream API or database HTTP calls fail fast instead of pinning
 * request concurrency slots.
 */
export function createTimeoutFetch(timeoutMs = 15_000): typeof fetch {
  return (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
    return fetch(input, { ...init, signal });
  };
}
