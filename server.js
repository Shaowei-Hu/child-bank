const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setRate, buildLedger, summarize } = require('./bank');

const PUBLIC_DIR = path.join(__dirname, 'public');
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
const CURRENCIES = ['EUR', 'USD', 'GBP', 'CNY', 'CAD', 'AUD', 'CHF', 'SGD'];

class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function localToday() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ---- Checking what the browser sent ----

function text(value, label, max, required = true) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (required && !s) throw new UserError(`Please enter ${label}.`);
  if (s.length > max) throw new UserError(`Please keep ${label} under ${max} characters.`);
  return s;
}

function cents(value) {
  const c = typeof value === 'number' ? Math.round(value * 100) : NaN;
  if (!(c > 0 && c <= 100_000_000)) throw new UserError('Please enter an amount above zero.');
  return c;
}

function percent(value) {
  if (typeof value !== 'number' || !(value >= 0 && value <= 100)) {
    throw new UserError('Interest must be between 0 and 100 percent.');
  }
  return value;
}

function pastDate(value, today) {
  const valid = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
  if (!valid || value < '2000-01-01') throw new UserError('Please enter a valid date.');
  if (value > today) throw new UserError('The date cannot be in the future.');
  return value;
}

function goal(value) {
  return value ? { name: text(value.name, 'a name for the goal', 40), amount: cents(value.amount) } : null;
}

function assertNeverNegative(child, today, message) {
  if (buildLedger(child, today).some((e) => e.balance < 0)) throw new UserError(message);
}

// ---- App ----

function createApp({ dataFile, today = localToday }) {
  function load() {
    let raw;
    try {
      raw = fs.readFileSync(dataFile, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return { currency: 'EUR', children: [] };
      throw err;
    }
    return JSON.parse(raw);
  }

  // Write a temp file then swap it in, so a crash can't leave half a file.
  function save(data) {
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
    fs.writeFileSync(`${dataFile}.tmp`, JSON.stringify(data, null, 2));
    fs.renameSync(`${dataFile}.tmp`, dataFile);
  }

  // Changes `data` in place; nothing is saved if this throws.
  function change(data, method, parts, body) {
    const now = today();
    const [root, childId, sub, txId] = parts;

    if (method === 'PUT' && root === 'settings' && parts.length === 1) {
      if (!CURRENCIES.includes(body.currency)) throw new UserError('Unknown currency.');
      data.currency = body.currency;
      return;
    }
    if (root !== 'children') throw new UserError('Not found.', 404);

    if (method === 'POST' && parts.length === 1) {
      data.children.push({
        id: randomUUID(),
        name: text(body.name, 'a name', 30),
        emoji: text(body.emoji, 'a picture', 16),
        goal: goal(body.goal),
        // Starts at the earliest allowed date, so backdated entries keep this
        // rate even if it is changed later.
        rates: [{ from: '2000-01', percent: percent(body.rate) }],
        transactions: [],
      });
      return;
    }

    const child = data.children.find((c) => c.id === childId);
    if (!child) throw new UserError('Child not found.', 404);

    if (method === 'PUT' && parts.length === 2) {
      child.name = text(body.name, 'a name', 30);
      child.emoji = text(body.emoji, 'a picture', 16);
      child.goal = goal(body.goal);
      setRate(child, percent(body.rate), now.slice(0, 7));
    } else if (method === 'DELETE' && parts.length === 2) {
      data.children = data.children.filter((c) => c !== child);
    } else if (method === 'POST' && sub === 'transactions' && parts.length === 3) {
      if (!['deposit', 'withdrawal'].includes(body.type)) throw new UserError('Unknown entry type.');
      const amount = cents(body.amount);
      child.transactions.push({
        id: randomUUID(),
        date: pastDate(body.date, now),
        amount: body.type === 'deposit' ? amount : -amount,
        note: text(body.note, 'the note', 80, false),
      });
      assertNeverNegative(child, now, `${child.name} does not have enough money for that.`);
    } else if (method === 'DELETE' && sub === 'transactions' && parts.length === 4) {
      const index = child.transactions.findIndex((t) => t.id === txId);
      if (index < 0) throw new UserError('Entry not found.', 404);
      child.transactions.splice(index, 1);
      assertNeverNegative(child, now, 'That money was already spent later, so this entry cannot be removed.');
    } else {
      throw new UserError('Not found.', 404);
    }
  }

  function view(data) {
    const now = today();
    return {
      today: now,
      currency: data.currency,
      currencies: CURRENCIES,
      children: data.children.map((c) => summarize(c, now)),
    };
  }

  async function readBody(req) {
    // Requiring JSON stops other websites from posting forms to this server.
    if (!(req.headers['content-type'] || '').startsWith('application/json')) {
      throw new UserError('Expected JSON.', 415);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 100_000) throw new UserError('Too much data.', 413);
      chunks.push(chunk);
    }
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (body && typeof body === 'object') return body;
    } catch { /* reported below */ }
    throw new UserError('Expected JSON.');
  }

  function send(res, status, type, content) {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(content);
  }

  return http.createServer(async (req, res) => {
    const json = (status, value) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(value));
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && Object.hasOwn(FILES, pathname)) {
        const [file, type] = FILES[pathname];
        return send(res, 200, type, fs.readFileSync(path.join(PUBLIC_DIR, file)));
      }
      if (req.method === 'GET' && pathname === '/api/state') return json(200, view(load()));
      if (!pathname.startsWith('/api/') || req.method === 'GET') throw new UserError('Not found.', 404);

      const body = await readBody(req);
      // No awaits from here on, so two requests can't overwrite each other.
      const data = load();
      change(data, req.method, pathname.slice('/api/'.length).split('/'), body);
      const result = view(data);
      save(data);
      return json(200, result);
    } catch (err) {
      if (err instanceof UserError) return json(err.status, { error: err.message });
      console.error(err);
      return json(500, { error: 'Something went wrong. Check the window where the bank is running.' });
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  const dataFile = process.env.DATA_FILE || path.join(__dirname, 'data', 'bank.json');
  const server = createApp({ dataFile });
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Try another one, for example PORT=3001.`
      : err);
    process.exit(1);
  });
  server.listen(port, host, () => {
    console.log(`Child Bank is open at http://localhost:${port}`);
    console.log(`Data file: ${dataFile}`);
  });
}

module.exports = { createApp };
