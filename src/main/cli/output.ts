export interface CliJsonSuccess<T = unknown> {
  ok: true;
  data: T;
}

export interface CliJsonError<T = unknown> {
  ok: false;
  error: string;
  data?: T;
}

export function formatJsonOk<T>(data: T): string {
  const payload: CliJsonSuccess<T> = { ok: true, data };
  return JSON.stringify(payload, null, 2) + '\n';
}

export function formatJsonError<T = unknown>(error: string, data?: T): string {
  const payload: CliJsonError<T> =
    data !== undefined ? { ok: false, error, data } : { ok: false, error };
  return JSON.stringify(payload, null, 2) + '\n';
}

export function writeJsonOk<T>(data: T): void {
  process.stdout.write(formatJsonOk(data));
}

export function writeJsonError<T = unknown>(error: string, data?: T): void {
  process.stdout.write(formatJsonError(error, data));
}
