#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';

const help = {
  overview: '采集覆盖及近 30 日趋势', collection: '资产编号及采集时间',
  quality: '登记缺项', asset: 'ID 单台电脑', hardware: '[ID] 硬件（字节）',
  changes: '[ID] 最近两次采集变化', value: '[ID] 登记金额（需授权）',
  identity: '[ID] 身份证据；ID --history | ID --compare=N | --simulate | --reviews [--since=1h] [--before=N] | --review=REV-XXXXXXXXXXXX',
};
const [view, ...args] = process.argv.slice(2);
const invalid = '参数无效，请用 --help 查看用法。';
const malformed = '响应或分页不完整，不能据此作结论。';
const check = (ok, message = invalid) => { if (!ok) throw new Error(message); };
const positive = n => Number.isSafeInteger(n) && n > 0;

function parse() {
  check(Object.hasOwn(help, view));
  const p = new URLSearchParams();
  for (const arg of args) {
    const [key, value] = arg.startsWith('--') ? arg.slice(2).split(/=(.*)/s) : ['id', arg];
    check(!p.has(key) && (!arg.startsWith('--') || key !== 'id'));
    if (['pretty','all','history','simulate','reviews'].includes(key)) check(value === undefined);
    else if (key === 'review') check(/^REV-[a-f0-9]{12}$/i.test(value));
    else if (key === 'since') {
      const m = /^([1-9]\d{0,3})([mhd])$/.exec(value);
      check(m && Number(m[1]) * {m:1,h:60,d:1440}[m[2]] <= 10080);
    } else {
      check(['id','limit','after','through','compare','before'].includes(key));
      check(/^[1-9]\d*$/.test(value) && positive(Number(value)));
    }
    p.set(key, value ?? 'true');
  }
  p.delete('pretty');
  const id = p.get('id');
  const reviews = p.has('reviews') || p.has('review');
  const all = p.has('all');
  p.delete('all');
  check(!all || (!reviews && !id && view !== 'overview' && !p.has('after')));
  check(Number(p.get('limit')) <= 25 && p.has('after') === p.has('through'));
  if (p.has('after')) check(Number(p.get('after')) < Number(p.get('through')));
  if (view === 'asset') check(id);
  if (id) check(!['overview','collection','quality'].includes(view));
  let allowed = view === 'overview' ? [] : id ? ['id'] : ['limit','after','through'];
  if (view === 'identity') {
    if (reviews) allowed = p.has('review') ? ['review'] : ['reviews','limit','since','before'];
    else {
      check(['compare','history','simulate'].filter(k => p.has(k)).length <= 1);
      if (id) { check(p.get('compare') !== id); allowed.push('compare','history'); }
      allowed.push('simulate');
    }
  }
  for (const key of p.keys()) check(allowed.includes(key));
  return {p, all, reviews};
}

