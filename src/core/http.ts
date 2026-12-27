import type { ApiErrorCode } from "./contracts";
import { errorPayload } from "./errors";

export const CORS_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
};

export function json(payload: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

export function apiError(code: ApiErrorCode, status: number, path = "/api/v2", extraHeaders: Record<string, string> = {}): Response {
  return json(errorPayload(code, path), status, extraHeaders);
}

export function text(body: string, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
      ...extraHeaders,
    },
  });
}

export function noContent(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function parseJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

export function extractBearerToken(request: Request): string | null {
  const raw = request.headers.get("authorization");
  if (!raw || !raw.startsWith("Bearer ")) return null;
  const token = raw.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function requireBearerToken(request: Request, path = "/api/v2"): { token: string } | { response: Response } {
  const token = extractBearerToken(request);
  if (!token) return { response: apiError("AU1", 401, path) };
  return { token };
}

export function isUnlimitedToken(token: string): boolean {
  return token.startsWith("unltd_");
}

export function hasRepeatedParam(url: URL, ...names: string[]): boolean {
  return names.some((name) => url.searchParams.getAll(name).length > 1);
}

/** Reads an optional integer query parameter. Returns `null` if absent, `undefined` if invalid. */
export function parseIntParam(url: URL, name: string, min: number, max = Number.MAX_SAFE_INTEGER): number | null | undefined {
  const raw = url.searchParams.get(name);
  if (raw == null) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value >= min && value <= max ? value : undefined;
}
