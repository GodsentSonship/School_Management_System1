declare module 'cloudflare:node' {
  export function httpServerHandler(
    options: { port: number } | unknown
  ): {
    fetch(request: Request, env: unknown, ctx: unknown): Promise<Response>;
  };
}
