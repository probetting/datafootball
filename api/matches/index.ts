import type { IncomingMessage, ServerResponse } from 'http';
import { handleGetMatches, sendJson } from '../_engine.js';

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Metodo non consentito' });
    return;
  }
  await handleGetMatches(req, res);
}
