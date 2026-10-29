import type { IncomingMessage, ServerResponse } from 'http';
import { handleSyncResults, sendJson } from '../_engine.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metodo non consentito' });
    return;
  }
  await handleSyncResults(req, res);
}
