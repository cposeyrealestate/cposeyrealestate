import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SITE = 'https://cposeyrealestate.com';
const HOST = 'cposeyrealestate.com';
const KEY = '6a9914e50be052ff5428ede33c5b64fa';
const KEY_LOCATION = `${SITE}/${KEY}.txt`;
const POSTS_PATH = 'src/data/blog-posts.json';

export function changedUrls(prev, curr, files, dates, oldDates) {
  const signatures = new Map(prev.map(p => [p.slug, JSON.stringify(p)]));
  const urls = new Set();
  for (const post of curr) {
    if (signatures.get(post.slug) !== JSON.stringify(post)) urls.add('/blog/' + post.slug + '/');
  }
  for (const file of files) {
    if (!/^src\/pages\/.*\.astro$/.test(file) || /\[|^src\/pages\/(admin|api)\//.test(file)) continue;
    const route = '/' + file.slice('src/pages/'.length).replace(/\.astro$/, '').replace(/(^|\/)index$/, '$1').replace(/\/$/, '');
    urls.add(route === '/' ? route : route + '/');
  }
  for (const [route, date] of Object.entries(dates)) if (date !== oldDates[route]) urls.add(route);
  return [...urls].map(path => SITE + path);
}

export async function publishedUrls(urls, revision, get = fetch) {
  const release = await get(SITE + '/site-revision.txt', {redirect:'error'});
  if (!release.ok || (await release.text()).trim() !== revision) return null;
  const map = await get(SITE + '/sitemap-0.xml', {redirect:'error'});
  if (!map.ok) return null;
  const canonical = new Set([... (await map.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]));
  const live = [];
  for (const url of new Set(urls)) {
    if (!canonical.has(url) || new URL(url).origin !== SITE) continue;
    const res = await get(url, {method:'HEAD', redirect:'manual'});
    if (res.status === 200) live.push(url);
  }
  return live;
}

async function submitIndexNow(urls) {
  const body = {
    host: HOST,
    key: KEY,
    keyLocation: KEY_LOCATION,
    urlList: urls,
  };
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });
  // 200 = accepted, 202 = accepted (will be processed),
  // 422 = invalid URLs (some), 403 = key not found at keyLocation.
  console.log(`IndexNow response: ${res.status} ${res.statusText}`);
  if (!res.ok && res.status !== 202) {
    const text = await res.text().catch(() => '');
    if (text) console.log(`IndexNow body: ${text}`);
  }
}

async function main() {
  const git = (...args) => execFileSync('git', args, {encoding:'utf8',maxBuffer:32*1024*1024});
  const ref = process.env.BEFORE_SHA || 'HEAD^';
  const revision = git('rev-parse','HEAD').trim();
  const dates = 'src/data/guide-dates.json';
  const read = file => JSON.parse(readFileSync(file,'utf8'));
  const previous = file => JSON.parse(git('show', ref + ':' + file));
  const files = git('diff','--name-only',ref,'HEAD').trim().split('\n');
  const urls = process.env.MANUAL_URLS?.trim()
    ? process.env.MANUAL_URLS.split(',').map(s=>s.trim())
    : changedUrls(previous(POSTS_PATH),read(POSTS_PATH),files,read(dates),git('ls-tree',ref,dates) ? previous(dates) : {});
  if (!urls.length) return;
  for (let i=0;i<20;i++) {
    const live = await publishedUrls(urls,revision).catch(()=>null);
    if (live) {
      if (live.length) await submitIndexNow([...live, SITE + '/sitemap-index.xml']);
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,30000));
  }
  throw new Error('Matching production release unavailable. No URLs submitted.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
