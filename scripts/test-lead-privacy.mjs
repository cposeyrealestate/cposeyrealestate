import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const code = stripTypeScriptTypes(readFileSync('src/pages/api/lead.ts','utf8'))
  .replace(/import .*cloudflare:workers.*;/,'').replaceAll('export ','').replaceAll('import.meta.env','env');
for (const mode of ['accepted','rejected','missing','network','storage','invalid']) {
  test('lead privacy / ' + mode, async () => {
    const log = [], stored = [], calls = [];
    const privateText = 'private@example.invalid';
    const handler = runInNewContext(code + '\nPOST', {
      crypto, Response, AbortSignal,
      console: { log: (...args)=>log.push(args), error: (...args)=>log.push(args) },
      env: {
        BOLDTRAIL_API_KEY: mode === 'missing' ? undefined : 'test',
        FAILED_LEADS: { put: async (...args) => {
          if (mode === 'storage') throw Error(privateText);
          stored.push(args);
        } },
      },
      fetch: async (_, options) => {
        calls.push(JSON.parse(options.body));
        if (mode === 'network') throw Error(privateText);
        return new Response(privateText, { status: mode === 'accepted' ? 201 : 422 });
      },
    });
    const request = new Request('https://example.invalid', {method:'POST',body:mode==='invalid'?'[':
      JSON.stringify({email:privateText, message:'personal-note',source:'private-source',phone:'1234567890'})});
    const res = await handler({request});
    const result = await res.json();
    assert.equal(res.status, {accepted:200,invalid:400,missing:500}[mode] || 502);
    assert.doesNotMatch(JSON.stringify([log,result]),/private|personal-note|1234567890/);
    if (mode !== 'invalid') assert.equal(log[0][1].requestId,result.requestId);
    if (mode === 'accepted') assert.equal(calls[0].email,privateText);
    assert.equal(stored.length,['missing','network','rejected'].includes(mode) ? 1 : 0);
    if (stored.length) {
      assert.equal(stored[0][2].expirationTtl,604800);
      assert.equal(JSON.parse(stored[0][1]).lead.email,privateText);
      assert.ok(stored[0][0].endsWith(result.requestId));
    }
  });
}
test('recruiting calculator sends only the inquiry and waits for acceptance',async()=>{
  const script=readFileSync('src/pages/join-popby-realty.astro','utf8').match(/async function submitRecruitingLead[\s\S]*?\n  }/)[0];
  for (const ok of [true,false]) {
    const events=[];
    const submit=runInNewContext('('+script+')',{
      fetch:async (_,opt)=>{assert.doesNotMatch(opt.body,/90000|annualGCI|annualTransactions/);return {ok,json:async()=>({success:ok})}},
      document:{dispatchEvent:e=>events.push(e)},CustomEvent:class {}
    });
    const job=submit({firstName:'test',annualGCI:90000,annualTransactions:22});
    if(ok)await job;else await assert.rejects(job,/unconfirmed/);
    assert.equal(events.length,Number(ok));
  }
});
