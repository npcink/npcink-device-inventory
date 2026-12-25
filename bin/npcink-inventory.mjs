#!/usr/bin/env node
import process from 'node:process';

const usage = `Usage: npcink-inventory <overview|collection|asset|quality|changes|hardware|identity|value> [id] [options]

Environment:
  NPCINK_INVENTORY_URL    WordPress site URL, for example https://www.mibeicn.com
  NPCINK_INVENTORY_TOKEN  read-only assistant token (never pass it as an argument)

Options:
  --limit=N --after=N --through=N --compare=N --history --simulate
  --reviews --review=REV-XXXXXXXXXXXX --since=1h --before=N --pretty
`;
const args = process.argv.slice(2);
if (!args.length || args.includes('--help') || args.includes('-h')) { console.log(usage); process.exit(0); }
const view = args.shift();
const views = new Set(['overview','collection','asset','quality','changes','hardware','identity','value']);
if (!views.has(view)) fail(`Unknown command: ${view}`);
const params = new URLSearchParams(); let id = '';
for (const arg of args) {
  if (arg === '--pretty') continue;
  if (!arg.startsWith('--')) { if (id) fail('Only one asset ID is allowed.'); id = arg; continue; }
  const [key, value = 'true'] = arg.slice(2).split('=', 2);
  if (!/^[a-z]+$/.test(key) || (value !== 'true' && !/^[A-Za-z0-9:_-]+$/.test(value))) fail(`Invalid option: ${arg}`);
  params.set(key, value);
}
const base = String(process.env.NPCINK_INVENTORY_URL || '').replace(/\/+$/, '');
const token = process.env.NPCINK_INVENTORY_TOKEN || '';
if (!/^https:\/\//i.test(base)) fail('NPCINK_INVENTORY_URL must use HTTPS.');
if (!/^ndi_ai_[A-Za-z0-9]+$/.test(token)) fail('NPCINK_INVENTORY_TOKEN is missing or invalid.');
if (id) params.set('id', id);
const query = params.toString();
const response = await fetch(`${base}/wp-json/npcink-device-inventory/v1/assistant/${view}${query ? `?${query}` : ''}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
let body; try { body = await response.json(); } catch { fail(`Site returned non-JSON response (HTTP ${response.status}).`); }
if (!response.ok) fail(body?.error?.message || `Site query failed (HTTP ${response.status}).`);
process.stdout.write(`${JSON.stringify(body, null, args.includes('--pretty') ? 2 : 0)}\n`);
function fail(message) { console.error(`npcink-inventory: ${message}`); console.error('Use --help for usage.'); process.exit(1); }
