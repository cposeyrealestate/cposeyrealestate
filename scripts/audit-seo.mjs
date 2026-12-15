import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

// Verify rendered output rather than assuming source templates emit valid metadata.
const root = existsSync('dist/client/sitemap-0.xml') ? 'dist/client' : 'dist';
const site = 'https://cposeyrealestate.com';
const errors = [];
const htmlFiles = [];
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (path.endsWith('.html')) htmlFiles.push(path);
  }
}
walk(root);
const normalize = path => path.replace(/\/$/, '') || '/';
const redirectRules = readFileSync('public/_redirects', 'utf8').split('\n')
  .map(line => line.trim().split(/\s+/))
  .filter(([from]) => from && !from.startsWith('#'));
function firstRule(path) {
  return redirectRules.find(([from]) => from.includes('*')
    ? path.startsWith(from.split('*')[0])
    : normalize(path) === normalize(from));
}
const redirects = new Set(readFileSync('public/_redirects', 'utf8').split('\n')
  .map(line => line.trim().split(/\s+/))
  .filter(([from, , status]) => from && !from.startsWith('#') && !from.includes('*') && status === '301')
  .map(([from]) => normalize(from)));
const sitemap = readFileSync(join(root, 'sitemap-0.xml'), 'utf8');
const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
let videos = 0;
let schemas = 0;
const titles = new Map();
let checkedHeadings = 0;
function inspectImages(value, url) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (['image', 'thumbnailUrl'].includes(key) && typeof child === 'string' && !/^https?:\/\//.test(child)) {
      errors.push(`${url}: relative schema ${key}: ${child}`);
    }
    inspectImages(child, url);
  }
}
for (const url of urls) {
  const path = new URL(url).pathname;
  if (redirects.has(normalize(path)) || firstRule(path)?.[2] === '301') errors.push(`${url}: redirect source included in sitemap`);
  const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
  if (!existsSync(file)) { errors.push(`${url}: sitemap target does not exist`); continue; }
  const html = readFileSync(file, 'utf8');
  if (/name="robots"[^>]*content="[^"]*noindex/.test(html)) errors.push(`${url}: noindex page in sitemap`);
  const canonical = html.match(/rel="canonical"[^>]*href="([^"]+)"/)?.[1];
  if (canonical !== url) errors.push(`${url}: canonical mismatch: ${canonical}`);
  const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
  if (!title) errors.push(`${url}: missing title`);
  if (titles.has(title)) errors.push(`${url}: duplicate title also at ${titles.get(title)}`);
  titles.set(title, url);
  if (!/name="description"[^>]*content="[^"]+"/.test(html)) errors.push(`${url}: missing description`);
  // Outline checks run against generated markup, including imported blog HTML.
  // Skip non-content elements so strings inside scripts cannot look like headings.
  const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] || '';
  const content = body.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const headings = [...content.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)];
  if (headings.filter(match => match[1] === '1').length !== 1) errors.push(`${url}: expected exactly one H1`);
  let previousLevel = 0;
  for (const heading of headings) {
    const level = Number(heading[1]);
    if ((!previousLevel && level !== 1) || (previousLevel && level > previousLevel + 1)) {
      errors.push(`${url}: heading skips H${previousLevel} to H${level}`);
    }
    if (!heading[2].replace(/<[^>]*>/g, '').trim()) errors.push(`${url}: empty heading`);
    previousLevel = level;
    checkedHeadings++;
  }
  const anchors = [...content.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const anchorSet = new Set(anchors);
  for (const [,id] of content.matchAll(/<a\b[^>]*\shref="#([^"]+)"/gi)) {
    if (!anchorSet.has(id)) errors.push(`${url}: missing fragment #${id}`);
  }
  if (/&lt;\/?(?:strong|em|a|p)&gt;/i.test(content)) errors.push(`${url}: escaped formatting in body`);
  if ((html.match(/"@type"\s*:\s*"FAQPage"/g) || []).length > 1) errors.push(`${url}: duplicate FAQPage`);
  if (path.startsWith('/blog/') && path !== '/blog/') {
    for (const match of content.matchAll(/href="#((?:article-|article-section-)[^"]+)"/g)) {
      if (!anchorSet.has(match[1])) errors.push(`${url}: article navigation points to missing #${match[1]}`);
    }
  }
  for (const image of content.matchAll(/<img\b[^>]*>/gi)) {
    if (!/\balt\s*=/.test(image[0])) errors.push(`${url}: image missing alt attribute`);
  }
}
for (const file of htmlFiles) {
  const html = readFileSync(file, 'utf8');
  const path = relative(root, file);
  const ids = new Set();
  for (const match of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)) {
    let value;
    try { value = JSON.parse(match[1]); } catch { errors.push(`${path}: invalid JSON-LD`); continue; }
    schemas++;
    inspectImages(value, path);
    if (value['@type'] === 'VideoObject') {
      videos++;
      if (!value.uploadDate || !value.name || !value.thumbnailUrl) errors.push(`${path}: incomplete video markup`);
      if (value.contentUrl?.includes('youtube.com/watch')) errors.push(`${path}: contentUrl points to a watch page, not media bytes`);
      const id = value.embedUrl?.match(/\/embed\/([^?]+)/)?.[1];
      if (ids.has(id)) errors.push(`${path}: duplicate VideoObject for ${id}`);
      ids.add(id);
    }
  }
}
console.log(`Checked ${htmlFiles.length} HTML files, ${urls.length} sitemap URLs, ${checkedHeadings} headings, ${schemas} JSON-LD blocks, ${videos} videos.`);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log('SEO output checks passed. This does not guarantee search indexing or rankings.');
