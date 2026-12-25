const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildLedger, setRate, summarize } = require('../bank');
const { createApp } = require('../server');

const child = (transactions, percent = 10) => ({
  id: 'c', name: 'Mia', emoji: '🦊', goal: null, rates: [{ from: '2026-01', percent }], transactions,
});
const interest = (c, today) => buildLedger(c, today).filter((e) => e.type === 'interest').map((e) => [e.date, e.amount]);

test('interest is paid on the 1st and compounds, across a new year', () => {
  const c = child([{ id: '1', date: '2025-11-20', amount: 10000 }]);
  assert.deepEqual(interest(c, '2025-11-30'), []);
  assert.deepEqual(interest(c, '2026-01-01'), [['2025-12-01', 1000], ['2026-01-01', 1100]]);
});

test('interest uses the balance at the end of the month', () => {
  const c = child([
    { id: '1', date: '2026-01-05', amount: 10000 },
    { id: '2', date: '2026-01-31', amount: -4000 },
    { id: '3', date: '2026-02-01', amount: 5000 },
  ]);
  assert.deepEqual(interest(c, '2026-02-10'), [['2026-02-01', 600]]);
  assert.equal(summarize(c, '2026-02-10').balance, 11600);
});

test('a new rate does not change finished months', () => {
  const c = child([{ id: '1', date: '2026-01-05', amount: 10000 }]);
  setRate(c, 5, '2026-02');
  setRate(c, 20, '2026-02');
  assert.deepEqual(interest(c, '2026-03-01'), [['2026-02-01', 1000], ['2026-03-01', 2200]]);
});

test('API saves to the file and refuses bad entries', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'child-bank-'));
  const dataFile = path.join(dir, 'data', 'bank.json');
  let today = '2026-03-10';
  const server = createApp({ dataFile, today: () => today });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true }); });
  const call = async (method, url, body, type = 'application/json') => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/${url}`, {
      method, headers: { 'Content-Type': type }, body: method === 'GET' ? undefined : JSON.stringify(body || {}),
    });
    return { status: res.status, body: await res.json() };
  };

  let r = await call('POST', 'children', { name: 'Mia', emoji: '🦊', rate: 10, goal: null });
  assert.equal(r.status, 200);
  const txs = `children/${r.body.children[0].id}/transactions`;
  const add = (type, amount, date = today) => call('POST', txs, { type, amount, date, note: '' });

  r = await add('deposit', 19.99);
  assert.equal(r.body.children[0].balance, 1999);
  const depositId = r.body.children[0].ledger[0].id;

  assert.equal((await add('withdrawal', 20)).status, 400);
  assert.equal((await add('deposit', -5)).status, 400);
  assert.equal((await add('deposit', 5, '2026-03-11')).status, 400);
  assert.equal((await add('deposit', 5, '2026-02-30')).status, 400);
  assert.equal((await call('POST', txs, {}, 'text/plain')).status, 415);

  assert.equal((await add('withdrawal', 10)).status, 200);
  assert.equal((await call('DELETE', `${txs}/${depositId}`)).status, 400);

  today = '2026-04-02';
  r = await call('GET', 'state');
  assert.equal(r.body.children[0].balance, 999 + 100);
  const id = r.body.children[0].id;
  assert.equal((await add('deposit', 100, '2026-01-10')).body.children[0].interestEarned, 1000 + 1100 + 1310);
  r = await call('PUT', `children/${id}`, { name: 'Mia', emoji: '🦊', rate: 50, goal: null });
  assert.equal(r.body.children[0].rate, 50);
  assert.equal(r.body.children[0].interestEarned, 1000 + 1100 + 1310, 'paid interest stays the same');
  assert.equal(JSON.parse(fs.readFileSync(dataFile, 'utf8')).children[0].transactions.length, 3);
});
