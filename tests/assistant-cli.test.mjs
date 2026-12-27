import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('standalone CLI: HTTPS contract, bounded queries and failures', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ndi-cli-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const cert = join(dir, 'cert.pem');
  const key = join(dir, 'key.pem');
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',key,'-out',cert,
    '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'], {stdio:'ignore'});
  const token = 'ndi_ai_' + 'a'.repeat(48);
  const requests = [];
  let respond;
  const server = createServer({cert:readFileSync(cert), key:readFileSync(key)}, (req,res) => {
    assert.equal(req.method, 'GET');
    assert.equal(req.headers.authorization, `Bearer ${token}`);
    requests.push(req.url);
    respond(res, req.url);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `https://127.0.0.1:${server.address().port}/sub`;
  const run = (args, success = false, url = base) => new Promise(resolve => {
    execFile(process.execPath, ['bin/npcink-inventory.mjs', ...args.split(' ')], {env:{...process.env,
      NPCINK_INVENTORY_URL:url, NPCINK_INVENTORY_TOKEN:token, NODE_EXTRA_CA_CERTS:cert}}, (err,out,stderr) => {
      assert.equal(!err, success, `${args}: ${stderr}`);
      assert.ok(!stderr.includes(token));
      if (!success) { assert.equal(out,''); assert.ok(stderr); }
      resolve(success ? JSON.parse(out) : stderr);
    });
  });
  for (const cmd of ['asset','asset 0','collection --limit=26','identity --review=x','identity --reviews --all',
    'collection --after=1','hardware --limit=2 --limit=3','identity 1 --compare=1','quality --history',
    'overview --token='+token,'asset 1 --all','hardware --all --after=1 --through=2']) await run(cmd);
  await run('overview',false,'http://127.0.0.1');
  assert.equal(requests.length,0);
  const send = (res,data,siteId=1) => res.end(JSON.stringify({schemaVersion:1,siteId,timezone:'UTC',generatedAt:new Date().toISOString(),data}));
  const page = (start,count,nextAfterAssetId) => ({view:'collection',scope:'nonArchivedComputers',
    items:Array.from({length:count},(_,i)=>({assetId:start+i})), pagination:{nextAfterAssetId,throughAssetId:60}});
  respond = (res,path) => {
    const after = Number(new URL(path,base).searchParams.get('after'));
    send(res,page(after+1,Math.min(25,60-after),after<50?after+25:null));
  };
  const out = await run('collection --all',true);
  assert.equal(out.pages,3);
  assert.equal(out.data.items.length,60);
  assert.deepEqual(requests,['','?after=25&through=60','?after=50&through=60'].map(q=>'/sub/wp-json/npcink-device-inventory/v1/assistant/collection'+q));
  for (const fault of ['site','bounds','duplicate','500']) {
    respond = (res,path) => {
      if (!path.includes('after=')) return send(res,page(1,25,25));
      if (fault==='500') return res.writeHead(500).end();
      const d = page(fault==='duplicate'?25:26,25,50);
      if (fault==='bounds') d.pagination.throughAssetId++;
      send(res,d,fault==='site'?2:1);
    };
    await run('collection --all');
  }
  for (const cmd of ['asset 42','hardware 42','quality','changes 42','identity 42 --history','value 42']) {
    const view = cmd.split(' ')[0];
    respond = res => send(res,{view,scope:view==='value'?'nonArchivedAssets':'nonArchivedComputers',
      items:[{assetId:42}],pagination:{throughAssetId:42,nextAfterAssetId:null}});
    await run(cmd,true);
    if (cmd.includes('42')) assert.ok(requests.at(-1).includes('id=42'));
  }
  respond = res => res.writeHead(400).end(JSON.stringify({message:'No matching non-archived asset in this scope.'}));
  assert.match(await run('asset 42'), /未命中/);
  respond = res => send(res,{view:'identity',scope:'identityReviews',items:[],pagination:{nextBefore:null}});
  await run('identity --reviews --since=1h',true);
  assert.ok(requests.at(-1).endsWith('/identity?reviews=true&since=1h'));
  respond = res => send(res,{nonArchivedComputers:{total:0},nonArchivedAssetObservations:{collection:[]}});
  assert.deepEqual(await run('status',true),{base,siteId:1,verified:true});
  for (const status of [301,400,401,403,500,200]) {
    const before = requests.length;
    respond = res => res.writeHead(status,{Location:base}).end(`<html>${token}</html>`);
    await run('overview');
    assert.equal(requests.length,before+1);
  }
});
