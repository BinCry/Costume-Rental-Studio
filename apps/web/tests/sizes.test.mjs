const { describe, expect, it } = globalThis;
const { compareSizes, money } = await import('../src/components/support.ts');

describe('compareSizes', () => {
  it('sorts letter sizes from small to large', () => {
    expect(['XL', 'L', 'S', 'XXL', 'M', 'XS'].sort(compareSizes)).toEqual([
      'XS',
      'S',
      'M',
      'L',
      'XL',
      'XXL',
    ]);
  });

  it('sorts numeric sizes by value and leaves unknown sizes last', () => {
    expect(['Freesize', '100', '38', 'M'].sort(compareSizes)).toEqual([
      'M',
      '38',
      '100',
      'Freesize',
    ]);
  });
});

describe('money', () => {
  it('keeps the currency sign on the same line as the amount', () => {
    expect(money(1700000)).toBe('1.700.000\u00a0đ');
  });
});
