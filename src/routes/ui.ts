import { extname, resolve, sep } from "node:path";
import { CORS_HEADERS, text } from "../core/http";

const MIME_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

export async function handleUiRequest(pathname: string, uiDir: string): Promise<Response | null> {
  if (pathname === "/") return Response.redirect("/ui", 302);
  if (pathname !== "/ui" && !pathname.startsWith("/ui/")) return null;

  const relPath = pathname === "/ui" || pathname === "/ui/" ? "index.html" : pathname.slice("/ui/".length);
  const root = resolve(uiDir);
  const target = resolve(root, relPath);

  if (target !== root && !target.startsWith(root + sep)) {
    return text("Forbidden", 403);
  }

  const file = Bun.file(target);
  if (!(await file.exists())) return text("Not Found", 404);

  const contentType = MIME_TYPES[extname(target).toLowerCase()] ?? "application/octet-stream";
  return new Response(file, {
    headers: {
      ...CORS_HEADERS,
      "Content-Type": contentType,
    },
  });
}
