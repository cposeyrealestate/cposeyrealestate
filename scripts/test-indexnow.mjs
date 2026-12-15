import { changedUrls, publishedUrls } from '../.github/scripts/notify-indexnow.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
test('IndexNow requires deployed version and live canonical pages',async()=>{
  const old = {slug:'one',content:'old',dateRaw:'2026-11-01'};
  const urls = changedUrls([old],[{...old,content:'new'}],['src/pages/guide/index.astro','src/pages/admin/index.astro'],{}, {});
  const site='https://cposeyrealestate.com';
  assert.deepEqual(urls,[site+'/blog/one/',site+'/guide/']);
  const get=async url=>url.endsWith('.txt')?new Response('live'):url.endsWith('.xml')?new Response(urls.map(u=>'<loc>'+u+'</loc>').join('')):new Response('',{status:url===urls[0]?200:301});
  assert.equal(await publishedUrls(urls,'old',get),null);
  assert.deepEqual(await publishedUrls([...urls,site+'/unlisted/'],'live',get),[urls[0]]);
});
