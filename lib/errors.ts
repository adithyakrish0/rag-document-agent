/** Errors that are safe to show to a user, with an HTTP status. */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 400, code = 'bad_request') {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Something went wrong.';
}

export function toUserMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  const message = errorMessage(error);
  if (/fetch failed|ENOTFOUND|ECONNREFUSED/i.test(message)) {
    return 'Could not reach an upstream service. Check your network and API keys.';
  }
  return 'Something went wrong while processing your request. Please try again.';
}
