'use strict';
/* ===== Life Book v1 — data layer, views, actions. Local-first (IndexedDB). ===== */
const $ = (s, e = document) => e.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? 0 : n; };
const today = () => new Date().toLocaleDateString('sv');
const addDays = (d, n) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('sv'); };
const diffDays = (a, b) => Math.round((new Date(a + 'T12:00') - new Date(b + 'T12:00')) / 864e5);
const shiftM = (ym, n) => new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + n, 1).toLocaleDateString('sv').slice(0, 7);
const fmt = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

/* ---------- Data layer (the only code that touches IndexedDB; sync can plug in here later) ---------- */
const DBV = 2; // bump + add a migration step in onupgradeneeded when the shape changes
const STORES = ['chapters', 'quests', 'tasks', 'habits', 'habitLogs', 'energy', 'events', 'spend', 'earn', 'recurring', 'thoughts', 'emotions', 'meta'];
let db, S = {}, view = { v: 'home' };
const DB = {
  open: () => new Promise((ok, no) => {
    const r = indexedDB.open('lifebook', DBV);
    r.onupgradeneeded = e => { STORES.forEach(s => { if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); }); /* if(e.oldVersion<2){...migrate} */ };
    r.onsuccess = () => { db = r.result; ok(); };
    r.onerror = () => no(r.error);
  }),
  req: (s, m, ...a) => new Promise((ok, no) => { const q = db.transaction(s, 'readwrite').objectStore(s)[m](...a); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }),
  async load() { for (const s of STORES) S[s] = await DB.req(s, 'getAll'); S.meta = S.meta[0] || null; },
  async put(s, o) {
    o.id = o.id || uid(); o.updatedAt = Date.now();
    if (s === 'meta') S.meta = o; else { const i = S[s].findIndex(x => x.id === o.id); i < 0 ? S[s].push(o) : S[s][i] = o; }
    await DB.req(s, 'put', o); return o;
  },
  async replace(d) { for (const s of STORES) { await DB.req(s, 'clear'); for (const o of [].concat(d[s] || [])) await DB.req(s, 'put', o); } }
};
const live = s => S[s].filter(x => !x.deleted);
const vis = () => live('chapters').filter(c => !c.hidden).sort((a, b) => a.o - b.o);
const ch = id => S.chapters.find(c => c.id === id) || { id: '', name: '', color: '#8b8fa0', dp: 0 };

/* ---------- Defaults (all editable later in Settings → Customize) ---------- */
const SEED = [['health', 'Health', '#8BD36A', 5, '🌿'], ['mind', 'Mental Health', '#FFA6C9', 5, '💭'], ['people', 'Relationships', '#FF9C7A', 4, '💞'], ['work', 'Work', '#3BAEFF', -8, '💼'], ['learn', 'Learning', '#FFD95A', -3, '📚'], ['chores', 'Chores & Cleaning', '#E8B88A', -5, '🧹'], ['fin', 'Finances', '#A5D63F', -2, '💰'], ['spirit', 'Spiritual', '#C07BFF', 6, '🕯️'], ['goals', 'Goals', '#A9AACB', 0, '🎯']];
const HAB = [['health', 'Drink water', 'good', 2, '💧'], ['health', 'Move my body', 'good', 5, '🏃'], ['spirit', 'Sit quietly', 'good', 5, '🧘'], ['people', 'Reach out to someone', 'good', 4, '💬'], ['work', 'Deep focus block', 'good', -5, '🎯'], ['mind', 'Doomscrolling', 'bad', -3, '📱']];

/* ---------- Energy ---------- */
async function setE(v, cause, c) {
  v = Math.max(0, Math.min(100, Math.round(v))); const m = S.meta, d = v - m.e;
  m.e = v; m.daily[today()] = v;
  if (d) await DB.put('energy', { t: Date.now(), cause, delta: d, value: v, ch: c || '' });
  await DB.put('meta', m); paintBat(d);
}
function paintBat(d, v = S.meta.e) {
  const f = $('#fill'); f.style.width = v + '%'; f.style.background = v < 30 ? 'var(--low)' : v < 65 ? 'var(--mid)' : 'var(--hi)';
  $('#ev').textContent = v; $('#bar').setAttribute('aria-valuenow', v);
  if (d) { const p = $('#dl'); p.textContent = (d > 0 ? '+' : '') + d; p.className = ''; void p.offsetWidth; p.className = 'go'; }
}

