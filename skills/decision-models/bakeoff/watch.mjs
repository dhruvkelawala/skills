#!/usr/bin/env node
// Weekly check: compares the decision-model catalogues with contestants.json and prints what changed, as JSON.
// It calls no model and costs nothing. Keys come from the environment; a missing key is reported, never guessed.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const GROUPS = ['newModel', 'newProvider', 'noSafeRoute', 'aliasMoved', 'priceChanged', 'retiring', 'terms'];

const round = (x) => (x == null || Number.isNaN(Number(x)) ? null : Math.round(Number(x) * 1e6) / 1e6);

const newerThan = (a, b) => {
  const [x, y] = [String(a).split('.').map(Number), String(b).split('.').map(Number)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

// Which catalogue a contestant is listed in, and its id there.
function catalogueKey(c) {
  if (c.adapter === 'gateway') return `gateway:${c.model}`;
  if (c.url?.includes('api.decisionmodels.io')) return `decisionmodels:${c.model}`;
  const cf = c.url?.match(/\/ai\/run\/(@cf\/.+)$/);
  if (cf) return `cloudflare:${cf[1]}`;
  return null; // direct TypeSafe and self-hosted models: no catalogue of pinned versions to check against
}

// Every catalogue reduced to { key, source, id, providers, price, alias, retiring, terms }.
function entries(cat, watch) {
  const out = [];
  if (cat.gateway) {
    const routes = new Map();
    for (const r of cat.noTraining ?? []) if (r.has_no_training) routes.set(r.model_id, [...(routes.get(r.model_id) ?? []), r.provider]);
    for (const m of cat.gateway.filter((x) => x.type === 'evaluation')) {
      out.push({ key: `gateway:${m.id}`, source: 'gateway', id: m.id, providers: routes.get(m.id) ?? [], price: round(Number(m.pricing?.input) * 1e6) });
    }
  }
  for (const m of cat.typesafe ?? []) {
    out.push({ key: `typesafe:${m.name}`, source: 'typesafe', id: m.name, providers: ['typesafe-ai'], alias: m.release_date ?? null });
  }
  for (const m of cat.decisionmodels ?? []) {
    out.push({
      key: `decisionmodels:${m.id}`, source: 'decisionmodels', id: m.id, providers: ['decisionmodels'], price: round(m.prices?.USD?.eu),
      // An alias is pinned to its weights' revision when the catalogue gives one, else to the versions it covers.
      alias: m.kind === 'alias' ? (m.hf_revision ?? [...(m.aliases ?? [])].sort().join(',')) : undefined,
      retiring: m.deprecated || m.retires_at || (m.status && m.status !== 'available') ? (m.retires_at ?? m.status ?? 'deprecated') : null,
      terms: m.min_terms_version ?? null,
    });
  }
  for (const m of cat.cloudflare ?? []) {
    if (!(watch.cloudflarePrefixes ?? []).some((p) => m.name.startsWith(p))) continue;
    const price = (m.properties ?? []).find((p) => p.property_id === 'price')?.value?.find((v) => /per M input tokens/.test(v.unit))?.price;
    out.push({ key: `cloudflare:${m.name}`, source: 'cloudflare', id: m.name, providers: ['cloudflare'], price: round(price) });
  }
  return out;
}

/** Sorts every catalogue change into the groups the weekly routine acts on. `cat.<source>` is null when it could not be read. */
export function diff(cat, config, { errors = [] } = {}) {
  const watch = config.watch ?? {};
  const approved = new Set(watch.approvedProviders ?? []);
  const skipped = watch.skipped ?? {};
  const aliases = watch.aliases ?? {};
  const contestants = new Map();
  for (const c of config.contestants) {
    const key = catalogueKey(c);
    if (key) contestants.set(key, c);
  }
  const listed = entries(cat, watch);
  const byKey = new Map(listed.map((e) => [e.key, e]));
  const out = Object.fromEntries(GROUPS.map((g) => [g, []]));

  for (const e of listed) {
    const c = contestants.get(e.key);
    if (e.alias !== undefined && (e.key in aliases || !c)) {
      if (aliases[e.key] !== e.alias) out.aliasMoved.push({ key: e.key, was: aliases[e.key] ?? null, now: e.alias });
    } else if (!c && !(e.key in skipped)) {
      const ok = e.providers.filter((p) => approved.has(p));
      const group = ok.length ? 'newModel' : e.providers.length ? 'newProvider' : 'noSafeRoute';
      out[group].push({ key: e.key, providers: ok.length ? ok : e.providers, price: e.price ?? null });
    }
    if (e.terms && watch.acceptedTerms?.[e.source] && newerThan(e.terms, watch.acceptedTerms[e.source]) && (c || !(e.key in skipped))) {
      out.terms.push({ key: e.key, needs: e.terms, accepted: watch.acceptedTerms[e.source] });
    }
    if (!c) continue;
    if (e.price != null && c.pricePerMillionInput != null && e.price !== round(c.pricePerMillionInput)) {
      out.priceChanged.push({ key: e.key, id: c.id, was: c.pricePerMillionInput, now: e.price });
    }
    if (e.retiring) out.retiring.push({ key: e.key, id: c.id, reason: `retiring ${e.retiring}` });
    if (e.source === 'gateway' && c.provider && !e.providers.includes(c.provider)) {
      out.retiring.push({ key: e.key, id: c.id, reason: `no no-training route through ${c.provider} any more` });
    }
  }
  for (const [key, c] of contestants) {
    if (cat[key.split(':')[0]] && !byKey.has(key)) out.retiring.push({ key, id: c.id, reason: 'gone from the catalogue' });
  }
  const quiet = errors.length === 0 && GROUPS.every((g) => out[g].length === 0);
  return { quiet, ...out, errors };
}

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Reads every catalogue; a source that fails or lacks its key is null, with the reason in `errors`. */
export async function fetchCatalogues(env = process.env) {
  const errors = [];
  const need = (name, vars, load) => {
    const missing = vars.filter((v) => !env[v]);
    if (missing.length) return Promise.resolve((errors.push(`${name}: ${missing.join(', ')} not set`), null));
    return load().catch((err) => (errors.push(`${name}: ${err.message}`), null));
  };
  const bearer = (v) => ({ Authorization: `Bearer ${env[v]}` });
  const [gateway, noTraining, typesafe, decisionmodels, cloudflare] = await Promise.all([
    need('gateway', [], () => getJson('https://ai-gateway.vercel.sh/v1/models').then((j) => j.data)),
    need('gateway no-training routes', [], () => getJson('https://ai-gateway.vercel.sh/v1/models/endpoints?has_no_training=true').then((j) => j.data)),
    need('typesafe', ['TYPESAFE_API_KEY'], () => getJson('https://api.typesafe.ai/v1/models', bearer('TYPESAFE_API_KEY')).then((j) => j.models)),
    need('decisionmodels', ['DECISIONMODELS_API_KEY'], () =>
      getJson('https://api.decisionmodels.io/v1/models', { ...bearer('DECISIONMODELS_API_KEY'), 'S1-Region': 'eu' }).then((j) => j.data)),
    need('cloudflare', ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'], () =>
      getJson(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/models/search?per_page=500`, bearer('CLOUDFLARE_API_TOKEN')).then((j) => j.result)),
  ]);
  // Without the route list every Gateway model would look unsafe, so drop the Gateway rather than misfile it.
  return { catalogues: { gateway: noTraining ? gateway : null, noTraining, typesafe, decisionmodels, cloudflare }, errors };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { contestants: { type: 'string', default: join(dirname(fileURLToPath(import.meta.url)), 'contestants.json') } } });
  const config = JSON.parse(readFileSync(values.contestants, 'utf8'));
  const { catalogues, errors } = await fetchCatalogues();
  const result = diff(catalogues, config, { errors });
  process.stdout.write(`${JSON.stringify({ checked: new Date().toISOString(), ...result }, null, 2)}\n`);
}
