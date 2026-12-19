import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApiCompressionMiddleware } from '../api-compression';

import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

let server: Server;
let base: string;
const largePayload = {
  items: Array.from({ length: 200 }, (_, index) => ({
    id: `model-${index}`,
    description: 'A repeated payload body to verify HTTP gzip compression on API routes.',
  })),
};

beforeAll(async () => {
  const app = express();
  app.use('/api', createApiCompressionMiddleware());

  app.get('/api/models', (_req, res) => {
    res.status(200).json(largePayload);
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.post('/api/run-prompt', (_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    res.write(`event: response-chunk\ndata: ${JSON.stringify({ chunk: 'x'.repeat(2048) })}\n\n`);
    res.end();
  });

  app.post('/api/system/download-file', (_req, res) => {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.status(200).send(Buffer.alloc(4096, 65));
  });

  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
});

describe('API compression middleware', () => {
  it('compresses large JSON API responses when Accept-Encoding includes gzip', async () => {
    const response = await fetch(`${base}/api/models`, {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(response.headers.get('content-encoding')).toBe('gzip');
    expect(response.headers.get('vary')).toContain('Accept-Encoding');
    expect(await response.json()).toEqual(largePayload);
  });

  it('skips compression when x-no-compression header is present', async () => {
    const response = await fetch(`${base}/api/models`, {
      headers: { 'Accept-Encoding': 'gzip', 'x-no-compression': '1' },
    });
    expect(response.headers.get('content-encoding')).toBeNull();
    expect(await response.json()).toEqual(largePayload);
  });

  it('does not compress tiny JSON responses below the default threshold', async () => {
    const response = await fetch(`${base}/api/health`, {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(response.headers.get('content-encoding')).toBeNull();
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('does not compress SSE responses', async () => {
    const response = await fetch(`${base}/api/run-prompt`, {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream',
        'Accept-Encoding': 'gzip',
      },
    });
    expect(response.headers.get('content-encoding')).toBeNull();
    expect(await response.text()).toContain('event: response-chunk');
  });

  it('does not compress binary file downloads', async () => {
    const response = await fetch(`${base}/api/system/download-file`, {
      method: 'POST',
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(response.headers.get('content-encoding')).toBeNull();
    expect((await response.arrayBuffer()).byteLength).toBe(4096);
  });
});
