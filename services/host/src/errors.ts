/** An error answered as { error: { code, message, detail } }. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly detail?: Record<string, unknown>,
    readonly headers?: Record<string, string>,
    /** Fields of the error object besides code, message and detail (a permission request's permissions). */
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const unauthenticated = (message = "sign in first") => new HttpError(401, "E_UNAUTHENTICATED", message);
export const forbidden = (message = "not allowed", detail?: Record<string, unknown>) => new HttpError(403, "E_FORBIDDEN", message, detail);
export const notFound = (message = "not found") => new HttpError(404, "E_NOT_FOUND", message);
export const conflict = (message: string, detail?: Record<string, unknown>) => new HttpError(409, "E_CONFLICT", message, detail);
export const invalid = (message: string, issues?: { path: string; message: string }[]) => new HttpError(400, "E_INVALID", message, issues ? { issues } : undefined);

export function errorResponse(e: HttpError, requestId?: string): Response {
  const body = { error: { code: e.code, message: e.message, ...(e.extra ?? {}), ...(e.detail ? { detail: e.detail } : {}), ...(requestId ? { requestId } : {}) } };
  return Response.json(body, { status: e.status, headers: e.headers ?? {} });
}
