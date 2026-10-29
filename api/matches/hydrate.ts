import type { IncomingMessage, ServerResponse } from 'http';
import { handleHydrateMatches, sendJson } from '../_engine.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metodo non consentito' });
    return;
  }
  await handleHydrateMatches(req, res);
}