const EMJ = ['💧','🏃','🧘','📖','🛏️','🍎','🚿','🦷','🌿','🎨','📵','💬','🎯','📱','🍬','✨','🌙','☀️','💪','🧠','❤️','🎵','🧹','💰','📞','✍️','🌱','☕','🐾','🏠','🎓','🕯️','💼','📚','💞','💭'];
/* ---------- Dialog form helper ---------- */
function ask(title, F) {
  return new Promise(r => {
    const d = $('#dlg');
    d.innerHTML = `<form method="dialog"><h3 class="ser">${title}</h3>${F.map(f => {
      const v = esc(f.val ?? ''); let i;
      if (f.type === 'select') i = `<select name="${f.k}">${f.opts.map(([a, b]) => `<option value="${esc(a)}"${a == f.val ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
      else if (f.type === 'area') i = `<textarea name="${f.k}" rows="4">${v}</textarea>`;
      else if (f.type === 'list') i = `<input name="${f.k}" value="${v}" list="dl${f.k}"><datalist id="dl${f.k}">${f.opts.map(o => `<option value="${esc(o)}">`).join('')}</datalist>`;
      else if (f.type === 'emoji') i = `<input name="${f.k}" value="${v}" maxlength="8"><div class="emj">${EMJ.map(x => `<button type="button" onclick="this.form.elements['${f.k}'].value='${x}'">${x}</button>`).join('')}</div>`;
      else i = `<input name="${f.k}" type="${f.type || 'text'}" value="${v}"${f.dec ? ' inputmode="decimal"' : ''}>`;
      return `<label>${f.l}${i}</label>`;
    }).join('')}<div class="btns"><button value="ok" class="pri">Save</button><button value="x" formnovalidate>Cancel</button></div></form>`;
    d.returnValue = '';
    d.onclose = () => { if (d.returnValue !== 'ok') return r(null); const o = {}; new FormData(d.querySelector('form')).forEach((v, k) => o[k] = v); r(o); };
    d.showModal();
  });
}
const coerce = (F, r) => { const o = {}; F.forEach(f => { if (f.k in r) o[f.k] = f.n ? num(r[f.k]) : r[f.k]; }); if (o.cat2 !== undefined) { if (String(o.cat2).trim()) o.cat = o.cat2.trim(); delete o.cat2; } return o; };
const chOpts = () => live('chapters').sort((a, b) => a.o - b.o).map(c => [c.id, c.name]);
const catNames = () => [...new Set(['Food', 'Home', 'Transport', 'Health', 'Fun', 'Other', ...live('spend').map(x => x.cat)])];
const thoughtCats = () => [...new Set([...S.meta.cats, ...live('thoughts').map(x => x.cat)])];
const PT = 'Points (− drains, + restores)';
const FIELDS = {
  quests: () => [{ k: 'title', l: 'Quest' }, { k: 'emoji', l: 'Symbol', type: 'emoji' }, { k: 'pts', l: 'Bonus points when finished (optional)', n: 1, val: 0 }, { k: 'state', l: 'State', type: 'select', opts: [['active', 'Active'], ['resting', 'Resting (paused, no pressure)'], ['done', 'Done']] }],
  tasks: () => [{ k: 'title', l: 'Task' }, { k: 'chapter', l: 'Chapter', type: 'select', opts: chOpts() }, { k: 'pts', l: PT, n: 1 }, { k: 'due', l: 'Due (optional)', type: 'date' }],
  habits: o => [{ k: 'name', l: 'Habit' }, { k: 'emoji', l: 'Symbol', type: 'emoji' }, { k: 'color', l: 'Colour', type: 'color', val: (o && o.color) || ch((o && o.chapter) || S.meta.cur).color }, { k: 'kind', l: 'Kind', type: 'select', opts: [['good', 'Good: build it'], ['bad', 'Bad: notice it']] }, { k: 'chapter', l: 'Chapter', type: 'select', opts: chOpts() }, { k: 'pts', l: PT, n: 1 }],
  thoughts: () => [{ k: 'text', l: 'Thought', type: 'area' }, { k: 'cat', l: 'Category', type: 'select', opts: thoughtCats().map(c => [c, c]), val: 'Idea' }, { k: 'cat2', l: 'Or a new category (optional)' }, { k: 'chapter', l: 'Chapter (optional)', type: 'select', opts: [['', 'None'], ...chOpts()] }, { k: 'archived', l: 'Where?', type: 'select', opts: [['', 'On my page'], ['1', 'Archived']] }],
  events: () => [{ k: 'title', l: 'What' }, { k: 'emoji', l: 'Symbol (optional)', type: 'emoji' }, { k: 'date', l: 'Date', type: 'date', val: today() }, { k: 'time', l: 'Time (optional)', type: 'time' }, { k: 'kind', l: 'Type', type: 'select', opts: [['', 'Appointment'], ['deadline', 'Deadline']] }, { k: 'chapter', l: 'Chapter', type: 'select', opts: chOpts() }],
  spend: () => [{ k: 'amount', l: 'Amount €', n: 1, dec: 1 }, { k: 'cat', l: 'Category', type: 'list', opts: catNames() }, { k: 'date', l: 'Date', type: 'date', val: today() }, { k: 'note', l: 'Note (optional)' }, { k: 'chapter', l: 'Chapter tag (optional)', type: 'select', opts: [['', 'None'], ...chOpts()] }],
  earn: () => [{ k: 'amount', l: 'Amount €', n: 1, dec: 1 }, { k: 'source', l: 'Source' }, { k: 'date', l: 'Date', type: 'date', val: today() }, { k: 'note', l: 'Note (optional)' }],
  recurring: () => [{ k: 'name', l: 'Name' }, { k: 'amount', l: 'Amount €', n: 1, dec: 1 }, { k: 'date', l: 'Next renewal', type: 'date', val: today() }],
  chapters: () => [{ k: 'name', l: 'Name' }, { k: 'emoji', l: 'Symbol', type: 'emoji' }, { k: 'color', l: 'Colour', type: 'color' }, { k: 'dp', l: 'Default points for new items', n: 1 }, { k: 'hidden', l: 'Visibility', type: 'select', opts: [['', 'Visible'], ['1', 'Hidden']] }]
};
async function add(s, def = {}) {
  const F = FIELDS[s](def), r = await ask('New', F.map(f => ({ ...f, val: def[f.k] ?? f.val })));
  if (!r || !String(r[F[0].k]).trim()) return;
  const o = { ...def, ...coerce(F, r) }; if (s === 'quests') o.items = [];
  return DB.put(s, o);
}
async function edit(s, id) {
  const o = S[s].find(x => x.id === id), F = [...FIELDS[s](o), { k: '_x', l: 'Remove?', type: 'select', opts: [['', 'Keep'], ['1', 'Remove']] }];
  const r = await ask('Edit', F.map(f => ({ ...f, val: o[f.k] ?? f.val })));
  if (!r) return;
  if (r._x) { await DB.put(s, { ...o, deleted: true }); toast('Removed', async () => { await DB.put(s, { ...o, deleted: false }); render(); }); return; }
  await DB.put(s, { ...o, ...coerce(F, r) });
}

/* ---------- Derived helpers ---------- */
const money = n => S.meta.hide ? '•••' : fmt.format(n);
const sum = a => a.reduce((s, x) => s + x.amount, 0);
const pts = n => n ? `<em class="pt ${n > 0 ? 'up' : 'dn'}">${n > 0 ? '+' : ''}${n}</em>` : '';
const mat = () => { const m = S.meta; if (!m.mat || m.mat.d !== today()) m.mat = { d: today(), items: [] }; return m.mat; };
function activity() {
  const a = [];
  live('tasks').forEach(t => t.done && a.push({ d: t.doneDay, ch: t.chapter, n: t.title }));
  live('quests').forEach(q => q.items.forEach(i => i.done && a.push({ d: i.doneDay, ch: q.chapter, n: i.t })));
  live('habitLogs').forEach(l => { const h = S.habits.find(x => x.id === l.habit); if (h && !h.deleted && h.kind === 'good') a.push({ d: l.day, ch: h.chapter, n: h.name }); });
  return a;
}
const overdue = () => [...live('tasks').filter(t => !t.done && !t.kept && t.due && t.due < today()).map(o => ({ s: 'tasks', o, n: o.title })), ...live('events').filter(e => isDl(e) && !e.done && !e.kept && e.date < today()).map(o => ({ s: 'events', o, n: o.title }))];
const dayItems = d => [
  ...live('events').filter(e => e.date === d).map(e => ({ t: (e.emoji ? e.emoji + ' ' : '') + e.title, time: e.time || '', c: isDl(e) ? '#8b8fa0' : ch(e.chapter).color, s: 'events', id: e.id })),
  ...live('tasks').filter(t => t.due === d && !t.done).map(t => ({ t: t.title, time: '', c: ch(t.chapter).color, s: 'tasks', id: t.id }))
].sort((a, b) => (a.time || '99:99') < (b.time || '99:99') ? -1 : 1);
const streakOf = h => { const d = [...new Set(live('habitLogs').filter(l => l.habit === h.id).map(l => l.day))].sort().reverse(); let n = d.length ? 1 : 0; for (let i = 1; i < d.length && diffDays(d[i - 1], d[i]) === 1; i++) n++; return { n, paused: d.length && diffDays(today(), d[0]) > 1 }; };

/* ---------- Reusable row pieces ---------- */
const taskRow = t => `<div class="row" data-a="tk" data-id="${t.id}" style="--c:${ch(t.chapter).color}"><span class="chk${t.done ? ' on' : ''}"></span><span class="g">${esc(t.title)}${t.due ? `<small>${t.due}</small>` : ''}</span>${pts(t.pts)}<button class="ic" data-a="ed" data-s="tasks" data-id="${t.id}">⋯</button></div>`;
const habRow = h => {
  const L = live('habitLogs').filter(l => l.habit === h.id), t = today(), c = h.color || ch(h.chapter).color;
  if (h.kind === 'good') { const s = streakOf(h); return `<div class="row" data-a="hb" data-id="${h.id}" style="--c:${c}"><span class="chk${L.some(l => l.day === t) ? ' on' : ''}"></span><span class="g">${esc(h.emoji || '')} ${esc(h.name)}<small>${s.n ? `${s.n}-day streak${s.paused ? ' (paused, waiting for you)' : ''}` : 'ready when you are'}</small></span>${pts(h.pts)}<button class="ic" data-a="ed" data-s="habits" data-id="${h.id}">⋯</button></div>`; }
  const ds = [...new Set(L.map(l => l.day))].sort(), w = L.filter(l => diffDays(t, l.day) < 7).length, p = L.filter(l => { const x = diffDays(t, l.day); return x >= 7 && x < 14; }).length, since = ds.length ? diffDays(t, ds[ds.length - 1]) : null;
  let best = since || 0; for (let i = 1; i < ds.length; i++) best = Math.max(best, diffDays(ds[i], ds[i - 1]));
  return `<div class="row" style="--c:${c}"><span class="g">${esc(h.emoji || '')} ${esc(h.name)}<small>${w} this week · ${p} last week · ${since === null ? 'no entries yet' : since + ' days since last'} · longest stretch ${best}d</small></span><button class="pill" data-a="hb" data-id="${h.id}">It happened</button><button class="ic" data-a="ed" data-s="habits" data-id="${h.id}">⋯</button></div>`;
};
const spark = (v, lo, hi, c = 'var(--ac)') => v.length < 2 ? '<p class="mu">A line appears once there are two or more days of data.</p>' : `<svg viewBox="0 0 320 90" class="sp"><polyline fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round" points="${v.map((y, i) => `${(i / (v.length - 1) * 308 + 6).toFixed(1)},${(84 - (y - lo) / ((hi - lo) || 1) * 78).toFixed(1)}`).join(' ')}"/></svg>`;
const bars = (rows, f = x => x) => { const mx = Math.max(...rows.map(r => Math.abs(r[1])), 1); return rows.map(([k, v, c]) => `<div class="bar" style="--c:${c || 'var(--ac)'}"><span>${esc(k)}</span><div class="pg"><i style="width:${Math.abs(v) / mx * 100}%"></i></div><b>${f(v)}</b></div>`).join('') || '<p class="mu">Nothing yet. This fills in as you use the app.</p>'; };

/* ---------- Views ---------- */
const V = {}, A = {};
V.home = () => `<div class="pages">${LEAVES.map((f, i) => `<section class="leaf" data-i="${i}">${f()}</section>`).join('')}</div><div class="dots">${LEAVES.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>`;
V.quick = () => {
  const ev = dayItems(today()), hs = live('habits');
  return `<h1>⚡ Quick</h1><h2>Today</h2><div class="card">${ev.map(i => `<div class="row2" style="--c:${i.c}"><i class="dot"></i><span class="g">${esc(i.t)}${i.time ? `<small>${i.time}</small>` : ''}</span></div>`).join('') || '<p class="mu">No appointments today.</p>'}</div>
<h2>Habits</h2><div class="card">${hs.map(habRow).join('') || '<p class="mu">No habits yet.</p>'}</div>
<button class="wide pri" data-a="qs">+ Quick spend</button>`;
};
V.ch = () => {
  const side = view.id === 'chores', c = side ? ch('chores') : (vis().find(x => x.id === (view.id || S.meta.cur)) || vis()[0]); view.id = c.id; if (!side) S.meta.cur = c.id;
  const Q = live('quests').filter(x => x.chapter === c.id), dn = activity().filter(a => a.ch === c.id && a.d === today());
  const qc = x => { const n = x.items.filter(i => i.done).length, p = x.items.length ? n / x.items.length * 100 : x.state === 'done' ? 100 : 0; return `<div class="card"><div class="row2"><b class="ser g">${esc(x.emoji || '')} ${esc(x.title)}</b>${pts(x.pts)}<button class="ic" data-a="ed" data-s="quests" data-id="${x.id}">⋯</button></div><div class="pg"><i style="width:${p}%"></i></div>${x.items.map(i => `<div class="row" data-a="qi" data-id="${x.id}" data-i="${i.id}"><span class="chk${i.done ? ' on' : ''}"></span><span class="g">${esc(i.t)}</span>${pts(i.pts)}<button class="ic" data-a="qe" data-id="${x.id}" data-i="${i.id}">⋯</button></div>`).join('')}<button class="wide" data-a="qa" data-id="${x.id}">+ Checklist item</button></div>`; };
  const other = st => { const l = Q.filter(x => x.state === st); return l.length ? `<details><summary class="mu" style="min-height:44px;line-height:44px">${st === 'resting' ? 'Resting' : 'Finished'} (${l.length})</summary>${l.map(qc).join('')}</details>` : ''; };
  return `<div style="--c:${c.color}">${side ? '<button class="back" data-a="go" data-v="acct">‹ Account</button>' : `<div class="ctabs">${vis().map(x => `<button class="chip${x.id === c.id ? ' on' : ''}" style="--c:${x.color}" data-a="cs" data-id="${x.id}">${esc(x.emoji || '')} ${esc(x.name)}</button>`).join('')}</div>`}<h1>${esc(c.emoji || '')} ${esc(c.name)}</h1>
<p class="done">${dn.length ? 'Done here today: ' + esc(dn.slice(-3).map(a => a.n).join(' · ')) : 'Nothing written here yet today, and that is fine.'}</p>

<h2>Quests</h2>${Q.filter(x => x.state === 'active').map(qc).join('') || '<p class="mu">No active quests.</p>'}<button class="wide" data-a="add" data-s="quests" data-ch="${c.id}">+ Quest</button>${other('resting')}${other('done')}
<h2>Tasks</h2><div class="card">${live('tasks').filter(t => t.chapter === c.id && !t.done).map(taskRow).join('') || '<p class="mu">No open tasks.</p>'}<button class="wide" data-a="add" data-s="tasks" data-ch="${c.id}">+ Task</button></div>${chapterThoughts(c)}</div>`;
};
let FM = today().slice(0, 7), FT = 'ov';
const mnav = () => `<div class="row2"><button class="ic" data-a="fm" data-n="-1">‹</button><b class="ser">${new Date(FM + '-01T12:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</b><button class="ic" data-a="fm" data-n="1">›</button></div>`;
A.ft = d => { FT = d.k; render(); };
V.fin = () => {
  const m = S.meta, F = m.fin, t = today(), sp = live('spend').filter(x => x.date.startsWith(FM)), er = live('earn').filter(x => x.date.startsWith(FM)), s = sum(sp), e = sum(er), mx = Math.max(s, e, 1), by = {};
  sp.forEach(x => by[x.cat] = (by[x.cat] || 0) + x.amount);
  const head = `<div class="row2"><h1>💰 Finances</h1><button class="pill" data-a="set" data-k="hide">${m.hide ? 'Show amounts' : 'Hide amounts'}</button></div><div class="chips">${[['ov', 'Overview'], ['led', 'Ledger'], ['rec', 'Recurring']].map(([k, l]) => `<button class="chip${FT === k ? ' on' : ''}" data-a="ft" data-k="${k}">${l}</button>`).join('')}</div>`;
  if (FT === 'led') {
    const rows = [...sp.map(x => ({ ...x, ty: '−', s: 'spend', c: x.cat })), ...er.map(x => ({ ...x, ty: '+', s: 'earn', c: x.source }))].sort((a, b) => a.date < b.date ? 1 : -1);
    return head + `<div class="card">${mnav()}</div><div class="xl"><table><thead><tr><th>Date</th><th></th><th>Category</th><th>Note</th><th class="n">€</th></tr></thead><tbody>${rows.map(r => `<tr data-a="ed" data-s="${r.s}" data-id="${r.id}"><td>${r.date.slice(5)}</td><td>${r.ty}</td><td>${esc(r.c)}</td><td>${esc(r.note || '')}</td><td class="n">${money(r.amount)}</td></tr>`).join('') || '<tr><td colspan="5">Nothing this month.</td></tr>'}</tbody><tfoot><tr><td colspan="4">Earned − spent</td><td class="n">${money(e - s)}</td></tr></tfoot></table></div>
<div class="grid"><button class="pri" data-a="add" data-s="spend">+ Spend</button><button data-a="add" data-s="earn">+ Earn</button></div><button class="wide" data-a="csv">Export everything as a spreadsheet (CSV)</button>`;
  }
  if (FT === 'rec') return head + `<div class="card">${live('recurring').sort((a, b) => a.date < b.date ? -1 : 1).map(r => `<div class="row" data-a="ed" data-s="recurring" data-id="${r.id}"><span class="g">${esc(r.name)}<small>renews ${r.date}</small></span><b>${money(r.amount)}</b></div>`).join('') || '<p class="mu">No recurring costs yet.</p>'}<button class="wide" data-a="add" data-s="recurring">+ Recurring cost</button></div>`;
  const cats = Object.entries(by).sort((a, b) => b[1] - a[1]), months = [...Array(6)].map((_, i) => shiftM(t.slice(0, 7), i - 5)), sh = m.savHist.map(x => x.v);
  return head + `<div class="card">${mnav()}<p>Earned <b>${money(e)}</b> · Spent <b>${money(s)}</b></p><div class="pg"><i style="width:${e / mx * 100}%"></i></div><div class="pg"><i style="width:${s / mx * 100}%;background:var(--mid)"></i></div></div>
<h2>Savings</h2><div class="card"><div class="pg"><i style="width:${F.target ? Math.min(100, F.savings / F.target * 100) : 0}%;background:var(--hi)"></i></div><p class="mu">${money(F.savings)} of ${money(F.target)} · expected income ${money(F.income)} / month</p><button class="wide" data-a="stand">Update my numbers</button></div>
<div class="grid"><button class="pri" data-a="add" data-s="spend">+ Spend</button><button data-a="add" data-s="earn">+ Earn</button></div>
<h2>Where it went</h2><div class="card">${bars(cats.map(([k, v]) => [k, v, 'var(--mid)']), money)}</div>
<h2>Earned vs spent</h2><div class="card">${months.map(mm => bars([[mm.slice(2), sum(live('earn').filter(x => x.date.startsWith(mm))), 'var(--hi)'], ['', sum(live('spend').filter(x => x.date.startsWith(mm))), 'var(--mid)']], money)).join('')}</div>
<h2>Savings over time</h2><div class="card">${spark(sh, Math.min(...sh), Math.max(...sh), 'var(--hi)')}</div>`;
};
A.csv = () => {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`, L = [['date', 'type', 'category', 'amount', 'note', 'chapter'].join(',')];
  [...live('spend').map(x => [x.date, 'spend', x.cat, x.amount, x.note, x.chapter]), ...live('earn').map(x => [x.date, 'earn', x.source, x.amount, x.note, ''])].sort((a, b) => a[0] < b[0] ? -1 : 1).forEach(r => L.push(r.map(q).join(',')));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + L.join('\n')], { type: 'text/csv' })); a.download = `lifebook-finances-${today()}.csv`; a.click();
};
let CM = today().slice(0, 7), CD = today();
const isDl = e => e.admin || e.kind === 'deadline';
V.cal = () => {
  const [y, m] = CM.split('-').map(Number), off = (new Date(y, m - 1, 1).getDay() + 6) % 7, n = new Date(y, m, 0).getDate(), od = overdue().length; let cells = '';
  for (let i = 0; i < off; i++) cells += '<i></i>';
  for (let d = 1; d <= n; d++) { const ds = `${CM}-${String(d).padStart(2, '0')}`; cells += `<button class="day${ds === CD ? ' sel' : ''}${ds === today() ? ' now' : ''}" data-a="cd" data-d="${ds}">${d}<span>${dayItems(ds).slice(0, 4).map(i => `<u style="background:${i.c}"></u>`).join('')}</span></button>`; }
  const D = live('events').filter(e => isDl(e) && !e.done).sort((a, b) => a.date < b.date ? -1 : 1);
  return `<h1>📅 Calendar</h1><div class="card"><div class="row2"><button class="ic" data-a="cm" data-n="-1">‹</button><b class="ser">${new Date(CM + '-01T12:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</b><button class="ic" data-a="cm" data-n="1">›</button></div><div class="cal">${'MTWTFSS'.split('').map(x => `<b>${x}</b>`).join('')}${cells}</div></div>
<h2>${new Date(CD + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</h2><div class="card">${dayItems(CD).map(i => `<div class="row" data-a="ed" data-s="${i.s}" data-id="${i.id}" style="--c:${i.c}"><i class="dot"></i><span class="g">${esc(i.t)}${i.time ? `<small>${i.time}</small>` : ''}</span></div>`).join('') || '<p class="mu">Free day.</p>'}<button class="wide" data-a="add" data-s="events" data-date="${CD}">+ Event</button></div>
${od ? `<button class="wide" data-a="tri0">${od} overdue: sort them out</button>` : ''}<h2>Deadlines</h2><div class="card">${D.map(e => `<div class="row" data-a="evd" data-id="${e.id}"><span class="chk"></span><span class="g">${esc(e.emoji || '')} ${esc(e.title)}<small>${e.date}${e.time ? ' · ' + e.time : ''}</small></span><button class="ic" data-a="ed" data-s="events" data-id="${e.id}">⋯</button></div>`).join('') || '<p class="mu">No open deadlines.</p>'}</div>`;
};
let TF = '';
V.thoughts = () => {
  const ar = TF === 'archive', L = live('thoughts').filter(x => ar ? x.archived : !x.archived && (!TF || (TF === '★' ? x.star : TF === 'pop' ? x.pop : x.cat === TF))).sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || b.t - a.t);
  const chip = (f, l) => `<button class="chip${TF === f ? ' on' : ''}" data-a="fl" data-f="${esc(f)}">${esc(l)}</button>`;
  return `<h1>💭 Thoughts</h1><div class="chips">${chip('', 'All')}${chip('★', '★ Starred')}${chip('pop', 'Pop-ups')}${chip('archive', 'Archive')}${thoughtCats().map(c => chip(c, c)).join('')}</div>
<p class="mu" style="font-size:13px">Swipe left for ${ar ? 'restore' : 'archive'} or delete. Swipe right to move.</p>
${L.map(x => `<div class="swrap"><div class="swact l"><button class="mv" data-a="thM" data-id="${x.id}">Move</button></div><div class="swact r"><button class="ar" data-a="thA" data-id="${x.id}">${ar ? 'Restore' : 'Archive'}</button><button class="dng" data-a="thD" data-id="${x.id}">Delete</button></div><div class="card swipe" data-id="${x.id}"><p>${esc(x.text).replace(/\n/g, '<br>')}</p><small>${esc(x.cat)}${x.chapter ? ' · ' + esc(ch(x.chapter).name) : ''} · ${new Date(x.t).toLocaleDateString('en-GB')}</small><div class="row2"><span><button class="ic" data-a="tf" data-k="star" data-id="${x.id}" style="color:${x.star ? 'var(--mid)' : ''}">★</button><button class="ic" data-a="tf" data-k="pin" data-id="${x.id}" style="color:${x.pin ? 'var(--ac)' : ''}">⚑</button><button class="pill" data-a="tf" data-k="pop" data-id="${x.id}" style="${x.pop ? 'background:var(--ac);color:#111' : ''}">${x.pop ? 'Can pop up' : 'Pop up?'}</button></span><button class="ic" data-a="ed" data-s="thoughts" data-id="${x.id}">⋯</button></div></div></div>`).join('') || '<p class="mu">Nothing here yet.</p>'}
<button class="wide pri" data-a="add" data-s="thoughts">+ Thought</button>`;
};
V.stats = () => {
  const t = today(), D = S.meta.daily, days = [...Array(30)].map((_, i) => addDays(t, i - 29)).filter(d => D[d] !== undefined), E = S.energy.filter(e => diffDays(t, new Date(e.t).toLocaleDateString('sv')) < 30);
  const g = {}; E.filter(e => e.cause !== 'manual' && !e.cause.startsWith('undo')).forEach(e => g[e.cause] = (g[e.cause] || 0) + e.delta);
  const gl = Object.entries(g), drains = gl.filter(x => x[1] < 0).sort((a, b) => a[1] - b[1]).slice(0, 5), rest = gl.filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const cons = vis().map(c => { const hs = live('habits').filter(h => h.chapter === c.id && h.kind === 'good'); if (!hs.length) return null; const n = live('habitLogs').filter(l => hs.some(h => h.id === l.habit) && diffDays(t, l.day) < 14).length; return [c.name, Math.min(100, n / (hs.length * 14) * 100), c.color]; }).filter(Boolean);
  const act = activity().filter(a => diffDays(t, a.d) < 30), bal = vis().map(c => [c.name, act.filter(a => a.ch === c.id).length, c.color]);
  const by = {}; live('spend').filter(x => x.date.startsWith(FM)).forEach(x => by[x.cat] = (by[x.cat] || 0) + x.amount);
  const months = [...Array(6)].map((_, i) => shiftM(today().slice(0, 7), i - 5)), sh = S.meta.savHist.map(x => x.v);
  return `<h1>Stats</h1>${feelings()}<h2>Energy, last 30 days</h2><div class="card">${spark(days.map(d => D[d]), 0, 100)}</div>
<h2>What costs me most</h2><div class="card">${bars(drains.map(([k, v]) => [k, v, 'var(--low)']))}</div>
<h2>What restores me</h2><div class="card">${bars(rest.map(([k, v]) => [k, v, 'var(--hi)']))}</div>
<h2>Points, 30 days</h2><div class="card">${bars([['Restored', E.filter(e => e.delta > 0).reduce((s, e) => s + e.delta, 0), 'var(--hi)'], ['Spent', E.filter(e => e.delta < 0).reduce((s, e) => s + e.delta, 0), 'var(--low)']])}</div>
<h2>Habit consistency, 14 days</h2><div class="card">${bars(cons, x => Math.round(x) + '%')}</div>
<h2>Where my attention went, 30 days</h2><div class="card">${bars(bal)}</div>`;
};
V.sheet = () => {
  const t = today(), A = activity(), wk = A.filter(a => diffDays(t, a.d) < 7).length, pw = A.filter(a => { const x = diffDays(t, a.d); return x >= 7 && x < 14; }).length, F = S.meta.fin;
  const vals = Object.entries(S.meta.daily).filter(([d]) => diffDays(t, d) < 30).map(e => e[1]), avg = vals.length ? Math.round(vals.reduce((a, b) => a + b) / vals.length) : S.meta.e;
  const st = live('habits').filter(h => h.kind === 'good').map(h => [h.name, streakOf(h).n]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const prog = vis().map(c => { const q = live('quests').filter(x => x.chapter === c.id); return [c.name, q.length ? q.filter(x => x.state === 'done').length / q.length * 100 : 0, c.color]; });
  return `<h1>Me</h1><div class="card"><p class="ser" style="font-size:20px">${wk} things written this week${wk >= pw ? '. Steady or growing.' : '. A quieter week, and rest counts too.'}</p><p class="mu">Average energy, 30 days: <b>${avg}</b></p></div>
<h2>Chapters</h2><div class="card">${bars(prog, x => Math.round(x) + '%')}</div>
<h2>Streaks that wait for me</h2><div class="card">${st.map(([k, n]) => `<div class="row2"><span>${esc(k)}</span><b>${n} days</b></div>`).join('') || '<p class="mu">Your first streak starts with one tap.</p>'}</div>`;
};
V.set = () => {
  const m = S.meta, L = { auto: 'Follow phone', light: 'Light', dark: 'Dark' }, P = { daily: 'Once a day', open: 'Every time I open', off: 'Off' };
  return `<h1>Settings</h1><div class="card">
<div class="row" data-a="nm"><span class="g">My name on the cover</span><b>${esc(m.name)}</b></div>
<div class="row" data-a="set" data-k="theme"><span class="g">Theme</span><b>${L[m.theme]}</b></div>
<div class="row" data-a="set" data-k="rm"><span class="g">Reduced motion</span><b>${m.rm ? 'On' : 'Off'}</b></div>
<div class="row" data-a="set" data-k="hide"><span class="g">Hide amounts</span><b>${m.hide ? 'On' : 'Off'}</b></div>
<div class="row" data-a="set" data-k="pop"><span class="g">Thought pop-ups</span><b>${P[m.pop]}</b></div></div>
<h2>Customize chapters</h2><div class="card">${S.chapters.filter(c => !c.deleted).sort((a, b) => a.o - b.o).map(c => `<div class="row" data-a="ed" data-s="chapters" data-id="${c.id}" style="--c:${c.color}"><i class="sw"></i><span class="g">${esc(c.emoji || '')} ${esc(c.name)}<small>${c.id === 'chores' || c.id === 'fin' ? 'side tool' : c.hidden ? 'hidden' : 'default points ' + c.dp}</small></span></div>`).join('')}<button class="wide" data-a="addch">+ Chapter</button></div>
<h2>Your data</h2><div class="card"><p class="mu">Everything lives on this device. Export a backup now and then.</p><button class="wide" data-a="exp">Export backup (JSON)</button><button class="wide" data-a="imp">Import backup</button><input type="file" id="file" accept="application/json" hidden></div>`;
};

V.acct = () => `<h1>👤 Account</h1><p class="mu">Everything here lives on this device.</p><h2>Side tools</h2><div class="grid">${[['fin', '💰 Finances'], ['chores', '🧹 Side quests'], ['thoughts', '💭 Thoughts'], ['quick', '⚡ Quick mode'], ['stats', '📈 Stats'], ['sheet', '🎭 Character sheet']].map(([v, l]) => `<button data-a="go" data-v="${v}">${l}</button>`).join('')}</div>` + V.set().replace('<h1>Settings</h1>', '<h2>Settings</h2>');
/* ---------- Render + navigation ---------- */
function render(only) {
  const a = $('#app');
  if (view.v === 'home' && a.dataset.v === 'home' && $('.pages')) LEAVES.forEach((f, i) => { if (only === undefined || only === i) $(`.leaf[data-i="${i}"]`).innerHTML = f(); });
  else { a.innerHTML = V[view.v](); a.dataset.v = view.v; }
  const tab = { home: 'home', ch: 'ch', chores: 'acct', habits: 'habits', cal: 'cal', acct: 'acct', set: 'acct', fin: 'acct', thoughts: 'acct', quick: 'acct', stats: 'acct', sheet: 'acct' }[view.v];
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === tab));
}
function go(v, id) { view = { v, id }; history.pushState(view, ''); render(); scrollTo(0, 0); }
window.onpopstate = e => { view = e.state || { v: 'home' }; render(); };
function toast(t, u) { const e = $('#toast'); toast.u = u; e.innerHTML = esc(t) + (u ? '<button data-a="undo">Undo</button>' : ''); e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, u ? 6000 : 1600); }
function applyTheme() {
  const m = S.meta, th = m.theme === 'auto' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') : m.theme, h = document.documentElement;
  h.dataset.theme = th; m.rm ? h.setAttribute('data-rm', '') : h.removeAttribute('data-rm');
  $('meta[name=theme-color]').content = th === 'dark' ? '#15141b' : '#f2f1f6';
}

/* ---------- Actions ---------- */
document.addEventListener('click', e => { if (swiped) return; const t = e.target.closest('[data-a]'); if (t && A[t.dataset.a]) A[t.dataset.a](t.dataset); });
document.addEventListener('submit', async e => {
  const f = e.target.dataset.f; if (!f) return; e.preventDefault();
  const v = String(new FormData(e.target).get('t')).trim(); if (!v) return;
  if (f === 'log') { await DB.put('thoughts', { text: v, cat: 'Log', t: Date.now() }); toast('Saved'); }
  if (f === 'mat') { const m = mat(); if (m.items.length < 3) { m.items.push({ t: v, done: false }); await DB.put('meta', S.meta); } }
  render();
});
A.go = d => go(d.v, d.id);
A.undo = async () => { const u = toast.u; toast.u = null; $('#toast').hidden = true; if (u) await u(); };
A.cs = d => { view = { v: 'ch', id: d.id }; S.meta.cur = d.id; DB.put('meta', S.meta); history.replaceState(view, ''); render(); };
A.bm = () => setE(S.meta.e - 5, 'manual');
A.bp = () => setE(S.meta.e + 5, 'manual');
A.add = async d => {
  const c = ch(d.ch || S.meta.cur), def = { chapter: c.id };
  if (d.s === 'tasks' || d.s === 'habits') def.pts = c.dp;
  if (d.s === 'habits') { def.emoji = '✨'; def.color = c.color; }
  if (d.s === 'chapters') Object.assign(def, { o: Date.now(), color: '#9aa0b5', dp: 0 });
  if (d.admin) def.admin = true; if (d.date) def.date = d.date;
  if (d.s === 'thoughts') { delete def.chapter; def.t = Date.now(); }
  if (['spend', 'earn', 'recurring'].includes(d.s)) delete def.chapter;
  await add(d.s, def); render();
};
A.addch = async () => { await add('chapters', { o: Date.now(), color: '#9aa0b5', dp: 0 }); render(); };
A.ed = async d => { await edit(d.s, d.id); render(); };
A.tk = async d => {
  const t = S.tasks.find(x => x.id === d.id); t.done = !t.done; t.doneDay = t.done ? today() : null; await DB.put('tasks', t);
  if (t.pts) await setE(S.meta.e + (t.done ? t.pts : -t.pts), (t.done ? '' : 'undo: ') + t.title, t.chapter); render();
};
A.qi = async d => {
  const q = S.quests.find(x => x.id === d.id), i = q.items.find(x => x.id === d.i); i.done = !i.done; i.doneDay = i.done ? today() : null;
  let bonus = 0; const all = q.items.every(x => x.done);
  if (all && q.state !== 'done') { q.state = 'done'; if (q.pts) { bonus = q.pts; q.awarded = true; } }
  else if (!all && q.state === 'done') { q.state = 'active'; if (q.awarded) { bonus = -q.pts; q.awarded = false; } }
  await DB.put('quests', q);
  const dl = (i.pts ? (i.done ? i.pts : -i.pts) : 0) + bonus;
  if (dl) await setE(S.meta.e + dl, (i.done ? '' : 'undo: ') + i.t, q.chapter);
  if (all && i.done) toast('Quest finished'); render();
};
A.qa = async d => { const q = S.quests.find(x => x.id === d.id), r = await ask('Checklist item', [{ k: 't', l: 'Item' }, { k: 'pts', l: PT, val: ch(q.chapter).dp }]); if (!r || !r.t.trim()) return; q.items.push({ id: uid(), t: r.t.trim(), pts: num(r.pts) }); if (q.state === 'done') q.state = 'active'; await DB.put('quests', q); render(); };
A.qe = async d => {
  const q = S.quests.find(x => x.id === d.id), i = q.items.find(x => x.id === d.i), r = await ask('Edit item', [{ k: 't', l: 'Item', val: i.t }, { k: 'pts', l: PT, val: i.pts }, { k: 'x', l: 'Remove?', type: 'select', opts: [['', 'Keep'], ['1', 'Remove']] }]);
  if (!r) return; if (r.x) q.items = q.items.filter(z => z !== i); else { i.t = r.t; i.pts = num(r.pts); } await DB.put('quests', q); render();
};
A.hb = async d => {
  const h = S.habits.find(x => x.id === d.id), t = today(), l = live('habitLogs').find(x => x.habit === h.id && x.day === t);
  if (h.kind === 'good' && l) { await DB.put('habitLogs', { ...l, deleted: true }); if (h.pts) await setE(S.meta.e - h.pts, 'undo: ' + h.name, h.chapter); }
  else { await DB.put('habitLogs', { habit: h.id, day: t, t: Date.now() }); if (h.pts) await setE(S.meta.e + h.pts, h.name, h.chapter); }
  render();
};
A.mt = async d => { const m = mat(); m.items[d.i].done = !m.items[d.i].done; await DB.put('meta', S.meta); render(); };
A.cur = d => { S.meta.cur = d.id; DB.put('meta', S.meta); render(); };
A.qs = async () => { const r = await ask('Quick spend', [{ k: 'amount', l: 'Amount €', dec: 1 }, { k: 'cat', l: 'Category', type: 'list', opts: catNames() }]); if (!r || !num(r.amount)) return; await DB.put('spend', { amount: num(r.amount), cat: r.cat.trim() || 'Other', date: today(), note: '', chapter: '' }); toast('Spend saved'); render(); };
A.fm = d => { FM = shiftM(FM, +d.n); render(); };
A.stand = async () => { const F = S.meta.fin, r = await ask('My numbers', [{ k: 'income', l: 'Expected monthly income €', dec: 1, val: F.income }, { k: 'savings', l: 'Savings balance €', dec: 1, val: F.savings }, { k: 'target', l: 'Savings target €', dec: 1, val: F.target }]); if (!r) return; const m = S.meta; m.fin = { income: num(r.income), savings: num(r.savings), target: num(r.target) }; m.savHist.push({ d: today(), v: m.fin.savings }); await DB.put('meta', m); render(); };
A.cm = d => { CM = shiftM(CM, +d.n); render(); };
A.cd = d => { CD = d.d; render(); };
A.evd = async d => { const e = S.events.find(x => x.id === d.id); e.done = !e.done; await DB.put('events', e); render(); };
A.fl = d => { TF = d.f === TF ? '' : d.f; render(); };
A.tf = async d => { const o = S.thoughts.find(x => x.id === d.id); o[d.k] = !o[d.k]; await DB.put('thoughts', o); render(); };
A.set = async d => {
  const m = S.meta, cy = { theme: ['auto', 'light', 'dark'], pop: ['daily', 'open', 'off'] };
  m[d.k] = cy[d.k] ? cy[d.k][(cy[d.k].indexOf(m[d.k]) + 1) % 3] : !m[d.k];
  await DB.put('meta', m); applyTheme(); render(); if (d.k === 'hide') { toast(m.hide ? 'Amounts hidden' : 'Amounts shown'); }
};
A.exp = () => { const o = { app: 'lifebook', version: DBV, at: new Date().toISOString() }; STORES.forEach(s => o[s] = S[s]); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' })); a.download = `lifebook-${today()}.json`; a.click(); };
A.imp = () => $('#file').click();
document.addEventListener('change', async e => {
  if (e.target.id !== 'file' || !e.target.files[0]) return;
  try { const d = JSON.parse(await e.target.files[0].text()); if (d.app !== 'lifebook') throw 0; await DB.replace(d); location.reload(); } catch { toast('That file is not a Life Book backup'); }
});

/* ---------- Check-up / triage: keep, drop, or move ---------- */
function triage(intro = '') {
  const d = $('#tri'), L = overdue(), b = (i, k, l) => `<button data-a="tr" data-s="${i.s}" data-id="${i.o.id}" data-k="${k}">${l}</button>`;
  d.innerHTML = `<h3 class="ser">Check-up</h3>${intro}${L.length ? L.map(i => `<div class="tri"><span>${esc(i.n)}</span><div>${b(i, 'keep', 'Keep')}${b(i, 'drop', 'Drop')}${b(i, 'move', 'New date')}</div></div>`).join('') : '<p class="mu" style="margin:10px 0">Nothing is overdue. The page is clear.</p>'}<button class="wide pri" data-a="cl">Done</button>`;
  if (!d.open) d.showModal();
}
A.tri0 = () => triage();
A.cl = () => { $('#tri').close(); render(); };
A.tr = async d => {
  const o = S[d.s].find(x => x.id === d.id);
  if (d.k === 'drop') o.deleted = true; else if (d.k === 'keep') o.kept = true;
  else { const r = await ask('New date', [{ k: 'd', l: 'Date', type: 'date', val: addDays(today(), 1) }]); if (!r) return; if (d.s === 'tasks') o.due = r.d; else o.date = r.d; o.kept = false; }
  await DB.put(d.s, o); triage();
};
function welcome() {
  const m = S.meta, n = m.last ? diffDays(today(), m.last) : 0;
  if (n >= 14) { const q = vis().filter(c => !activity().some(a => a.ch === c.id && diffDays(today(), a.d) < 14)).map(c => c.name); triage(`<p style="margin:8px 0">Welcome back. It has been ${n} days, and nothing is broken. Streaks are paused, not lost.${q.length ? ' Quiet chapters: ' + esc(q.join(', ')) + '.' : ''}</p>`); }
  m.last = today(); DB.put('meta', m);
}

/* ---------- Pop-up thoughts (shown on open) ---------- */
function nudge() {
  const m = S.meta; if (m.pop === 'off' || (m.pop === 'daily' && m.lastPop === today())) return;
  const c = live('thoughts').filter(x => x.pop && !(x.snooze > Date.now())); if (!c.length) return;
  const t = c[Math.floor(Math.random() * c.length)], n = $('#nudge'); m.lastPop = today(); DB.put('meta', m);
  n.innerHTML = `<p class="ser">${esc(t.text)}</p><div><button data-a="nd" data-id="${t.id}" data-z="0">Dismiss</button><button data-a="nd" data-id="${t.id}" data-z="1">Snooze a day</button></div>`; n.hidden = false;
}
A.nd = async d => { if (d.z === '1') { const t = S.thoughts.find(x => x.id === d.id); t.snooze = Date.now() + 864e5; await DB.put('thoughts', t); } $('#nudge').hidden = true; };

/* ---------- Battery drag ---------- */
(() => {
  const bar = $('#bar'); let on = 0, v = 0;
  const pv = e => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(100, Math.round((e.clientX - r.left) / r.width * 100))); };
  bar.onpointerdown = e => { on = 1; bar.setPointerCapture(e.pointerId); v = pv(e); paintBat(0, v); };
  bar.onpointermove = e => { if (on) { v = pv(e); paintBat(0, v); } };
  bar.onpointerup = () => { if (on) { on = 0; setE(v, 'manual'); } };
})();


/* ---------- v2: emotions, book pages, habit table, drawer, swipes, cover ---------- */
let swiped = 0;
const EMO = {
  disgust: { n: 'Disgust', c: '#8BD36A', s: { Disappointed: ['Unsatisfied', 'Displeased', 'Dismayed'], Revolted: ['Repulsed', 'Repelled', 'Appalled'], Horrified: ['Alarmed', 'Shaken', 'Shocked'], Sickened: ['Nauseated', 'Grossed out', 'Disturbed'], Contemptuous: ['Dismissive', 'Scornful', 'Condescending', 'Patronizing'] }, e: ['Step back or leave the situation if you can', 'Water, fresh air, a change of scene', 'Notice what you’re protecting: a boundary or a value'] },
  happy: { n: 'Happy', c: '#FFD95A', s: { Joyful: ['Elated', 'Cheerful', 'Gleeful', 'Jubilant'], Content: ['Peaceful', 'Satisfied', 'Fulfilled', 'Serene'], Excited: ['Eager', 'Enthusiastic', 'Energetic', 'Thrilled'], Proud: ['Confident', 'Accomplished', 'Successful', 'Worthy'], Loved: ['Appreciated', 'Respected', 'Valued', 'Affectionate'] }, e: ['Save it: one line in your log', 'Tell someone, or just smile at it', 'You don’t have to earn this feeling'] },
  anger: { n: 'Anger', c: '#FF6B4A', s: { Frustrated: ['Exasperated', 'Agitated', 'Impatient'], Irritated: ['Bothered', 'Peeved', 'Bitter'], Furious: ['Jealous', 'Enraged', 'Infuriated', 'Outraged'], Resentful: ['Offended', 'Vindictive', 'Spiteful', 'Contemptuous'], Annoyed: ['Petulant', 'Displeased', 'Miffed'] }, e: ['Step away for a few minutes if you can', 'Shake out your hands and shoulders', 'Write the sentence you want to say, and don’t send it'] },
  sad: { n: 'Sadness', c: '#1FA2FF', s: { Depressed: ['Miserable', 'Numb', 'Empty'], Lonely: ['Isolated', 'Abandoned', 'Unwanted'], Grieving: ['Sorrowful', 'Mourning', 'Heartbroken'], Hopeless: ['Defeated', 'Powerless', 'Resigned'], Disappointed: ['Regretful', 'Dissatisfied', 'Let down'] }, e: ['Name it: “I feel sad right now”', 'Something warm to drink, a soft blanket', 'Tell one safe person, or sit near someone'] },
  fear: { n: 'Fear', c: '#A9AACB', s: { Anxious: ['Apprehensive', 'Restless', 'Jittery'], Worried: ['Stressed', 'Distraught', 'Tense'], Nervous: ['Edgy', 'Timid', 'Hesitant'], Terrified: ['Panicked', 'Horrified', 'Shaken'], Overwhelmed: ['Helpless', 'Dreadful', 'Troubled', 'Conflicted'] }, e: ['Breathe out slowly, longer than the in-breath, five times', 'Name five things you can see', 'Choose one tiny next step, only one'] },
  surprise: { n: 'Surprise', c: '#C77DFF', s: { Stunned: ['Speechless', 'Dumbstruck', 'Bewildered'], Amazed: ['Delighted', 'Enthralled', 'Captivated'], Shocked: ['Startled', 'Stupefied', 'Frozen'], Astonished: ['Awed', 'Dazzled', 'Incredulous'] }, e: ['Pause and let your body catch up', 'Say what just happened in one sentence', 'Take one slow breath before reacting'] }
};
const OLDK = { joy: 'happy', calm: 'happy', love: 'happy', peace: 'happy', power: 'happy', sad: 'sad', anx: 'fear', scare: 'fear', ang: 'anger', over: 'fear', numb: 'sad' }, ek = k => EMO[k] ? k : (OLDK[k] || 'happy');
const ES = { Overwhelmed: ['Pause. Nothing has to be decided yet', 'Lower the input: dim light, quiet, headphones', 'Feet on the floor, name five things you can see'], Lonely: ['Reach out to one person, even with one word', 'Sit somewhere with people around, no talking needed', 'Loneliness is a signal, not a flaw'], Resentful: ['Notice which boundary needs attention', 'Write what you need, for yourself first', 'Pick one small thing you can ask for or change'], Hopeless: ['This feeling is heavy, and it is not permanent', 'One body thing: water, food, or lying down', 'Tell someone safe how bad it feels'] };
const DOO = { sun: '<circle cx="16" cy="16" r="5"/><path d="M16 3v4M16 25v4M3 16h4M25 16h4M7 7l3 3M22 22l3 3M25 7l-3 3M10 22l-3 3"/>', star: '<path d="M16 4l3.5 8 8.5.8-6.5 5.7 2 8.5L16 22.5 8.5 27l2-8.5L4 12.8l8.5-.8z"/>', heart: '<path d="M16 27C6 19 4 13 8 9c3-3 7-1 8 2 1-3 5-5 8-2 4 4 2 10-8 18z"/>', leaf: '<path d="M6 26C6 12 14 6 27 6c0 13-6 21-19 20zM6 26L18 14"/>', wave: '<path d="M2 18c4-8 6 8 10 0s6 8 10 0 6 8 8 0"/>' };
const doodle = n => `<svg class="doo" viewBox="0 0 32 32" aria-hidden="true">${DOO[n]}</svg>`;
const rad = Math.PI / 180;
function wedge(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => [(cx + r * Math.cos(a * rad)).toFixed(1), (cy + r * Math.sin(a * rad)).toFixed(1)], l = a1 - a0 > 180 ? 1 : 0, [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0} ${y0}A${r1} ${r1} 0 ${l} 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 ${l} 0 ${x3} ${y3}Z`;
}
let EM = { path: [], done: null };
function ring() {
  const [p, s] = EM.path, items = !p ? Object.keys(EMO).map(k => ({ k, l: EMO[k].n, c: EMO[k].c })) : (s ? EMO[p].s[s] : Object.keys(EMO[p].s)).map(k => ({ k, l: k, c: EMO[p].c })), w = 360 / items.length, n = EM.path.length;
  const paths = items.map((it, i) => { const a0 = -90 + i * w + 1, a1 = -90 + (i + 1) * w - 1, m = (a0 + a1) / 2 * rad; return `<g><path d="${wedge(150, 150, 64, 142, a0, a1)}" fill="${it.c}" data-a="emp" data-k="${esc(it.k)}" role="button" aria-label="${esc(it.l)}"/><text x="${(150 + 103 * Math.cos(m)).toFixed(1)}" y="${(154 + 103 * Math.sin(m)).toFixed(1)}">${esc(it.l)}</text></g>`; }).join('');
  return `<svg class="ring" viewBox="0 0 300 300"><g class="open-ring">${paths}</g><circle cx="150" cy="150" r="58" fill="var(--pg)"/><text class="ctr" x="150" y="${n ? 146 : 148}">${n ? esc(n === 1 ? EMO[p].n : EM.path[n - 1]) : 'How do you'}</text><text class="ctr" x="150" y="${n ? 166 : 168}">${['feel now?', 'what kind?', 'which one?'][n]}</text></svg>`;
}
function leafNow() {
  const t = today(), last = live('emotions').filter(e => e.day === t).sort((a, b) => b.t - a.t)[0], n = EM.path.length;
  let h = `<p class="hand lt">Present moment ${doodle('sun')}</p>`;
  if (EM.done) {
    const e = EMO[ek(EM.done.core)];
    h += `<div class="card" style="border-left:8px solid ${e.c}"><b class="ser">${esc(EM.done.detail || e.n)}</b><small>${[e.n, EM.done.sec].filter(Boolean).map(esc).join(' › ')} · saved to your page</small></div><h3 class="ser">Gentle ways through</h3><div class="card">${(ES[EM.done.sec] || e.e).map(x => `<div class="row" style="cursor:default"><span class="g">${esc(x)}</span></div>`).join('')}</div><p class="mu" style="font-size:13px">If it feels too heavy to carry alone, reach out to someone you trust or a local crisis line.</p><button class="wide" data-a="emx">Choose again</button>`;
  } else h += ring() + (n ? `<div class="grid"><button data-a="emback">‹ Back</button><button data-a="emb">Just “${esc(n === 1 ? EMO[EM.path[0]].n : EM.path[n - 1])}”</button></div>` : last ? `<p class="mu" style="text-align:center">Earlier today: ${esc(last.detail || EMO[ek(last.core)].n)}</p>` : '');
  return h;
}
function leafToday() {
  const t = today(), dn = activity().filter(a => a.d === t), tk = live('tasks').filter(x => !x.done && (!x.due || x.due <= t)).slice(0, 8);
  return `<p class="hand lt">Today ${doodle('star')}</p><p class="done">${dn.length ? 'Already done: ' + esc(dn.slice(-4).map(a => a.n).join(' · ')) : 'A blank page. Whatever you do first gets written here.'}</p><div class="card">${tk.map(taskRow).join('') || '<p class="mu">Nothing due. Add one if you want to.</p>'}<button class="wide" data-a="add" data-s="tasks">+ Task</button></div><button class="wide" data-a="go" data-v="habits">Open habit tracker</button>`;
}
function leafLog() {
  const L = live('thoughts').filter(x => x.cat === 'Log' && !x.archived).sort((a, b) => b.t - a.t).slice(0, 3), col = ['#f3dd7a', '#f4b8c8', '#b9e0c9'];
  return `<p class="hand lt">Quick log ${doodle('heart')}</p><form class="sticky" data-f="log"><textarea name="t" placeholder="A thought, a moment, a to-do…" aria-label="Quick log"></textarea><button>Stick it on the page</button></form>${L.map((x, i) => `<div class="mini" style="background:${col[i]};transform:rotate(${i % 2 ? 1.5 : -1}deg)">${esc(x.text)}</div>`).join('')}<p class="mu" style="font-size:13px;text-align:center;margin-top:16px">Photos for your diary come in a later version.</p>`;
}
const LEAVES = [leafNow, leafToday, leafLog];
async function saveEm() { const [p, s, t] = EM.path; await DB.put('emotions', { core: p, sec: s || '', detail: t || s || '', t: Date.now(), day: today() }); EM.done = { core: p, sec: s || '', detail: t || s || '' }; render(0); }
A.emp = d => { EM.path.push(d.k); if (EM.path.length === 3) saveEm(); else render(0); };
A.emb = () => saveEm();
A.emback = () => { EM.path.pop(); render(0); };
A.emx = () => { EM = { path: [], done: null }; render(0); };
function feelings() {
  const t = today(), E = live('emotions').filter(e => diffDays(t, e.day) < 30), w = {};
  E.forEach(e => { if (e.detail) w[e.detail] = (w[e.detail] || 0) + 1; });
  const strip = [...Array(14)].map((_, i) => { const d = addDays(t, i - 13), e = E.filter(x => x.day === d).sort((a, b) => b.t - a.t)[0]; return `<i class="fd" title="${d}" style="background:${e ? EMO[ek(e.core)].c : 'var(--pg2)'}"></i>`; }).join('');
  return `<h2>Feelings, last 14 days</h2><div class="card"><div class="strip">${strip}</div></div><h2>Feelings, 30 days</h2><div class="card">${bars(Object.entries(EMO).map(([k, v]) => [v.n, E.filter(e => ek(e.core) === k).length, v.c]))}</div><h2>Words I use most</h2><div class="card">${bars(Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 5))}</div>`;
}
function chapterThoughts(c) {
  const T = live('thoughts').filter(t => t.chapter === c.id && !t.archived);
  return T.length ? `<h2>Thoughts</h2>${T.map(t => `<div class="card"><p>${esc(t.text)}</p><small>${esc(t.cat)}</small></div>`).join('')}` : '';
}
let HW = 0;
V.habits = () => {
  const t = today(), dow = (new Date().getDay() + 6) % 7, st = addDays(t, -dow + 7 * HW), days = [...Array(7)].map((_, i) => addDays(st, i)), H = live('habits'), logs = live('habitLogs'), f = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `<h1>Habits</h1><div class="card"><div class="row2"><button class="ic" data-a="hw" data-n="-1">‹</button><b class="ser">${f(days[0])} – ${f(days[6])}</b><button class="ic" data-a="hw" data-n="1">›</button></div>
<div class="ht"><span></span>${days.map((d, i) => `<span class="hd${d === t ? ' now' : ''}">${'MTWTFSS'[i]}</span>`).join('')}${H.map(h => {
    const c = h.color || ch(h.chapter).color, n = days.filter(d => logs.some(l => l.habit === h.id && l.day === d)).length;
    return `<button class="hl" data-a="ed" data-s="habits" data-id="${h.id}">${esc(h.emoji || '✨')} ${esc(h.name)}<small>${n}/7 · streak ${streakOf(h).n}${h.pts ? ' · ' + (h.pts > 0 ? '+' : '') + h.pts : ''}</small></button>${days.map(d => { const o = logs.some(l => l.habit === h.id && l.day === d); return `<button class="cell${h.kind === 'bad' ? ' bad' : ''}${o ? ' on' : ''}" style="--c:${c}" aria-pressed="${o}" aria-label="${esc(h.name)} ${d}" data-a="hc" data-id="${h.id}" data-d="${d}">${o ? esc(h.emoji || '✨') : ''}</button>`; }).join('')}`;
  }).join('')}</div><button class="wide pri" data-a="add" data-s="habits">+ Habit</button></div><p class="mu" style="font-size:13px">Tapping a past day fills it in without moving today’s battery. Streaks pause while you’re away.</p>`;
};
A.hw = d => { HW += +d.n; render(); };
A.hc = async d => {
  const h = S.habits.find(x => x.id === d.id), l = live('habitLogs').find(x => x.habit === h.id && x.day === d.d), now = d.d === today();
  if (l) { await DB.put('habitLogs', { ...l, deleted: true }); if (now && h.pts) await setE(S.meta.e - h.pts, 'undo: ' + h.name, h.chapter); }
  else { await DB.put('habitLogs', { habit: h.id, day: d.d, t: Date.now() }); if (now && h.pts) await setE(S.meta.e + h.pts, h.name, h.chapter); }
  render();
};
V.chores = () => { view.id = 'chores'; return V.ch(); };
A.nm = async () => { const r = await ask('Name on the cover', [{ k: 'n', l: 'Name', val: S.meta.name }]); if (!r || !r.n.trim()) return; S.meta.name = r.n.trim(); await DB.put('meta', S.meta); render(); };
document.addEventListener('scroll', e => { const p = e.target; if (p.classList && p.classList.contains('pages')) { const i = Math.round(p.scrollLeft / p.clientWidth); document.querySelectorAll('.dots i').forEach((d, j) => d.classList.toggle('on', i === j)); } }, true);
(() => {
  let c = null, x0 = 0, y0 = 0, dx = 0;
  document.addEventListener('pointerdown', e => {
    const s = e.target.closest('.swipe'); if (!s || e.target.closest('button')) return;
    if (s.classList.contains('ol') || s.classList.contains('or')) { s.classList.remove('ol', 'or'); swiped = 1; setTimeout(() => swiped = 0, 80); return; }
    document.querySelectorAll('.swipe.ol,.swipe.or').forEach(x => x.classList.remove('ol', 'or'));
    c = s; x0 = e.clientX; y0 = e.clientY; dx = 0;
  });
  document.addEventListener('pointermove', e => {
    if (!c) return; const mx = e.clientX - x0, my = e.clientY - y0;
    if (!c.classList.contains('drag')) { if (Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my) * 1.5) c.classList.add('drag'); else return; }
    dx = mx; c.style.transform = `translateX(${Math.max(-172, Math.min(88, dx))}px)`;
  });
  document.addEventListener('pointercancel', () => { if (c) { c.classList.remove('drag'); c.style.transform = ''; c = null; } });
  document.addEventListener('pointerup', () => {
    if (!c) return; const s = c; c = null; if (!s.classList.contains('drag')) return;
    s.classList.remove('drag'); s.style.transform = ''; swiped = 1; setTimeout(() => swiped = 0, 80);
    if (dx < -60) s.classList.add('ol'); else if (dx > 60) s.classList.add('or');
  });
})();
A.thA = async d => { const o = S.thoughts.find(x => x.id === d.id); o.archived = !o.archived; await DB.put('thoughts', o); toast(o.archived ? 'Archived' : 'Restored', async () => { o.archived = !o.archived; await DB.put('thoughts', o); render(); }); render(); };
A.thD = async d => { const o = S.thoughts.find(x => x.id === d.id); o.deleted = true; await DB.put('thoughts', o); toast('Deleted', async () => { o.deleted = false; await DB.put('thoughts', o); render(); }); render(); };
A.thM = async d => { const o = S.thoughts.find(x => x.id === d.id), r = await ask('Move to', [{ k: 'cat', l: 'Category', type: 'select', opts: thoughtCats().map(c => [c, c]), val: o.cat }, { k: 'cat2', l: 'Or a new category (optional)' }, { k: 'chapter', l: 'Or a chapter', type: 'select', opts: [['', 'No chapter'], ...chOpts()], val: o.chapter || '' }]); if (!r) return; o.cat = (r.cat2 || '').trim() || r.cat; o.chapter = r.chapter; await DB.put('thoughts', o); render(); };
function cover() {
  const c = $('#cover'), h = new Date().getHours(), w = h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 18 ? 'afternoon' : h >= 18 && h < 22 ? 'evening' : 'night';
  c.innerHTML = `<svg class="fl1" viewBox="0 0 300 40" aria-hidden="true"><path pathLength="400" d="M10 28C60 4 110 40 150 20S240 8 290 24"/></svg><p class="cv-s">my life book</p><span class="cvd a">${doodle('star')}</span><span class="cvd b">${doodle('wave')}</span><span class="cvd c">${doodle('sun')}</span><h1 class="write w1">Good ${w},</h1><h1 class="write w2">dear ${esc(S.meta.name)}</h1><svg class="fl2" viewBox="0 0 300 30" aria-hidden="true"><path pathLength="400" d="M20 18C80 4 130 28 190 14S260 10 282 16"/></svg><p class="cv-d">${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p><div id="art"></div><small class="cv-t">tap to open</small>`;
  c.hidden = false;
}
A.open = () => {
  const c = $('#cover'), rm = S.meta.rm || matchMedia('(prefers-reduced-motion:reduce)').matches; c.classList.add('open');
  setTimeout(() => { c.hidden = true; c.classList.remove('open'); welcome(); nudge(); }, rm ? 0 : 900);
};
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'cover') A.open(); });

/* ---------- Boot ---------- */
(async () => {
  await DB.open(); await DB.load();
  if (!S.meta) {
    S.meta = { id: 'main', e: 60, daily: {}, fin: { income: 0, savings: 0, target: 0 }, savHist: [], theme: 'auto', rm: false, hide: false, pop: 'daily', cur: 'health', last: null, v: 3, name: 'Sam', cats: ['Idea', 'Feeling', 'Reminder', 'Worry', 'Gratitude', 'Dream', 'Question', 'Log'] };
    await DB.put('meta', S.meta);
    for (const [i, [id, name, color, dp, emoji]] of SEED.entries()) await DB.put('chapters', { id, name, color, dp, emoji, o: i, hidden: ['chores', 'fin', 'goals'].includes(id) ? '1' : '' });
    for (const [chapter, name, kind, p, emoji] of HAB) await DB.put('habits', { chapter, name, kind, pts: p, emoji, color: ch(chapter).color });
    await DB.put('quests', { chapter: 'chores', title: 'Reset one corner', state: 'active', pts: 3, items: [{ id: uid(), t: 'Clear the surface', pts: -2 }, { id: uid(), t: 'Put things back', pts: -2 }, { id: uid(), t: 'Wipe it down', pts: -1 }] });
    await DB.put('quests', { chapter: 'health', title: 'Ease into the week', state: 'active', pts: 5, items: [{ id: uid(), t: 'Drink a glass of water', pts: 2 }, { id: uid(), t: 'Ten-minute walk', pts: 5 }, { id: uid(), t: 'Stretch', pts: 3 }] });
  }
  if (!S.meta.v) { const m = S.meta; m.v = 2; m.name = m.name || 'Sam'; const c = S.chapters.find(x => x.id === 'chores'); if (c) { c.hidden = '1'; await DB.put('chapters', c); } for (const h of S.habits) if (!h.emoji) { h.emoji = '✨'; h.color = ch(h.chapter).color; await DB.put('habits', h); } await DB.put('meta', m); }
  if (S.meta.v < 3) { const m = S.meta, N = { health: ['#8BD36A', '🌿'], mind: ['#FFA6C9', '💭'], people: ['#FF9C7A', '💞'], work: ['#3BAEFF', '💼'], learn: ['#FFD95A', '📚'], chores: ['#E8B88A', '🧹'], fin: ['#A5D63F', '💰'], spirit: ['#C07BFF', '🕯️'], goals: ['#A9AACB', '🎯'] }; m.v = 3; m.cats = m.cats || []; for (const k of ['Worry', 'Gratitude', 'Dream', 'Question']) if (!m.cats.includes(k)) m.cats.push(k); for (const c of S.chapters) { const n = N[c.id]; if (n) { c.color = n[0]; c.emoji = n[1]; if (['chores', 'fin', 'goals'].includes(c.id)) c.hidden = '1'; await DB.put('chapters', c); } } await DB.put('meta', m); }
  applyTheme(); matchMedia('(prefers-color-scheme:dark)').onchange = applyTheme;
  history.replaceState(view, ''); paintBat(); render(); cover();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();
