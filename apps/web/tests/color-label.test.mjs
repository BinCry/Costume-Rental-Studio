const { describe, expect, it } = globalThis;
const { colorLabel } = await import('../src/components/statusLabels.ts');

describe('colour names shown to people', () => {
  it('translates system codes', () => {
    expect(colorLabel('BLACK')).toBe('Đen');
  });

  it('shows upper-case names the same way as translated ones', () => {
    expect(colorLabel('HỒNG NHẠT')).toBe('Hồng nhạt');
    expect(colorLabel('ĐỎ RƯỢU')).toBe('Đỏ rượu');
    expect(colorLabel('KAKI')).toBe('Kaki');
  });

  it('keeps mixed-case names and codes with digits', () => {
    expect(colorLabel('Xanh Navy')).toBe('Xanh Navy');
    expect(colorLabel('C01')).toBe('C01');
    expect(colorLabel(undefined)).toBe('');
  });
});
