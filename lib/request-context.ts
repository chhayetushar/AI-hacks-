import { AsyncLocalStorage } from "node:async_hooks";
import { logger, registerRequestIdResolver } from "@/lib/logger";

export const REQUEST_ID_HEADER = "x-request-id";
const SAFE_REQUEST_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export interface RequestContextStore {
  requestId: string;
  method?: string;
  path?: string;
}

const requestStorage = new AsyncLocalStorage<RequestContextStore>();

registerRequestIdResolver(() => requestStorage.getStore()?.requestId);

export function getRequestId(): string | undefined {
  return requestStorage.getStore()?.requestId;
}

export function resolveRequestId(headers?: Headers | null): string {
  const incoming = headers?.get(REQUEST_ID_HEADER)?.trim();
  if (incoming && SAFE_REQUEST_ID_RE.test(incoming)) {
    return incoming;
  }
  return globalThis.crypto.randomUUID();
}

export function runWithRequestContext<T>(
  ctx: RequestContextStore,
  fn: () => Promise<T>
): Promise<T> {
  return requestStorage.run(ctx, fn);
}

/**
 * Wrap Next.js Route Handlers so every API request has an AsyncLocalStorage requestId,
 * returns an x-request-id header, and logs completion cleanly without exposing secrets.
 */
export function withApiContext<
  TArgs extends unknown[],
  TResponse extends Response,
>(handler: (...args: TArgs) => Promise<TResponse>) {
  return async (
    ...args: TArgs extends [] ? [request?: Request, ...rest: unknown[]] : TArgs
  ): Promise<TResponse> => {
    const request = args[0] instanceof Request ? args[0] : undefined;
    const requestId = resolveRequestId(request?.headers);
    const urlPath = (() => {
      if (!request) return "/api";
      try {
        return new URL(request.url).pathname;
      } catch {
        return "/api";
      }
    })();
    const method = request?.method ?? "GET";
    const startedAt = Date.now();

    return requestStorage.run({ requestId, method, path: urlPath }, async () => {
      const response = await handler(...(args as unknown as TArgs));
      if (!response.headers.has(REQUEST_ID_HEADER)) {
        response.headers.set(REQUEST_ID_HEADER, requestId);
      }
      logger.info("api.request", {
        method,
        path: urlPath,
        status: response.status,
        durationMs: Date.now() - startedAt,
      });
      return response;
    });
  };
}
