const { describe, expect, it } = globalThis;

const { unitScheduleSummary } = await import('../src/utils/unit-schedule.ts');

const now = new Date('2026-12-18T05:00:00.000Z').getTime();
const unit = { apiId: 'unit-3', blocks: [] };
const branchBlocks = [
  { unitId: 'unit-3', status: 'IN_PROGRESS', until: '2026-11-30T05:00:00.000Z' },
  { unitId: 'unit-3', status: 'COMPLETED', until: '2026-11-20T05:00:00.000Z' },
  { unitId: 'unit-9', status: 'PLANNED', until: '2026-12-30T05:00:00.000Z' },
];

describe('schedule column of the inventory unit list', () => {
  it('counts open work from the branch schedule and flags work past its end', () => {
    expect(unitScheduleSummary(unit, branchBlocks, now)).toBe('1 việc đang mở · 1 quá giờ');
  });

  it('says there is nothing when the unit has no open work', () => {
    expect(unitScheduleSummary({ apiId: 'unit-1', blocks: [] }, branchBlocks, now)).toBe(
      'Không có',
    );
  });

  it('uses the blocks carried by sample units when there is no branch schedule', () => {
    const sample = {
      blocks: [{ status: 'PLANNED', until: '2026-12-30T05:00:00.000Z' }],
    };
    expect(unitScheduleSummary(sample, [], now)).toBe('1 việc đang mở');
  });
});
