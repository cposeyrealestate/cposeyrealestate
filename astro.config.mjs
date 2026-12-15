import { defineConfig } from 'astro/config';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cloudflare from '@astrojs/cloudflare';
import sitemap from '@astrojs/sitemap';

// Map blog slug → ISO lastmod, sourced from the same JSON the blog routes use.
// Lets Google see a freshness signal per post when it fetches the sitemap.
const blogPostsPath = fileURLToPath(new URL('./src/data/blog-posts.json', import.meta.url));
const blogLastmod = new Map(
  JSON.parse(readFileSync(blogPostsPath, 'utf8'))
    .map((p) => [p.slug, (p.dateModified || p.dateRaw) ? new Date((p.dateModified || p.dateRaw).slice(0,10) + "T00:00:00Z").toISOString() : null])
    .filter(([, v]) => v),
);

const guideDates = JSON.parse(readFileSync(new URL('./src/data/guide-dates.json', import.meta.url), 'utf8'));
const watchLastmod = new Map(JSON.parse(readFileSync(new URL('./src/data/watch-videos.json', import.meta.url), 'utf8')).map(video => [`/videos/${video.slug}/`, video.modifiedDate || '2026-11-04']));
const videoUpdatedPages = new Set(['/videos/', '/san-antonio/', '/san-antonio/neighborhoods/', '/new-braunfels/', '/bulverde/', '/seguin/', '/relocation-guide/', '/new-braunfels/neighborhoods/veramendi/', '/new-braunfels/neighborhoods/vintage-oaks/']);

const updatedGuides = new Set([
  '/home-value/', '/new-braunfels/new-construction/', '/new-braunfels/neighborhoods/',
  ...['veramendi', 'mayfair', 'vintage-oaks', 'river-chase'].map(slug => `/new-braunfels/neighborhoods/${slug}/`),
]);

// Exclude permanent redirect sources: discovery should point at final pages.
const redirectSources = new Set(
  readFileSync(new URL('./public/_redirects', import.meta.url), 'utf8')
    .split('\n')
    .map(line => line.trim().split(/\s+/))
    .filter(([from, , status]) => from && !from.startsWith('#') && !from.includes('*') && status === '301')
    .map(([from]) => from.replace(/\/$/, '') || '/'),
);

export default defineConfig({
  // Canonical production origin — used by @astrojs/sitemap and by
  // Astro.site everywhere for absolute URLs (canonical, og:url, etc.).
  site: 'https://cposeyrealestate.com',
  output: 'static',
  adapter: cloudflare(),
  integrations: [
    {
      name: 'indexnow-release',
      hooks: {
        'astro:build:done': () => {
          let revision = process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA;
          if (!revision) {
            try { revision = execFileSync('git', ['rev-parse','HEAD'], {encoding:'utf8'}).trim(); }
            catch { return; }
          }
          if (/^[a-f0-9]{40}$/.test(revision)) writeFileSync('dist/client/site-revision.txt', revision);
        },
      },
    },
    sitemap({
      customSitemaps: ['https://cposeyrealestate.com/sitemap-videos.xml'],
      // Don't index the IDX wrapper fragments or the API endpoints.
      // /search/ 302s out to IDX Broker and /admin/ sits behind Cloudflare
      // Access — neither resolves to an indexable page.
      filter: (page) =>
        !page.includes('/idx-header') &&
        !page.includes('/idx-footer') &&
        !page.includes('/api/') &&
        !page.endsWith('/llms.txt') &&
        !page.endsWith('/sitemap-videos.xml') &&
        !page.endsWith('/search/') &&
        !page.endsWith('/admin/') &&
        !/^\/lets-talk\/?$/.test(new URL(page).pathname) &&
        !redirectSources.has(new URL(page).pathname.replace(/\/$/, '') || '/'),
      serialize(item) {
        const revised = guideDates[new URL(item.url).pathname];
        if (revised) item.lastmod = new Date(revised);
        else if (videoUpdatedPages.has(new URL(item.url).pathname)) item.lastmod = new Date('2026-12-02T00:00:00Z');
        else if (watchLastmod.has(new URL(item.url).pathname)) item.lastmod = new Date(watchLastmod.get(new URL(item.url).pathname));
        else if (['/new-braunfels/new-construction/'].includes(new URL(item.url).pathname)) item.lastmod = new Date('2026-11-30T00:00:00Z');
        else if (updatedGuides.has(new URL(item.url).pathname)) item.lastmod = new Date('2026-11-03T00:00:00Z');
        const match = item.url.match(/\/blog\/([^/]+)\/?$/);
        if (match) {
          const lm = blogLastmod.get(match[1]);
          if (lm) item.lastmod = lm;
        }
        return item;
      },
    }),
  ],
});
