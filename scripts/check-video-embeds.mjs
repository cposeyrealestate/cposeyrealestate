import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = 'dist/client';
const files = [];
function walk(path) {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.html')) files.push(full);
  }
}
walk(root);
const nodes = value => Array.isArray(value) ? value.flatMap(nodes)
  : value && typeof value === 'object' ? [value, ...Object.values(value).flatMap(nodes)] : [];
let count = 0;
for (const file of files) {
  const html = readFileSync(file, 'utf8');
  const frames = [...html.matchAll(/<iframe\b[^>]*src="https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})[^\"]*"/g)].map(match => match[1]);
  if (!frames.length) continue;
  assert.equal(new Set(frames).size, frames.length, file + ': duplicate video embed');
  const objects = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    .flatMap(match => nodes(JSON.parse(match[1]))).filter(node => node['@type'] === 'VideoObject');
  for (const id of frames) {
    const matching = objects.filter(video => video.embedUrl?.includes('/embed/' + id));
    assert.equal(matching.length, 1, file + ': expected one VideoObject for ' + id);
    const [video] = matching;
    assert.ok(Number.isFinite(Date.parse(video.uploadDate)), file + ': missing verified upload date');
    assert.ok(video.name && video.description && video.thumbnailUrl, file + ': incomplete video metadata');
    count++;
  }
  for (const video of objects) {
    const id = /\/embed\/([\w-]{11})/.exec(video.embedUrl || '')?.[1];
    assert.ok(id && frames.includes(id), file + ': video schema without a matching player');
  }
}
console.log(`Verified ${count} video placements: no duplicate embeds, matched players and complete video metadata.`);
