export interface Coordinates {
  latitude: number;
  longitude: number;
}

export function distanceKm(from: Coordinates, to: Coordinates) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitude = radians(to.latitude - from.latitude);
  const longitude = radians(to.longitude - from.longitude);
  const a =
    Math.sin(latitude / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(longitude / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function formatDistance(km: number) {
  return km < 0.95
    ? `${Math.max(1, Math.round(km * 10)) * 100} m`
    : `${km.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km`;
}

/** Chi nhánh có tọa độ, xếp từ gần đến xa. */
export function rankBranches<T extends { latitude?: number | null; longitude?: number | null }>(
  from: Coordinates,
  branches: T[],
) {
  return branches
    .flatMap((branch) =>
      typeof branch.latitude === 'number' && typeof branch.longitude === 'number'
        ? [
            {
              branch,
              km: distanceKm(from, { latitude: branch.latitude, longitude: branch.longitude }),
            },
          ]
        : [],
    )
    .sort((left, right) => left.km - right.km);
}

/** code là GeolocationPositionError.code: 1 bị chặn, 2 không xác định được, 3 quá thời gian. */
export function locationErrorText(code: number) {
  if (code === 1)
    return 'Trình duyệt đang chặn vị trí. Cho phép vị trí ở biểu tượng cạnh thanh địa chỉ rồi bấm lại, hoặc tự chọn chi nhánh.';
  if (code === 3) return 'Lấy vị trí quá lâu. Bấm lại lần nữa hoặc tự chọn chi nhánh.';
  return 'Chưa xác định được vị trí. Kiểm tra dịch vụ định vị của máy hoặc tự chọn chi nhánh.';
}

/** Đọc "10.7740, 106.7038" hoặc link Google Maps dán vào ô tọa độ. */
export function parseCoordinates(text: string): { latitude: string; longitude: string } | null {
  const number = '(-?\\d{1,3}\\.\\d+)';
  const match =
    new RegExp(`!3d${number}!4d${number}`).exec(text) ??
    new RegExp(`@${number},${number}`).exec(text) ??
    new RegExp(`${number}\\s*,\\s*${number}`).exec(text);
  if (!match || Math.abs(Number(match[1])) > 90 || Math.abs(Number(match[2])) > 180) return null;
  return { latitude: match[1], longitude: match[2] };
}
