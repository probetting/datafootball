export interface FetchApiOptions {
  maxRetries?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Safely fetches JSON from `/api/*` endpoints.
 * Handles reverse-proxy warmup HTML pages (e.g. HTTP 200 `<!doctype html>` while
 * the server is starting) and transient 502/503/504 gateway responses with
 * automatic progressive retries instead of throwing `Unexpected token '<'`.
 */
export async function fetchApiJson<T>(
  url: string,
  init?: RequestInit,
  options?: FetchApiOptions
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 4;
  const retryDelaysMs = [700, 1400, 2400, 3600];

  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  let lastError: Error = new Error('Risposta API non disponibile.');

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers,
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const rawText = await res.text();
      const trimmed = rawText.trimStart();
      const looksLikeHtml =
        trimmed.startsWith('<') || contentType.includes('text/html');

      if (!res.ok) {
        let serverMsg = `Errore HTTP ${res.status}`;
        if (!looksLikeHtml && trimmed.startsWith('{')) {
          try {
            const parsedErr = JSON.parse(trimmed) as { error?: string };
            if (parsedErr.error) {
              serverMsg = parsedErr.error;
            }
          } catch {
            // Keep default status message
          }
        }
        lastError = new Error(serverMsg);

        // Retry on 5xx or HTML gateway pages (502/503/504)
        const isRetryableStatus = res.status >= 500 || res.status === 429;
        if ((isRetryableStatus || looksLikeHtml) && attempt < maxRetries) {
          await sleep(retryDelaysMs[Math.min(attempt, retryDelaysMs.length - 1)]);
          continue;
        }
        throw lastError;
      }

      if (looksLikeHtml || !trimmed) {
        // Proxy returned an HTML warmup or SPA fallback page with HTTP 200
        lastError = new Error(
          'Il server API si sta avviando o non ha restituito dati JSON validi.'
        );
        if (attempt < maxRetries) {
          await sleep(retryDelaysMs[Math.min(attempt, retryDelaysMs.length - 1)]);
          continue;
        }
        throw lastError;
      }

      try {
        return JSON.parse(trimmed) as T;
      } catch {
        lastError = new Error('Formato risposta API non valido.');
        if (attempt < maxRetries) {
          await sleep(retryDelaysMs[Math.min(attempt, retryDelaysMs.length - 1)]);
          continue;
        }
        throw lastError;
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries) {
        await sleep(retryDelaysMs[Math.min(attempt, retryDelaysMs.length - 1)]);
        continue;
      }
    }
  }

  throw lastError;
}
