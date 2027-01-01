import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

const digest = (text: string): Buffer => createHash('sha256').update(text).digest();

/** Asks for `Authorization: Bearer <key>` in front of the REST API. `Bearer` and not `Basic`: with
 * `Basic` the browser opens its own window for a password on top of the demo page. */
export function requireApiKey(key: string | undefined): RequestHandler {
  if (!key) return (_req, _res, next) => next();
  const expected = digest(key);
  return (req, res, next) => {
    const given = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? '')?.[1];
    if (given !== undefined && timingSafeEqual(digest(given), expected)) {
      next();
      return;
    }
    res.set('WWW-Authenticate', 'Bearer').status(401).json({ error: 'the REST API needs the access key of this server (RTSP_WS_API_KEY)' });
  };
}
