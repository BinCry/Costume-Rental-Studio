import { randomInt } from 'node:crypto';

// Bỏ các ký tự dễ nhầm (0/O, 1/I/L) để nhân viên đọc mã qua điện thoại không sai.
const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Mã khách ngắn, dễ đọc (ví dụ KH-7K3M9QX2). Cột customerCode là unique nên trùng sẽ bị từ chối. */
export function generateCustomerCode(): string {
  let code = '';
  for (let index = 0; index < 8; index += 1) code += alphabet[randomInt(alphabet.length)];
  return `KH-${code}`;
}
