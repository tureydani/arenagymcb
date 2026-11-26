import { describe, it, expect } from 'vitest';
import { tokenPara } from './auth';
import { verificarAuthPersonal } from '@/lib/auth/personalAuth';

describe('tokenPara', () => {
  it('produces a token verificarAuthPersonal accepts with the given roles', async () => {
    const token = await tokenPara(['ADMIN'], 7);
    const req = new Request('http://x', { headers: { authorization: `Bearer ${token}` } });
    const payload = await verificarAuthPersonal(req);
    expect(payload?.roles).toEqual(['ADMIN']);
    expect(payload?.id_personal).toBe(7);
  });
});