// Keep the destination and secret together. Never pass the secret in argv.
const entry = '-s npcink-inventory -a default';
function keychain(command, input) {
  check(process.platform === 'darwin', '非 macOS 请同时配置 NPCINK_INVENTORY_URL 和 NPCINK_INVENTORY_TOKEN。');
  const result = spawnSync('/usr/bin/security', command.split(' '), {input, encoding:'utf8'});
  check(result.status === 0, '钥匙串操作失败，请管理员检查登录状态。');
  return result.stdout.trim();
}
function site(raw) {
  const url = URL.canParse(raw) && new URL(raw);
  check(/^https:\/\/[^/]/i.test(raw) && url && url.protocol === 'https:' && !url.username && !url.password && !/[?#\\\s]/.test(raw), '需要 HTTPS 站点地址，不含凭据、查询或片段。');
  return url.href.replace(/\/+$/, '');
}
function credentials(url, token) {
  check(/^ndi_ai_[a-f0-9]{48}$/.test(token), '请配置完整的 AI 只读凭据。');
  return {base:site(url), token};
}
function load() {
  const {NPCINK_INVENTORY_URL:url, NPCINK_INVENTORY_TOKEN:token} = process.env;
  if (url !== undefined || token !== undefined) return credentials(url, token);
  const saved = keychain(`find-generic-password ${entry} -w`);
  return credentials(...Buffer.from(saved, 'base64url').toString().split('\n'));
}
async function manage() {
  check(!args.length && process.platform === 'darwin' && process.stdin.isTTY);
  check(process.env.NPCINK_INVENTORY_URL === undefined && process.env.NPCINK_INVENTORY_TOKEN === undefined, '请先取消环境变量覆盖。');
  if (view === 'logout') {
    keychain(`delete-generic-password ${entry}`);
    return {localRemoved:true, serverRevoked:false};
  }
  // Raw terminal with no output stream: readline handles editing without echoing the secret.
  const rl = createInterface({input:process.stdin, terminal:true});
  let base, token;
  try {
    process.stderr.write('HTTPS 站点（隐藏输入）：');
    base = site((await rl.question('')).trim());
    process.stderr.write(`\n${base} 的 AI 只读令牌（隐藏输入）：`);
    token = (await rl.question('')).trim();
  } finally { rl.close(); process.stderr.write('\n'); }
  credentials(base, token);
  const saved = Buffer.from(`${base}\n${token}`).toString('base64url');
  keychain('-i', `add-generic-password -U ${entry} -w ${saved}\n`);
  check(keychain(`find-generic-password ${entry} -w`) === saved, '钥匙串写入失败。');
  return {base, saved:true, verified:false};
}

async function get({base,token}, command, p) {
  let response;
  try {
    response = await fetch(`${base}/wp-json/npcink-device-inventory/v1/assistant/${command}${p.size ? '?' + p : ''}`, {
      headers:{Authorization:`Bearer ${token}`, Accept:'application/json'}, redirect:'manual', signal:AbortSignal.timeout(15000),
    });
  } catch (e) { throw new Error(e.name === 'TimeoutError' ? '请求超时。' : '网络或 TLS 连接失败。'); }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const missing = response.status === 400 && ['Comparison asset not found.', 'No matching non-archived asset in this scope.', 'Review not found or expired.'].includes(body?.message);
    const reason = missing ? '未命中或已过期' : ({400:'参数错误',401:'凭据无效',403:'权限不足',500:'查询失败'})[response.status] || '站点请求失败，禁止重定向';
    throw new Error(`HTTP ${response.status}: ${reason}`);
  }
  check(response.status === 200 && body?.schemaVersion === 1 && positive(body.siteId) && body.timezone && Number.isFinite(Date.parse(body.generatedAt)), malformed);
  return body;
}

async function query() {
  const status = view === 'status';
  if (status) check(!args.length);
  const {p, all, reviews} = status ? {p:new URLSearchParams()} : parse();
  const auth = load();
  let result, pages = 0;
  do {
    const body = await get(auth, status ? 'overview' : view, p);
    const d = body.data;
    if (status || view === 'overview') {
      check(Number.isSafeInteger(d?.nonArchivedComputers?.total) && Array.isArray(d?.nonArchivedAssetObservations?.collection), malformed);
      return status ? {base:auth.base, siteId:body.siteId, verified:true} : body;
    }
    check(d?.view === view && Array.isArray(d.items) && d.pagination && d.items.length <= Number(p.get('limit') ?? 25), malformed);
    if (reviews) {
      const next = d.pagination.nextBefore;
      if (p.has('review')) check(d.items.length === 1 && d.items[0]?.reviewId === p.get('review').toUpperCase() && next === null, malformed);
      check(d.scope === 'identityReviews' && (next === null || positive(next) && next < Number(p.get('before') ?? Infinity)), malformed);
      return body;
    }
    const {throughAssetId:upper, nextAfterAssetId:next} = d.pagination;
    let last = Number(p.get('after'));
    check(d.scope === (view === 'value' ? 'nonArchivedAssets' : 'nonArchivedComputers') && Number.isSafeInteger(upper) && upper >= 0, malformed);
    check(!p.has('through') || upper === Number(p.get('through')), malformed);
    for (const row of d.items) {
      check(positive(row?.assetId) && row.assetId > last && row.assetId <= upper, malformed);
      last = row.assetId;
    }
    check(next === null || (d.items.length === Number(p.get('limit') ?? 25) && next === last && next < upper), malformed);
    if (p.has('id')) check(next === null && d.items.length === 1 && last === Number(p.get('id')), malformed);
    if (!all) return body;
    if (!result) result = body;
    else {
      check(body.siteId === result.siteId && body.timezone === result.timezone, malformed);
      result.data.items.push(...d.items);
    }
    pages++;
    if (next === null) break;
    p.set('after', next);
    p.set('through', upper);
  } while (true);
  result.data.pagination.nextAfterAssetId = null;
  return {...result, pages};
}

try {
  if (!view || [view,...args].some(x => ['--help','-h'].includes(x))) {
    console.log(`npcink-inventory <命令> [ID] [选项]  (Node 22+, JSON)
${Object.entries(help).map(([k,v]) => `  ${k}  ${v}`).join('\n')}
ID 是数字资产 ID，不是资产编号。列表：--limit=1..25，--after=N --through=N，或资产列表 --all。--pretty 格式化。
macOS 管理员：login 保存单站授权，logout 仅清除本机。status 检查连接（读取 overview）。
也可同时设置 NPCINK_INVENTORY_URL 和 NPCINK_INVENTORY_TOKEN，禁止以参数传令牌。`);
  } else {
    const data = await (['login','logout'].includes(view) ? manage() : query());
    console.log(JSON.stringify(data, null, args.includes('--pretty') ? 2 : 0));
  }
} catch (error) {
  console.error(`npcink-inventory: ${error.message}`);
  process.exitCode = 1;
}
