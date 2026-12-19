import compression from 'compression';
import { Request, Response } from 'express';

export const shouldCompressApiResponse = (req: Request, res: Response): boolean => {
  if (req.headers['x-no-compression'] !== undefined) {
    return false;
  }

  const contentType = String(res.getHeader('Content-Type') ?? '');
  if (contentType.includes('text/event-stream') || contentType.includes('application/octet-stream')) {
    return false;
  }

  if (req.path === '/system/download-file') {
    return false;
  }

  // Never buffer or compress SSE requests (e.g. POST /api/run-prompt with Accept: text/event-stream)
  if (req.accepts('text/event-stream') && !req.accepts('application/json')) {
    return false;
  }

  return compression.filter(req, res);
};

export const createApiCompressionMiddleware = () =>
  compression({
    filter: shouldCompressApiResponse,
  });
