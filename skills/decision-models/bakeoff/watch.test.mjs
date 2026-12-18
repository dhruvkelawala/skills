import assert from 'node:assert/strict';
import { test } from 'node:test';

import { diff } from './watch.mjs';

const contestants = {
  contestants: [
    { id: 'gw-mammoth-1', adapter: 'gateway', model: 'baseten/mammoth-1', provider: 'baseten', pricePerMillionInput: 0.1 },
    { id: 'reax-1.5', adapter: 'systemone', url: 'https://api.decisionmodels.io/v1/systemone', model: 'reax-1.5', pricePerMillionInput: 0.041 },
    { id: 'clef', adapter: 'systemone', url: 'https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/cloudflare/clef', model: 'clef', pricePerMillionInput: 0.24 },
    { id: 'jev-1.16', adapter: 'systemone', url: 'https://api.typesafe.ai/v1/systemone', model: 'jev-1.16.0', pricePerMillionInput: 0.021 },
  ],
  watch: {
    approvedProviders: ['baseten', 'google', 'decisionmodels', 'cloudflare', 'typesafe-ai'],
    acceptedTerms: { decisionmodels: '1.7.0' },
    cloudflarePrefixes: ['@cf/cloudflare/clef'],
    aliases: { 'typesafe:jev-latest': '2026-10-22T02:00:00+00:00', 'decisionmodels:reax-1.5': 'rev-a' },
    skipped: { 'gateway:liquid/d1.2': 'No no-training route.' },
  },
};

const gwModel = (id, input) => ({ id, type: 'evaluation', pricing: { input: String(input / 1e6) } });

function catalogues() {
  return {
    gateway: [gwModel('baseten/mammoth-1', 0.1), gwModel('liquid/d1.2', 0.02), { id: 'openai/gpt-7', type: 'language' }],
    noTraining: [{ model_id: 'baseten/mammoth-1', provider: 'baseten', has_no_training: true }],
    typesafe: [{ name: 'jev-latest', release_date: '2026-10-22T02:00:00+00:00' }],
    decisionmodels: [{ id: 'reax-1.5', kind: 'alias', status: 'available', hf_revision: 'rev-a', min_terms_version: '1.7.0', prices: { USD: { eu: '0.041' } } }],
    cloudflare: [
      { name: '@cf/cloudflare/clef', properties: [{ property_id: 'price', value: [{ unit: 'per M input tokens', price: 0.24 }] }] },
      { name: '@cf/meta/llama-9', properties: [] },
    ],
  };
}

const ids = (group) => group.map((e) => e.key);

test('a week with no change is quiet', () => {
  const out = diff(catalogues(), contestants);
  assert.equal(out.quiet, true, JSON.stringify(out));
});

test('a new decision model is sorted by who can serve it without training on prompts', () => {
  const c = catalogues();
  c.gateway.push(gwModel('google/gemini-decision-3', 0.1), gwModel('newlab/judge-1', 0.05), gwModel('opaque/judge-2', 0.05));
  c.noTraining.push(
    { model_id: 'google/gemini-decision-3', provider: 'google', has_no_training: true },
    { model_id: 'newlab/judge-1', provider: 'newlab', has_no_training: true },
  );
  c.decisionmodels.push({ id: 's1-vision-2', kind: 'pinned', status: 'available', prices: { USD: { eu: '0.046' } } });
  c.cloudflare.push({ name: '@cf/cloudflare/clef-2', properties: [] });
  const out = diff(c, contestants);
  assert.deepEqual(ids(out.newModel), ['gateway:google/gemini-decision-3', 'decisionmodels:s1-vision-2', 'cloudflare:@cf/cloudflare/clef-2']);
  assert.deepEqual(ids(out.newProvider), ['gateway:newlab/judge-1']);
  assert.deepEqual(ids(out.noSafeRoute), ['gateway:opaque/judge-2']);
  assert.equal(out.quiet, false);
});

test('a price that moved away from contestants.json is reported, a rounding difference is not', () => {
  const c = catalogues();
  c.gateway[0] = { ...c.gateway[0], pricing: { input: '0.0000001' } };
  c.decisionmodels[0].prices.USD.eu = '0.05';
  const out = diff(c, contestants);
  assert.deepEqual(out.priceChanged.map((e) => [e.key, e.was, e.now]), [['decisionmodels:reax-1.5', 0.041, 0.05]]);
});

test('a contestant priced per request that gains a per-token price is reported', () => {
  const config = structuredClone(contestants);
  config.contestants[0].pricePerMillionInput = null;
  const out = diff(catalogues(), config);
  assert.deepEqual(out.priceChanged.map((e) => [e.key, e.was, e.now]), [['gateway:baseten/mammoth-1', null, 0.1]]);
});

test('an alias that points somewhere new is reported', () => {
  const c = catalogues();
  c.typesafe[0].release_date = '2026-12-16T09:00:00+00:00';
  c.decisionmodels[0].hf_revision = 'rev-b';
  const out = diff(c, contestants);
  assert.deepEqual(ids(out.aliasMoved), ['typesafe:jev-latest', 'decisionmodels:reax-1.5']);
});

test('a contestant being retired, gone, or needing new terms is reported', () => {
  const c = catalogues();
  c.gateway = c.gateway.filter((m) => m.id !== 'baseten/mammoth-1');
  Object.assign(c.decisionmodels[0], { deprecated: true, retires_at: '2027-01-28', min_terms_version: '1.8.0' });
  const out = diff(c, contestants);
  assert.deepEqual(ids(out.retiring).sort(), ['decisionmodels:reax-1.5', 'gateway:baseten/mammoth-1']);
  assert.deepEqual(ids(out.terms), ['decisionmodels:reax-1.5']);
});

test('a catalogue that could not be read is an error, never a list of retired models', () => {
  const c = catalogues();
  c.gateway = null;
  c.cloudflare = null;
  const out = diff(c, contestants, { errors: ['gateway: HTTP 503', 'cloudflare: CLOUDFLARE_API_TOKEN not set'] });
  assert.deepEqual(out.retiring, []);
  assert.deepEqual(out.errors, ['gateway: HTTP 503', 'cloudflare: CLOUDFLARE_API_TOKEN not set']);
  assert.equal(out.quiet, false);
});
