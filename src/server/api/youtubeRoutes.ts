import { Router } from 'express';
import { isKnownSource, probeSource } from '../services/sources';

export function buildYoutubeRouter(): Router {
  const router = Router();

  router.get('/probe', async (req, res) => {
    const youtubeUrl = typeof req.query.url === 'string' ? req.query.url : undefined;
    if (!youtubeUrl) {
      res.status(400).json({ error: 'query param "url" is required' });
      return;
    }
    if (/^(file|camera):/.test(youtubeUrl) && !isKnownSource(youtubeUrl)) {
      res.status(400).json({ error: 'this source is not in GET /api/sources' });
      return;
    }
    try {
      const probe = await probeSource(youtubeUrl);
      res.json(probe);
    } catch (error) {
      res.status(502).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  return router;
}
