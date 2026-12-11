export interface RouteParams {
  [key: string]: string;
}

export type RouteHandler = (
  request: Request,
  env: import("../types").Env,
  ctx: ExecutionContext,
  params: RouteParams,
) => Promise<Response>;

interface Route {
  method: string;
  regex: RegExp;
  keys: string[];
  handler: RouteHandler;
}

export class Router {
  private routes: Route[] = [];

  add(method: string, path: string, handler: RouteHandler): void {
    const keys: string[] = [];
    const src = path
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (_, k) => {
        keys.push(k);
        return "([^/]+)";
      });
    this.routes.push({ method: method.toUpperCase(), regex: new RegExp("^" + src + "$"), keys, handler });
  }

  match(method: string, pathname: string): { handler: RouteHandler; params: RouteParams } | null {
    for (const r of this.routes) {
      if (r.method !== method.toUpperCase()) continue;
      const m = pathname.match(r.regex);
      if (!m) continue;
      const params: RouteParams = {};
      try {
        r.keys.forEach((k, i) => {
          params[k] = decodeURIComponent(m[i + 1]);
        });
      } catch {
        return null;
      }
      return { handler: r.handler, params };
    }
    return null;
  }
}
