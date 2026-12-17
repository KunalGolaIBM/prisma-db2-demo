import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createServer } from '../src/server.ts';

const url = process.env['DEMO_DB2_URL'];

describe.skipIf(!url)('studio server against a real Db2', () => {
  it('connects through POST /api/connect and reports Db2 12.1', async () => {
    const u = new URL(url!);
    const app = createServer();
    const res = await request(app)
      .post('/api/connect')
      .send({
        host: u.hostname,
        port: u.port,
        database: u.pathname.slice(1),
        user: decodeURIComponent(u.username),
        password: decodeURIComponent(u.password),
        dbOnThisComputer: false,
      });
    expect(res.status).toBe(200);
    expect(res.body.serverVersion).toMatch(/^12\.1\./);
    expect(JSON.stringify(res.body)).not.toContain(decodeURIComponent(u.password));
    expect((await request(app).get('/api/state')).body).toMatchObject({ connected: true });
  });
});
