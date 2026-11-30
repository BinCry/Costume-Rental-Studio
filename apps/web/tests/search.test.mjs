import { matchesCustomerSearch } from '../src/utils/customer-search.ts';
import { normalizeSearchText } from '../src/utils/search.ts';

const { describe, expect, it } = globalThis;

const customer = {
  code: 'CUST-001',
  name: 'Võ Thu Hà',
  phone: '+84910000001',
  email: 'customer1@costume.local',
  preferredBranch: 'Costume Studio Quận 1',
  history: [],
  interactions: [],
};

describe('Vietnamese search normalization', () => {
  it('matches text without Vietnamese tone marks and handles đ', () => {
    expect(normalizeSearchText('Đầm Dạ Hội Ánh Sao')).toBe('dam da hoi anh sao');
    expect(matchesCustomerSearch(customer, 'vo thu ha')).toBe(true);
  });

  it('keeps phone and identifier search behavior', () => {
    expect(matchesCustomerSearch(customer, 'cust-001')).toBe(true);
    expect(matchesCustomerSearch(customer, '0910000001')).toBe(true);
    expect(matchesCustomerSearch(customer, 'khong-co-khach')).toBe(false);
  });
});
