/**
 * The client that the MCP tools use. The tools call the same /api routes as the browser, so each
 * rule of the app (the checks, the credits, the workspace of the user) stays in one place: the
 * routes. This client sends each call to this server, with the headers that the server layer
 * gives it (src/server/internalAccess.ts).
 *
 * The answers are typed with the response types that the routes export. This server builds them,
 * so the client does not check them again.
 */

/** A route answered with an error. The message is the error text of the route. */
export class EdosApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The error code of the route, for example "insufficient_credits", or null. */
    readonly code: string | null,
  ) {
    super(message);
    this.name = "EdosApiError";
  }
}

/** A file from /storage, such as the image of a slide, as base64. */
export interface StoredFile {
  data: string;
  mimeType: string;
  bytes: number;
}

export interface EdosApi {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  put<T>(path: string, body: unknown): Promise<T>;
  /** Reads a file of the workspace, at a path such as "/storage/runs/1/style-v1/slide-01.png". */
  file(path: string): Promise<StoredFile>;
}

export interface EdosApiOptions {
  /** The address of this server, for example http://127.0.0.1:3000. */
  baseUrl: string;
  /** The headers that name the user to the routes. */
  headers: Record<string, string>;
}

async function errorOf(res: Response): Promise<EdosApiError> {
  const text = await res.text();
  let message = `${res.status} ${res.statusText}`;
  let code: string | null = null;
  try {
    const body = JSON.parse(text) as { error?: unknown; code?: unknown };
    if (typeof body.error === "string") message = body.error;
    if (typeof body.code === "string") code = body.code;
  } catch {
    // A body that is not JSON has no error text. The message keeps the status.
  }
  return new EdosApiError(message, res.status, code);
}

export function createEdosApi(options: EdosApiOptions): EdosApi {
  async function send(method: string, path: string, body?: unknown): Promise<Response> {
    const hasBody = body !== undefined;
    const res = await fetch(`${options.baseUrl}${path}`, {
      method,
      headers: hasBody ? { ...options.headers, "content-type": "application/json" } : options.headers,
      body: hasBody ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw await errorOf(res);
    return res;
  }

  async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await send(method, path, body);
    return (await res.json()) as T;
  }

  return {
    get: (path) => json("GET", path),
    post: (path, body = {}) => json("POST", path, body),
    put: (path, body) => json("PUT", path, body),
    async file(path) {
      const res = await send("GET", path);
      const bytes = Buffer.from(await res.arrayBuffer());
      return {
        data: bytes.toString("base64"),
        mimeType: res.headers.get("content-type")?.split(";")[0]?.trim() || "application/octet-stream",
        bytes: bytes.byteLength,
      };
    },
  };
}
