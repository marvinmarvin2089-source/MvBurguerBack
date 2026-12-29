import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
export const catalog = {
  categories: read('categories.json'),
  products: read('products.json'),
  images: read('images.json'),
};

// Offline only. Group by category code so the future importer can assign new IDs.
export function prepare({ categories, products, images }) {
  assert.equal(categories.length, 4);
  assert.equal(products.length, 48);
  const codes = new Set();
  for (const row of [...categories, ...products]) {
    assert.match(row.code, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert(!codes.has(row.code), row.code);
    codes.add(row.code);
    assert.equal(typeof row.name, 'string');
    assert(row.name.trim() && row.name.trim() === row.name);
  }
  assert.deepEqual(Object.keys(images).sort(), [...codes].sort());
  for (const hash of Object.values(images)) assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(new Set(Object.values(images)).size, 52);
  const groups = categories.map(({ code, name, ...extra }) => {
    assert.deepEqual(extra, {});
    return { code, name, products: [] };
  });
  for (const { code, name, category, price, offer, ...extra } of products) {
    assert.deepEqual(extra, {});
    assert(Number.isSafeInteger(price) && price > 0);
    assert.equal(typeof offer, 'boolean');
    const group = groups.find(item => item.code === category);
    assert(group, code);
    group.products.push({ code, name, price, offer });
  }
  assert.deepEqual(groups.map(g => [g.products.length,
    g.products.filter(p => p.offer).length,
    g.products.reduce((sum, p) => sum + p.price, 0)]),
    [[18, 7, 63960], [9, 3, 30730], [12, 1, 14030], [9, 1, 22050]]);
  return { project: 'mv-burguer-demo', currency: 'BRL', unit: 'centavos',
    groups, images, readyForImport: true };
}

if (import.meta.main) console.log(JSON.stringify(prepare(catalog), null, 2));
