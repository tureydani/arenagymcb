import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';

describe('proxy: /api/cron/vencimientos', () => {
  it('allows GET /api/cron/vencimientos without a personal/cliente token (Vercel Cron no manda uno)', async () => {
    const req = new NextRequest('http://localhost/api/cron/vencimientos', {
      method: 'GET',
      headers: { authorization: 'Bearer un-secreto-de-cron' },
    });
    const res = await proxy(req);
    expect(res.status).not.toBe(401);
  });
});
