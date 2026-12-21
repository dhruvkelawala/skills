// Read-only lite.db aggregates for the dashboard. Adapted from Iris's design aggregator.
// It selects counters, names, timings, tokens, costs and thread metadata only. It never selects
// input, output, tool I/O, status_message or the metadata error key.
import { DatabaseSync } from 'node:sqlite';
import { statSync } from 'node:fs';
import { createHash } from 'node:crypto';

const TH = { thrash: 5, grind: 100, poll: 3, multi: 2 };
const LOW_CACHE = 0.8, CACHE_MIN = 1e6;
const J = k => `json_extract(metadata,'$.${k}')`;

function openReadOnly(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  db.exec('PRAGMA query_only = 1; PRAGMA busy_timeout = 5000;');
  return db;
}

export function aggregate(path, { now = Date.now() } = {}) {
  const db = openReadOnly(path);
  try { return build(db, path, now); } finally { db.close(); }
}

function build(db, path, now) {
  const hasTable = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'observations'").get();
  const maxT = (hasTable && db.prepare('SELECT max(start_time) m FROM observations').get().m) || new Date(now).toISOString();
  const end = new Date(maxT);
  const startDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - 44));
  const days = [];
  for (let d = new Date(startDay); d <= end; d = new Date(d.getTime() + 864e5)) days.push(d.toISOString().slice(0, 10));
  const dayIdx = Object.fromEntries(days.map((d, i) => [d, i]));
  const hourStart = end.getTime() - 24 * 3600e3;
  const fromISO = startDay.toISOString();

  const rows = hasTable ? db.prepare(`
    SELECT start_time t, trace_id tr, type, total_cost cost, usage_details u, model col_model,
      ${J('kind')} kind, ${J('session')} s, ${J('runtime')} rt, ${J('project')} proj, ${J('title')} title,
      ${J('branch')} branch, ${J('lineageRoot')} root, ${J('lineageParent')} parent,
      ${J('lineageRelationship')} rel, ${J('creationSource')} src, ${J('model')} model, ${J('effort')} effort,
      ${J('trigger')} trig, ${J('preTokens')} pre, ${J('postTokens')} post, ${J('outcome')} outcome
    FROM observations
    WHERE start_time >= ? AND (type != 'SPAN' OR ${J('kind')} IN ('subagent','stage','skill.finished'))
      AND coalesce(${J('kind')}, '') NOT IN ('request','tool')`).iterate(fromISO) : [];

  const dict = () => { const list = [], map = new Map(); return { list, id(v) { v = v ?? ''; if (!map.has(v)) { map.set(v, list.length); list.push(v); } return map.get(v); } }; };
  const RT = dict(), PROJ = dict(), MODEL = dict(), EFF = dict();
  const cube = new Map(), hcube = new Map();
  // req, costCents, unpriced, in, out, cacheR, cacheW, err, comp, compAuto, compManual, preTok, postTok
  const M = () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const sessions = new Map();
  const hashId = s => createHash('sha1').update(s).digest('hex').slice(0, 8);
  let failedRuns = 0, handoffs = 0;
  const compKnown = { auto: 0, manual: 0, pre: 0, post: 0, n: 0 };
  const errors = [];
  const traceGen = new Map(), traceComp = new Map();
  const cacheWrite = u => (u.input_cache_creation_5m || 0) + (u.input_cache_creation_1h || 0) + (u.input_cache_creation || 0);

  for (const r of rows) {
    const di = dayIdx[r.t.slice(0, 10)]; if (di == null) continue;
    const rt = RT.id(r.rt || 'unknown'), pj = PROJ.id(r.proj || ''), model = r.model || r.col_model || '';
    const isGen = r.kind === 'generation';
    const mi = MODEL.id(isGen ? model : ''), ei = EFF.id(isGen ? (r.effort || '') : '');
    const key = [di, rt, pj, mi, ei].join('|');
    if (!cube.has(key)) cube.set(key, M());
    const c = cube.get(key);
    const ms = Date.parse(r.t), inH = ms > hourStart;
    const hk = inH ? [Math.floor((ms - hourStart) / 3600e3), rt, pj, mi, ei].join('|') : null;
    if (hk && !hcube.has(hk)) hcube.set(hk, M());
    const h = hk ? hcube.get(hk) : null;
    const add = (i, v) => { c[i] += v; if (h) h[i] += v; };
    let s = r.s && sessions.get(r.s);
    if (r.s && !s) {
      s = { id: hashId(r.s), rt: r.rt || 'unknown', proj: r.proj || '', title: '', branch: '', root: r.root || r.s, parent: r.parent || '', rel: r.rel || '', src: r.src || '', models: {}, req: 0, cost: 0, unp: 0, tok: 0, comp: 0, err: 0, first: di, last: di, raw: r.s, inp: 0, cr: 0, cw: 0, ca: 0, cm: 0, pre: 0, post: 0, lastT: r.t };
      sessions.set(r.s, s);
    }
    if (s) {
      if (r.title && !s.title) s.title = r.title; if (r.branch && !s.branch) s.branch = r.branch;
      s.last = Math.max(s.last, di); s.first = Math.min(s.first, di);
      if (r.root) s.root = r.root; if (r.parent) s.parent = r.parent; if (r.rel) s.rel = r.rel; if (r.src) s.src = r.src; if (r.t > s.lastT) s.lastT = r.t;
    }
    if (isGen) {
      const u = JSON.parse(r.u || '{}');
      add(0, 1);
      // Keep fractional cents. Rounding each row would skew known spend for sub-cent requests.
      if (r.cost == null) add(2, 1); else add(1, r.cost * 100);
      add(3, u.input || 0); add(4, u.output || 0); add(5, u.input_cache_read || 0); add(6, cacheWrite(u));
      if (s) {
        s.req++; if (r.cost == null) s.unp++; else s.cost += r.cost;
        s.tok += u.total || 0; s.models[model] = (s.models[model] || 0) + 1; s.inp += u.input || 0; s.cr += u.input_cache_read || 0; s.cw += cacheWrite(u);
      }
      const g = traceGen.get(r.tr) || { n: 0, rt: r.rt || 'unknown', proj: r.proj || '', s: r.s, t: r.t }; g.n++; if (r.t > g.t) g.t = r.t; traceGen.set(r.tr, g);
    } else if (r.kind === 'api-error') {
      add(7, 1); if (s) s.err++;
      errors.push({ t: r.t, rt: r.rt || 'unknown', model: r.model || null, s: r.s });
    } else if (r.kind === 'compaction') {
      add(8, 1); if (r.trig === 'auto') add(9, 1); else if (r.trig) add(10, 1);
      if (r.pre && r.post) { add(11, +r.pre); add(12, +r.post); }
      if (s) { s.comp++; if (r.trig === 'auto') s.ca++; else if (r.trig) s.cm++; if (r.pre && r.post) { s.pre += +r.pre; s.post += +r.post; } }
      const tc = traceComp.get(r.tr) || { n: 0, rt: r.rt || 'unknown', proj: r.proj || '', s: r.s, t: r.t }; tc.n++; if (r.t > tc.t) tc.t = r.t; traceComp.set(r.tr, tc);
      if (r.trig) { compKnown.n++; compKnown[r.trig === 'auto' ? 'auto' : 'manual']++; }
      if (r.pre && r.post) { compKnown.pre += +r.pre; compKnown.post += +r.post; }
    } else if (r.kind === 'handoff') handoffs++;
    else if (r.outcome && /fail|unrecovered/i.test(r.outcome)) failedRuns++;
  }

  // lineage trees
  const trees = new Map();
  for (const s of sessions.values()) { if (!trees.has(s.root)) trees.set(s.root, []); trees.get(s.root).push(s); }
  const treeList = [], sessCompact = [];
  const topModel = o => Object.entries(o).filter(([m]) => m).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  let ti = 0;
  for (const [root, list] of trees) {
    list.sort((a, b) => (a.parent ? 1 : 0) - (b.parent ? 1 : 0) || a.first - b.first);
    const head = list.find(x => x.raw === root) || list.find(x => !x.parent) || list[0];
    const sum = k => list.reduce((a, x) => a + x[k], 0);
    const byRaw = new Map(list.map(x => [x.raw, x]));
    const kid = x => ({ id: x.id, title: (x.title || '').slice(0, 72), rt: x.rt, model: topModel(x.models), rel: x.rel, src: x.src, req: x.req, cost: +x.cost.toFixed(2), unp: x.unp, tok: x.tok, comp: x.comp, err: x.err, last: x.last, depth: x === head ? 0 : (byRaw.has(x.parent) && byRaw.get(x.parent) !== head ? 2 : 1) });
    const t = {
      i: ti, title: (head.title || '').slice(0, 72), proj: head.proj, branch: (head.branch || '').slice(0, 48), rt: head.rt, model: topModel(head.models), src: head.src,
      threads: list.length, req: sum('req'), cost: +sum('cost').toFixed(2), unp: sum('unp'), tok: sum('tok'), comp: sum('comp'), err: sum('err'),
      first: Math.min(...list.map(x => x.first)), last: Math.max(...list.map(x => x.last)), rts: [...new Set(list.map(x => x.rt))],
      kids: list.filter(x => x !== head).sort((a, b) => b.cost - a.cost).slice(0, 8).map(kid)
    };
    t.root = kid(head);
    treeList.push(t);
    for (const x of list) sessCompact.push([RT.id(x.rt), PROJ.id(x.proj), x.first, x.last, ti, Date.parse(x.lastT) > hourStart ? 1 : 0, x.comp]);
    ti++;
  }
  treeList.sort((a, b) => b.cost - a.cost || b.req - a.req);
  const keepTrees = treeList.filter(t => t.req > 0).slice(0, 80);

  // Recent API errors joined to thread titles. Error rows carry no model, so use the thread's most-used model.
  const titleOf = raw => (sessions.get(raw)?.title || '').slice(0, 60);
  const threadModel = raw => topModel(sessions.get(raw)?.models || {}) || null;
  const recentErrors = errors.sort((a, b) => b.t.localeCompare(a.t)).slice(0, 60)
    .map(e => ({ t: e.t, rt: e.rt, model: e.model || threadModel(e.s), modelFromThread: !e.model, thread: titleOf(e.s), proj: sessions.get(e.s)?.proj || '' }));

  // friction: tool span names, levels and counts only
  const cutISO = new Date(hourStart).toISOString();
  const toolRows = hasTable ? db.prepare(`
    SELECT trace_id tr, substr(start_time,1,10) d, start_time > ? h, name, count(*) n, sum(level = 'ERROR') e, max(start_time) lt,
      max(${J('runtime')}) rt, max(${J('project')}) proj, max(${J('session')}) s
    FROM observations WHERE start_time >= ? AND type = 'SPAN' AND ${J('kind')} = 'tool'
    GROUP BY tr, d, h, name`).all(cutISO, fromISO) : [];
  const nameErr = new Map();
  for (const r of toolRows) { const x = nameErr.get(r.name) || { e: 0, n: 0 }; x.e += r.e; x.n += r.n; nameErr.set(r.name, x); }
  const TOOLS = [...nameErr].filter(([, x]) => x.e > 0).sort((a, b) => b[1].e - a[1].e).slice(0, 16).map(([k]) => k);
  const toolIdx = new Map(TOOLS.map((t, i) => [t, i]));
  const fcube = new Map(), tcubeTool = new Map(), traceTool = new Map();
  for (const r of toolRows) {
    const di = dayIdx[r.d]; if (di == null) continue;
    const rt = RT.id(r.rt || 'unknown'), pj = PROJ.id(r.proj || '');
    const k = [di, r.h, rt, pj].join('|');
    const f = fcube.get(k) || [0, 0, 0]; f[0] += r.n; f[1] += r.e; if (r.name === 'clock.sleep') f[2] += r.n; fcube.set(k, f);
    if (toolIdx.has(r.name)) { const tk = k + '|' + toolIdx.get(r.name); const t = tcubeTool.get(tk) || [0, 0]; t[0] += r.n; t[1] += r.e; tcubeTool.set(tk, t); }
    const tt = traceTool.get(r.tr) || { n: 0, e: 0, sl: 0, rt: r.rt || 'unknown', proj: r.proj || '', s: r.s, t: r.lt };
    tt.n += r.n; tt.e += r.e; if (r.name === 'clock.sleep') tt.sl += r.n; if (r.lt > tt.t) tt.t = r.lt; traceTool.set(r.tr, tt);
  }
  // per turn (trace): merge tool, generation and compaction counters
  const turns = new Map();
  const turn = (id, src) => {
    let x = turns.get(id);
    if (!x) { x = { n: 0, e: 0, sl: 0, g: 0, c: 0, rt: src.rt, proj: src.proj, s: src.s, t: src.t }; turns.set(id, x); }
    if (src.t > x.t) x.t = src.t; if (!x.s && src.s) x.s = src.s;
    if ((!x.rt || x.rt === 'unknown') && src.rt) x.rt = src.rt; if (!x.proj && src.proj) x.proj = src.proj;
    return x;
  };
  for (const [id, v] of traceTool) { const x = turn(id, v); x.n += v.n; x.e += v.e; x.sl += v.sl; }
  for (const [id, v] of traceGen) turn(id, v).g += v.n;
  for (const [id, v] of traceComp) turn(id, v).c += v.n;
  const tcube = new Map(), sigTurns = [], thr = new Map();
  for (const [, x] of turns) {
    const di = dayIdx[x.t.slice(0, 10)]; if (di == null) continue;
    const h = x.t > cutISO ? 1 : 0, rt = RT.id(x.rt || 'unknown'), pj = PROJ.id(x.proj || '');
    const k = [di, h, rt, pj].join('|'); const c = tcube.get(k) || [0, 0]; c[0]++; if (x.c) c[1]++; tcube.set(k, c);
    const fl = (x.e >= TH.thrash ? 1 : 0) | (x.g >= TH.grind ? 2 : 0) | (x.sl >= TH.poll ? 4 : 0) | (x.c >= TH.multi ? 8 : 0);
    if (fl) sigTurns.push([di, h, rt, pj, fl, x.e, x.g, x.sl, x.c]);
    if (x.s) {
      const t = thr.get(x.s) || { n: 0, e: 0, sl: 0, maxG: 0, maxC: 0, thrash: 0, grind: 0, poll: 0, multi: 0 };
      t.n += x.n; t.e += x.e; t.sl += x.sl; t.maxG = Math.max(t.maxG, x.g); t.maxC = Math.max(t.maxC, x.c);
      if (fl & 1) t.thrash++; if (fl & 2) t.grind++; if (fl & 4) t.poll++; if (fl & 8) t.multi++;
      thr.set(x.s, t);
    }
  }
  // struggling threads: any friction signal, or low prompt-cache reuse on a thread with real volume
  const struggling = [];
  for (const [raw, s] of sessions) {
    const t = thr.get(raw) || { n: 0, e: 0, sl: 0, maxG: 0, maxC: 0, thrash: 0, grind: 0, poll: 0, multi: 0 };
    const base = s.inp + s.cr + s.cw, rate = base ? s.cr / base : null;
    const fl = (t.thrash ? 1 : 0) | (t.grind ? 2 : 0) | (t.poll ? 4 : 0) | (s.comp >= TH.multi ? 8 : 0) | (rate != null && base >= CACHE_MIN && rate < LOW_CACHE ? 16 : 0);
    if (!fl) continue;
    struggling.push({ id: s.id, title: (s.title || '').slice(0, 72), proj: s.proj, rt: s.rt, fl, te: t.e, tn: t.n, thrash: t.thrash, grind: t.grind, maxG: t.maxG, sl: t.sl, poll: t.poll, comp: s.comp, maxC: t.maxC, cache: rate == null ? null : +rate.toFixed(4), base, req: s.req, cost: +s.cost.toFixed(2), unp: s.unp, last: s.last, h: Date.parse(s.lastT) > hourStart ? 1 : 0 });
  }
  const score = x => x.te + x.grind * 40 + x.sl * 2 + x.comp * 6 + (x.fl & 16 ? 30 : 0);
  struggling.sort((a, b) => score(b) - score(a));
  const compThreads = [...sessions.values()].filter(s => s.comp > 0).sort((a, b) => b.comp - a.comp).slice(0, 80)
    .map(s => ({ id: s.id, title: (s.title || '').slice(0, 72), proj: s.proj, rt: s.rt, comp: s.comp, ca: s.ca, cm: s.cm, pre: s.pre, post: s.post, last: s.last, h: Date.parse(s.lastT) > hourStart ? 1 : 0 }));
  const compDist = {};
  for (const s of sessions.values()) if (s.comp) { const b = s.comp >= 10 ? '10+' : s.comp >= 4 ? '4-9' : s.comp >= 2 ? '2-3' : '1'; compDist[b] = (compDist[b] || 0) + 1; }

  const flat = m => [...m].map(([k, v]) => [...k.split('|').map(Number), ...v]);
  const cents = rows => rows.map(r => { r[6] = Math.round(r[6] * 1e4) / 1e4; return r; });
  return {
    generatedAt: new Date(now).toISOString(), maxT, empty: !hasTable || sessions.size + toolRows.length === 0,
    days, hourStart: new Date(hourStart).toISOString(),
    dims: { rt: RT.list, proj: PROJ.list, model: MODEL.list, effort: EFF.list },
    cube: cents(flat(cube)), hcube: cents(flat(hcube)),
    sessions: sessCompact, trees: keepTrees, treeCount: treeList.length,
    recentErrors, errTotal: errors.length, handoffs, failedRuns, compKnown,
    friction: {
      th: { ...TH, lowCache: LOW_CACHE, cacheMin: CACHE_MIN }, tools: TOOLS,
      fcube: flat(fcube), tool: flat(tcubeTool), tcube: flat(tcube),
      turns: sigTurns, threads: struggling, threadCount: struggling.length, compThreads, compDist
    },
    db: { bytes: statSync(path).size }
  };
}
