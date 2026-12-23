import type { MizarErrorCode } from './types.ts';

export class MizarError extends Error {
  readonly code: MizarErrorCode;
  readonly operation?: string;
  readonly cause?: unknown;
  constructor(code: MizarErrorCode, message: string, options: { operation?: string; cause?: unknown } = {}) {
    super(message);
    this.name = 'MizarError';
    this.code = code;
    this.operation = options.operation;
    this.cause = options.cause;
  }
}

export function normalizeMizarError(error: unknown, code: MizarErrorCode, operation: string): MizarError {
  if (error instanceof MizarError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new MizarError(code, message || `${operation} failed`, { operation, cause: error });
}
