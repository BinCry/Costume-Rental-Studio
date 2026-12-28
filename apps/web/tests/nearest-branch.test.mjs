import { expect, test } from 'vitest';
import { formatDistance, parseCoordinates, rankBranches } from '../src/utils/nearest-branch.ts';

test('xếp chi nhánh từ gần đến xa và bỏ chi nhánh chưa có tọa độ', () => {
  const ranked = rankBranches({ latitude: 10.779, longitude: 106.692 }, [
    { name: 'Q1', latitude: 10.774, longitude: 106.7038 },
    { name: 'Chưa có', latitude: null, longitude: null },
    { name: 'Q3', latitude: 10.7785, longitude: 106.691 },
  ]);
  expect(ranked.map(({ branch }) => branch.name)).toEqual(['Q3', 'Q1']);
  expect(ranked[1].km).toBeCloseTo(1.4, 1);
});

test('hiện khoảng cách dễ đọc', () => {
  expect(formatDistance(0.02)).toBe('100 m');
  expect(formatDistance(0.44)).toBe('400 m');
  expect(formatDistance(0.97)).toBe('1 km');
  expect(formatDistance(2.345)).toBe('2,3 km');
});

test('đọc tọa độ dán từ Google Maps', () => {
  const point = { latitude: '10.7740', longitude: '106.7038' };
  expect(parseCoordinates('10.7740, 106.7038')).toEqual(point);
  expect(parseCoordinates('https://www.google.com/maps/@10.7740,106.7038,17z')).toEqual(point);
  expect(
    parseCoordinates(
      'https://www.google.com/maps/place/A/@10.1,106.1,17z/data=!3d10.7740!4d106.7038',
    ),
  ).toEqual(point);
  expect(parseCoordinates('10,77')).toBeNull();
  expect(parseCoordinates('10.77')).toBeNull();
});
