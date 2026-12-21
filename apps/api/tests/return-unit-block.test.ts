import { describe, expect, it } from 'vitest';

import { returnUnitBlockData } from '../src/modules/rentals/rental.service.js';

describe('block created when a returned unit goes to cleaning or repair', () => {
  const returnedAt = new Date('2026-12-18T06:05:00.000Z');

  it('starts the cleaning block at once, matching the unit that is already being cleaned', () => {
    expect(
      returnUnitBlockData({
        unitId: 'unit-9',
        blockType: 'CLEANING',
        returnedAt,
        blockedUntil: new Date('2026-12-18T07:05:00.000Z'),
        orderCode: 'ORD-1',
        actorId: 'staff-1',
      }),
    ).toMatchObject({
      unitId: 'unit-9',
      blockType: 'CLEANING',
      status: 'IN_PROGRESS',
      startedAt: returnedAt,
      blockedFrom: returnedAt,
      reason: 'Vệ sinh sau khi nhận trả đơn ORD-1',
      createdBy: 'staff-1',
    });
  });

  it('labels a repair block as repair', () => {
    expect(
      returnUnitBlockData({
        unitId: 'unit-9',
        blockType: 'REPAIR',
        returnedAt,
        blockedUntil: new Date('2026-12-20T06:05:00.000Z'),
        orderCode: 'ORD-1',
        actorId: 'staff-1',
      }),
    ).toMatchObject({ status: 'IN_PROGRESS', reason: 'Sửa chữa sau khi nhận trả đơn ORD-1' });
  });
});
