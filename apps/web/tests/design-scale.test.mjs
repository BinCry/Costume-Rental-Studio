import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(root + file, 'utf8');
const styles = [
  'web/src/index.css',
  'web/src/cart/cart.css',
  'web/src/chat/chat.css',
  'try-on/src/index.css',
];
const typeScale = [12, 14, 16, 20, 24, 32, 40];
const spaceScale = [4, 8, 12, 16, 24, 32, 48];
const radiusScale = [4, 8, 12, 16];
const spacing =
  /^(row-|column-)?gap$|^(padding|margin)(-(top|right|bottom|left|inline|block)(-(start|end))?)?$/;

const sizes = (value) =>
  [...value.matchAll(/(\d*\.?\d+)(px|rem)\b/g)].map(([, n, unit]) =>
    unit === 'rem' ? n * 16 : Number(n),
  );

function offScale(file) {
  const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
  const wrong = [];
  for (const [, prop, value] of css.matchAll(/(?:^|[{;])\s*([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) {
    let allowed;
    if (prop === 'font-size')
      allowed = (n) => typeScale.includes(n) || n >= 60; // 60px and up: countdown digits
    else if (/^border-(.*-)?radius$/.test(prop))
      allowed = (n) => n === 0 || radiusScale.includes(n) || n >= 999;
    else if (spacing.test(prop) && !/calc\(|max\(/.test(value))
      allowed = (n) => n <= 3 || spaceScale.includes(n) || n > 32; // hairlines and icon offsets
    if (allowed && !sizes(value).every(allowed)) wrong.push(`${prop}: ${value.trim()}`);
  }
  return wrong;
}

test.each(styles)('%s keeps type, spacing and corners on the shared scale', (file) => {
  expect(offScale(file)).toEqual([]);
});

test('conditional class names stay separated from the base class', () => {
  const glued = [];
  for (const app of ['web/src/', 'try-on/src/'])
    for (const file of readdirSync(root + app, { recursive: true }))
      if (file.endsWith('.tsx'))
        for (const [match] of read(app + file).matchAll(
          /className=\{`[^`]*[\w-]\$\{[^}]*[^?]\?(?!\?)\s*'[^\s'][^`]*`/g,
        ))
          glued.push(`${file}: ${match}`);
  expect(glued).toEqual([]);
});
