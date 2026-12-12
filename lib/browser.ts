export class RequestError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export async function weddingRequest<T>(action: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/wedding/' + action, {
    cache: 'no-store',
    signal,
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw new RequestError(data.code ?? 'unavailable');
  return data as T;
}

export function errorCode(error: unknown) {
  return error instanceof RequestError ? error.code : 'unavailable';
}
