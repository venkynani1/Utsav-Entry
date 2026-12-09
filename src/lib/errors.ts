export type UeCode =
  | 'INVALID_INPUT' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'CSRF' | 'RATE_LIMITED' | 'NOT_FOUND'
  | 'CLOSED' | 'CONFLICT' | 'CONFIG' | 'INTERNAL';

const STATUS: Record<UeCode, number> = {
  INVALID_INPUT: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, CSRF: 403, RATE_LIMITED: 429, NOT_FOUND: 404,
  CLOSED: 403, CONFLICT: 409, CONFIG: 500, INTERNAL: 500,
};

export class UeError extends Error {
  readonly code: UeCode;
  readonly status: number;
  readonly meta?: Record<string, unknown>;
  constructor(code: UeCode, message: string, meta?: Record<string, unknown>) {
    super(message);
    this.name = 'UeError';
    this.code = code;
    this.status = STATUS[code];
    this.meta = meta;
  }
}
