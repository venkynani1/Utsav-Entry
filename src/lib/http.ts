import { NextResponse, type NextRequest } from 'next/server';
import { ZodError, type ZodType } from 'zod';
import { UeError } from './errors';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' };

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

export function fileResponse(body: Uint8Array | Buffer, filename: string, type: string): NextResponse {
  return new NextResponse(new Uint8Array(body), {
    headers: { ...NO_STORE, 'Content-Type': type, 'Content-Disposition': `attachment; filename="${filename}"` },
  });
}

/** Vercel sets x-real-ip / x-forwarded-for to the real client address. */
export function clientIp(req: NextRequest): string {
  return (req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0] ?? 'unknown').trim().slice(0, 64);
}

/** CSRF defence for cookie-authenticated requests: every non-GET must come from our own origin. */
export function assertSameOrigin(req: NextRequest): void {
  if (req.method === 'GET' || req.method === 'HEAD') return;
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!origin || !host) throw new UeError('CSRF', 'Missing origin');
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new UeError('CSRF', 'Invalid origin');
  }
  if (originHost !== host) throw new UeError('CSRF', 'Cross-origin request rejected');
}

export async function body<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  const text = await req.text();
  if (text.length > 10_000) throw new UeError('INVALID_INPUT', 'Request too large');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new UeError('INVALID_INPUT', 'Request body must be JSON');
  }
  return schema.parse(raw);
}

type Handler<C> = (req: NextRequest, ctx: C) => Promise<Response>;

/** Uniform error handling: known errors become JSON with the right status; anything else is a 500 with no internals. */
export function route<C>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      assertSameOrigin(req);
      return await fn(req, ctx);
    } catch (e) {
      if (e instanceof ZodError) {
        return json({ error: { code: 'INVALID_INPUT', message: e.issues[0]?.message ?? 'Invalid input' } }, 400);
      }
      if (e instanceof UeError) {
        const res = json({ error: { code: e.code, message: e.status >= 500 ? 'Server error, please retry' : e.message } }, e.status);
        if (e.code === 'RATE_LIMITED' && e.meta?.retryAfter) res.headers.set('Retry-After', String(e.meta.retryAfter));
        if (e.status >= 500) console.error('[ue]', e.code, e.message);
        return res;
      }
      console.error('[ue] unhandled', e instanceof Error ? e.message : e);
      return json({ error: { code: 'INTERNAL', message: 'Server error, please retry' } }, 500);
    }
  };
}
