import { SignJWT } from 'jose';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.PORT = '4000';
process.env.WEB_URL = 'http://localhost:3000';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/costume_rental_test';
process.env.JWT_ACCESS_SECRET = 'cart-route-test-key-only-not-for-production-12345';

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  get: vi.fn(),
  add: vi.fn(),
  replace: vi.fn(),
  merge: vi.fn(),
}));
vi.mock('../src/database/prisma.js', () => ({
  prisma: {
    refreshSession: { findFirst: () => Promise.resolve({ id: 'active-session' }) },
    user: { findUnique: mocks.actor },
    $queryRaw: vi.fn(),
  },
}));
vi.mock('../src/modules/cart/cart.service.js', () => ({
  getCart: mocks.get,
  addCartItem: mocks.add,
  replaceCart: mocks.replace,
  mergeCart: mocks.merge,
  removeOrderedCartItems: vi.fn(),
}));

const { createApp } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');

const actorId = '10000000-0000-4000-8000-000000000001';
const variantId = '10000000-0000-4000-8000-000000000002';
const schedule = {
  pickupBranchId: '10000000-0000-4000-8000-000000000003',
  plannedStartAt: '2099-11-20T10:00:00.000Z',
  plannedDueAt: '2099-11-22T10:00:00.000Z',
};
const parsedSchedule = {
  ...schedule,
  plannedStartAt: new Date(schedule.plannedStartAt),
  plannedDueAt: new Date(schedule.plannedDueAt),
};

async function call(method: 'get' | 'put' | 'post', path: string, body?: object) {
  const token = await new SignJWT({ sid: '30000000-0000-4000-8000-000000000001' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(actorId)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(env.JWT_ACCESS_SECRET));
  return request(createApp())
    [method]('/api/v1/cart' + path)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

describe('cart routes', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue({
      id: actorId,
      status: 'ACTIVE',
      employee: null,
      roleAssignments: [],
    });
    for (const mock of [mocks.get, mocks.add, mocks.replace, mocks.merge])
      mock.mockResolvedValue({ version: 1 });
  });

  it('requires authentication on every endpoint', async () => {
    const app = createApp();
    await request(app).get('/api/v1/cart').expect(401);
    await request(app).put('/api/v1/cart').send({}).expect(401);
    await request(app).post('/api/v1/cart/items').send({}).expect(401);
    await request(app).post('/api/v1/cart/merge').send({}).expect(401);
  });

  it('passes the signed-in actor and parsed input to the service without caching', async () => {
    const actor = expect.objectContaining({ id: actorId }) as unknown;
    const items = [{ variantId, quantity: 2 }];
    const responses = [
      await call('get', ''),
      await call('put', '', { expectedVersion: 3, schedule: null, items }),
      await call('post', '/items', { variantId, quantity: 2, schedule }),
      await call('post', '/merge', { schedule, items }),
    ];
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
    }
    expect(mocks.get).toHaveBeenCalledWith(actor);
    expect(mocks.replace).toHaveBeenCalledWith(actor, {
      expectedVersion: 3,
      schedule: null,
      items,
    });
    expect(mocks.add).toHaveBeenCalledWith(actor, {
      variantId,
      quantity: 2,
      mode: 'ADD',
      schedule: parsedSchedule,
    });
    expect(mocks.merge).toHaveBeenCalledWith(actor, { schedule: parsedSchedule, items });
  });

  it.each([
    ['zero units', { variantId, quantity: 0 }],
    ['too many units', { variantId, quantity: 51 }],
    ['a fraction of a unit', { variantId, quantity: 1.5 }],
    ['another customer id', { variantId, quantity: 1, customerUserId: variantId }],
    [
      'a return before pickup',
      { variantId, quantity: 1, schedule: { ...schedule, plannedDueAt: schedule.plannedStartAt } },
    ],
  ])('rejects %s', async (_label, body) => {
    expect((await call('post', '/items', body)).status).toBe(400);
    expect(mocks.add).not.toHaveBeenCalled();
  });

  it('rejects a repeated variant when saving or merging', async () => {
    const items = [
      { variantId, quantity: 1 },
      { variantId, quantity: 2 },
    ];
    expect((await call('put', '', { expectedVersion: 0, schedule: null, items })).status).toBe(400);
    expect((await call('post', '/merge', { items })).status).toBe(400);
  });
});
