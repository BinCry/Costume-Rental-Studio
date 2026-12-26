import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'vitest';

const source = join(import.meta.dirname, '../src');

// Rows open their own detail, so a separate "Chi tiết" column only takes up width.
test('tables open details from the row, not from a detail column', () => {
  for (const file of readdirSync(source, { recursive: true })) {
    if (!String(file).endsWith('.tsx')) continue;
    const text = readFileSync(join(source, String(file)), 'utf8');
    assert.doesNotMatch(text, /<th[^>]*>\s*Chi tiết\s*<\/th>/, String(file));
  }
});
