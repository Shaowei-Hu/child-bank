const EMOJIS = ['🦊', '🐼', '🦁', '🐸', '🐰', '🦄', '🐙', '🦖', '🐝', '🐳'];
const $ = (id) => document.getElementById(id);

let state = null;
let selectedId = localStorage.getItem('selectedChild');
let monthlySaving = 10;
let editingChild = null;
let moneyType = 'deposit';
// What is set in the compound interest chart. null means "same as the child's account".
let magic = { childId: null, start: null, rate: null, year: 10 };

// ---- Helpers ----

// Builds an element. Text goes in as text nodes, so names and notes are never run as HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('aria-')) node.setAttribute(key, value);
    else node[key] = value;
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined));
  return node;
}

function money(cents, signed = false) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: state.currency,
    signDisplay: signed ? 'exceptZero' : 'auto',
  }).format(cents / 100);
}

function formatDate(iso, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d || 1).toLocaleDateString(undefined, options);
}

async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
    });
  } catch {
    throw new Error('The bank is not running. Start it again and retry.');
  }
  const result = await res.json();
  if (!res.ok) throw new Error(result.error);
  state = result;
  render();
}

const currentChild = () => state.children.find((c) => c.id === selectedId);

function select(id) {
  selectedId = id;
  localStorage.setItem('selectedChild', id);
  render();
}

// ---- Page ----

function render() {
  if (!currentChild()) selectedId = state.children[0]?.id ?? null;
  const child = currentChild();

  $('currency').replaceChildren(...state.currencies.map((c) => el('option', { value: c }, c)));
  $('currency').value = state.currency;

  $('tabs').replaceChildren(
    ...state.children.map((c) => el('button', {
      className: 'tab',
      onclick: () => select(c.id),
      'aria-current': c === child ? 'true' : 'false',
    }, el('span', { className: 'tab-emoji', 'aria-hidden': 'true' }, c.emoji), c.name)),
    ...(child ? [el('button', { className: 'tab add', onclick: () => openChild(null) }, '+ Add child')] : []),
  );

  $('main').replaceChildren(...(child
    ? [balanceCard(child), el('div', { className: 'side' }, goalCard(child), whatIfCard(child)), magicCard(child), passbook(child)]
    : [welcome()]));
}

function welcome() {
  return el('section', { className: 'card welcome' },
    el('div', { className: 'big-emoji', 'aria-hidden': 'true' }, '🐷'),
    el('h2', {}, 'Open the first account'),
    el('p', {}, 'Write down the pocket money you keep for your child. Every month, the bank adds interest to what they have saved.'),
    el('button', { className: 'primary', onclick: () => openChild(null) }, 'Add a child'));
}

function balanceCard(child) {
  const next = child.nextInterest;
  const day = formatDate(next.date, { day: 'numeric', month: 'long' });
  let message;
  if (child.rate === 0) message = 'This account does not earn interest right now.';
  else if (next.amount === 0) message = `Save some money and it will start to grow on ${day}.`;
  else {
    message = ['Leave it all in and on ', day, ' you get ', el('strong', {}, money(next.amount, true)), ' for free.'];
  }
  return el('section', { className: 'balance' },
    el('div', { className: 'balance-head' },
      el('h2', {}, `${child.emoji} ${child.name} has saved`),
      el('button', { className: 'ghost', onclick: () => openChild(child) }, 'Edit account')),
    el('p', { className: 'amount' }, money(child.balance)),
    el('p', { className: 'grow' }, message),
    el('div', { className: 'balance-actions' },
      el('button', { className: 'coin', onclick: () => openMoney('deposit') }, 'Put money in'),
      el('button', { className: 'ghost', disabled: child.balance === 0, onclick: () => openMoney('withdrawal') }, 'Take money out')),
    el('dl', { className: 'facts' },
      el('div', {}, el('dt', {}, 'Interest each month'), el('dd', {}, `${child.rate}%`)),
      el('div', {}, el('dt', {}, 'Interest earned so far'), el('dd', {}, money(child.interestEarned)))));
}

function goalCard(child) {
  if (!child.goal) {
    return el('section', { className: 'card' },
      el('h2', {}, 'Saving for something?'),
      el('p', {}, 'Pick a goal and watch it get closer.'),
      el('button', { className: 'quiet', onclick: () => openChild(child) }, 'Set a goal'));
  }
  const { name, amount } = child.goal;
  const left = amount - child.balance;
  return el('section', { className: 'card' },
    el('h2', {}, `Saving for: ${name}`),
    el('progress', { max: amount, value: Math.min(child.balance, amount), 'aria-label': `Progress towards ${name}` }),
    el('p', {}, left > 0
      ? `${money(child.balance)} of ${money(amount)}. ${money(left)} to go.`
      : `You did it! You have enough for ${money(amount)}.`));
}

function whatIfCard(child) {
  const output = el('p', { 'aria-live': 'polite' });
  const update = () => {
    const perMonth = Math.max(0, Math.round(monthlySaving * 100) || 0);
    let balance = child.balance;
    let interest = 0;
    for (let i = 0; i < 12; i++) {
      balance += perMonth;
      const earned = Math.round((balance * child.rate) / 100);
      interest += earned;
      balance += earned;
    }
    output.replaceChildren('In one year you would have ', el('strong', {}, money(balance)),
      `. ${money(interest)} of that is interest.`);
  };
  const input = el('input', {
    type: 'number', min: 0, max: 1000000, step: 1, value: monthlySaving, inputMode: 'decimal',
    oninput: () => { monthlySaving = Number(input.value); update(); },
  });
  update();
  return el('section', { className: 'card' },
    el('h2', {}, 'What if…'),
    el('label', { className: 'inline' }, 'I save this much every month', input),
    output);
}

// ---- Compound interest ----

const MAGIC_YEARS = 10;
const PARTS = [
  { key: 'start', label: 'The money you put in' },
  { key: 'plain', label: 'Interest on that money' },
  { key: 'extra', label: 'Interest on your interest' },
];

// Year by year, with nothing added or taken out. `plain` is what you would earn by
// taking the interest out every month; `extra` is what leaving it in adds on top.
function growth(start, rate) {
  const monthly = Math.round((start * rate) / 100);
  const years = [];
  let total = start;
  let lastInterest = 0;
  for (let month = 0; month <= MAGIC_YEARS * 12; month++) {
    if (month > 0) {
      lastInterest = Math.round((total * rate) / 100);
      total += lastInterest;
    }
    if (month % 12 === 0) {
      const plain = monthly * month;
      years.push({ year: month / 12, start, plain, extra: total - start - plain, total, lastInterest });
    }
  }
  return { monthly, years };
}

// A round step that puts two to five gridlines under the highest bar.
function gridStep(max) {
  const power = 10 ** Math.floor(Math.log10(max));
  return [0.2, 0.5, 1, 2].map((n) => n * power).find((step) => max / step <= 5);
}

function magicCard(child) {
  if (magic.childId !== child.id) magic = { childId: child.id, start: null, rate: null, year: 10 };
  const maxRate = Math.max(10, child.rate);
  const short = (cents) => new Intl.NumberFormat(undefined, {
    style: 'currency', currency: state.currency, notation: cents >= 1000000 ? 'compact' : 'standard', maximumFractionDigits: cents > 0 && cents < 1000 ? 2 : 0,
  }).format(cents / 100);
  const yearName = (n) => (n === 0 ? 'Today' : n === 1 ? 'After 1 year' : `After ${n} years`);

  const story = el('div', { className: 'magic-story', 'aria-live': 'polite' });
  const chart = el('div', { className: 'chart' });
  const legend = el('dl', { className: 'legend' });
  const table = el('table');

  const update = () => {
    const start = Math.round((magic.start ?? (child.balance / 100 || 100)) * 100);
    const { monthly, years } = growth(start, magic.rate ?? child.rate);
    const now = years[magic.year];
    const max = years.at(-1).total;
    const step = gridStep(max);

    story.replaceChildren(
      el('div', {}, el('h3', {}, 'Leave the interest in'), el('p', { className: 'result' }, money(now.total)),
        el('p', {}, now.year === 0 ? 'This is where you start.'
          : `The first month gives you ${money(monthly)}. The last month gives you ${money(now.lastInterest)}.`)),
      el('div', {}, el('h3', {}, 'Take the interest out every month'), el('p', { className: 'result' }, money(start + now.plain)),
        el('p', {}, now.year === 0 ? 'The same start.' : `Every month gives you ${money(monthly)}. It never grows.`)),
    );

    const grid = [];
    for (let value = 0; value <= max; value += step) {
      const line = el('div', { className: 'gridline' }, el('span', {}, short(value)));
      line.style.bottom = `${(value / max) * 100}%`;
      grid.push(line);
    }
    chart.replaceChildren(...grid, el('div', { className: 'bars', 'aria-hidden': 'true' }, years.map((y) => {
      const stack = el('div', { className: 'stack' }, [...PARTS].reverse().filter((p) => y[p.key] > 0).map((p) => {
        const part = el('div', { className: `part ${p.key}` });
        part.style.flexGrow = y[p.key];
        return part;
      }));
      stack.style.height = `${(y.total / max) * 100}%`;
      const chosen = y.year === magic.year;
      if (chosen) stack.prepend(el('span', { className: 'cap' }, short(y.total)));
      const choose = () => {
        if (magic.year === y.year) return;
        magic.year = y.year;
        slider.value = y.year;
        update();
      };
      return el('div', { className: `bar${chosen ? ' chosen' : ''}${y.year > magic.year ? ' later' : ''}`, onpointermove: choose, onclick: choose },
        stack, el('span', { className: 'tick' }, String(y.year)));
    })));

    legend.replaceChildren(...PARTS.map((p) => el('div', {},
      el('dt', {}, el('span', { className: `swatch ${p.key}` }), p.label), el('dd', {}, money(now[p.key])))));

    slider.setAttribute('aria-valuetext', yearName(magic.year));
    yearLabel.textContent = yearName(magic.year);

    table.replaceChildren(
      el('thead', {}, el('tr', {}, el('th', {}, 'Year'), ...PARTS.map((p) => el('th', { className: 'num' }, p.label)), el('th', { className: 'num' }, 'Total'))),
      el('tbody', {}, years.map((y) => el('tr', {}, el('td', {}, String(y.year)),
        ...PARTS.map((p) => el('td', { className: 'num' }, money(y[p.key]))), el('td', { className: 'num' }, money(y.total))))));
  };

  const numberInput = (key, value, min, max, step) => {
    const input = el('input', {
      type: 'number', inputMode: 'decimal', min, max, step, value,
      oninput: () => {
        if (input.value === '' || !input.checkValidity()) return;
        magic[key] = Number(input.value);
        update();
      },
      // Leaving a value that can't be used puts back the one the chart is showing.
      onblur: () => { if (input.value === '' || !input.checkValidity()) input.value = magic[key] ?? value; },
    });
    return input;
  };
  const slider = el('input', {
    type: 'range', min: 0, max: MAGIC_YEARS, step: 1, value: magic.year,
    oninput: () => { magic.year = Number(slider.value); update(); },
  });
  const yearLabel = el('span');
  const startInput = numberInput('start', magic.start ?? (child.balance / 100 || 100), 1, 1000000, 0.01);
  const rateInput = numberInput('rate', magic.rate ?? child.rate, 0, maxRate, 0.01);
  update();

  return el('section', { className: 'card magic' },
    el('h2', {}, 'The magic of compound interest'),
    el('p', {}, 'Interest is money the bank gives you for saving. If you leave it in, it earns interest too. It works like a snowball: the bigger it gets, the faster it grows.'),
    el('div', { className: 'magic-controls' },
      el('label', {}, 'Start with', startInput),
      el('label', {}, 'Interest each month (%)', rateInput),
      el('label', { className: 'years' }, yearLabel, slider)),
    story,
    legend,
    chart,
    el('p', { className: 'axis-title' }, 'Years. Nothing is added or taken out.'),
    el('details', {}, el('summary', {}, 'Show the numbers'), el('div', { className: 'scroll' }, table)));
}

function passbook(child) {
  const describe = (e) => (e.type === 'interest'
    ? `Interest for ${formatDate(e.month, { month: 'long' })} (${e.percent}%)`
    : e.note || (e.type === 'deposit' ? 'Money in' : 'Money out'));

  const rows = [...child.ledger].reverse().map((e) => el('tr', { className: e.type },
    el('td', { className: 'date' }, formatDate(e.date)),
    el('td', { className: 'what' }, describe(e)),
    el('td', { className: 'num change' }, money(e.amount, true)),
    el('td', { className: 'num after' }, money(e.balance)),
    el('td', { className: 'remove' }, e.id
      ? el('button', { title: 'Remove entry', 'aria-label': `Remove ${describe(e)}, ${money(e.amount, true)}`, onclick: () => removeEntry(child, e) }, '×')
      : null)));

  return el('section', { className: 'card passbook' },
    el('h2', {}, 'Passbook'),
    rows.length
      ? el('table', {},
        el('thead', {}, el('tr', {},
          el('th', {}, 'Date'), el('th', {}, 'What'),
          el('th', { className: 'num' }, 'Amount'), el('th', { className: 'num after' }, 'Saved'),
          el('th', { 'aria-label': 'Remove' }))),
        el('tbody', {}, rows))
      : el('p', {}, 'Nothing here yet. The first entry appears when you put money in.'));
}

async function removeEntry(child, entry) {
  if (!confirm(`Remove this entry of ${money(entry.amount, true)}? Interest will be worked out again.`)) return;
  try {
    await api('DELETE', `children/${child.id}/transactions/${entry.id}`);
  } catch (err) {
    alert(err.message);
  }
}

// ---- Dialogs ----

function openMoney(type) {
  moneyType = type;
  const child = currentChild();
  const form = $('money-form');
  form.reset();
  form.querySelector('.error').textContent = '';
  form.date.max = state.today;
  form.date.value = state.today;
  $('money-title').textContent = type === 'deposit' ? `Put money in for ${child.name}` : `Take money out for ${child.name}`;
  $('money-submit').textContent = type === 'deposit' ? 'Put in' : 'Take out';
  $('money-dialog').showModal();
}

function openChild(child) {
  editingChild = child;
  const form = $('child-form');
  form.reset();
  form.querySelector('.error').textContent = '';
  const emoji = child?.emoji ?? EMOJIS[state.children.length % EMOJIS.length];
  $('emojis').replaceChildren(...EMOJIS.map((e) => el('label', {},
    el('input', { type: 'radio', name: 'emoji', value: e, checked: e === emoji }), el('span', {}, e))));
  form.elements.name.value = child?.name ?? '';
  form.rate.value = child?.rate ?? 2;
  form.goalName.value = child?.goal?.name ?? '';
  form.goalAmount.value = child?.goal ? child.goal.amount / 100 : '';
  $('rate-hint').textContent = child
    ? 'A new rate counts from this month. Interest already paid stays the same.'
    : 'Paid on the 1st, on what is saved at the end of the month before.';
  $('child-title').textContent = child ? `Edit ${child.name}'s account` : 'Add a child';
  $('child-submit').textContent = child ? 'Save' : 'Open account';
  $('delete-child').hidden = !child;
  $('child-dialog').showModal();
}

// Runs the request; closes the dialog if it worked, shows the reason if it didn't.
function onSubmit(formId, dialogId, action) {
  $(formId).addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    const button = event.submitter ?? form.querySelector('.primary');
    button.disabled = true;
    try {
      await action(form);
      $(dialogId).close();
    } catch (err) {
      form.querySelector('.error').textContent = err.message;
    } finally {
      button.disabled = false;
    }
  });
}

onSubmit('money-form', 'money-dialog', (form) => api('POST', `children/${selectedId}/transactions`, {
  type: moneyType,
  amount: Number(form.amount.value),
  note: form.note.value,
  date: form.date.value,
}));

onSubmit('child-form', 'child-dialog', async (form) => {
  const goalName = form.goalName.value.trim();
  const goalAmount = form.goalAmount.value;
  if (Boolean(goalName) !== Boolean(goalAmount)) throw new Error('A goal needs both a name and a price.');
  const body = {
    name: form.elements.name.value,
    emoji: form.elements.emoji.value,
    rate: Number(form.rate.value),
    goal: goalName ? { name: goalName, amount: Number(goalAmount) } : null,
  };
  if (editingChild) return api('PUT', `children/${editingChild.id}`, body);
  await api('POST', 'children', body);
  select(state.children.at(-1).id);
});

$('delete-child').addEventListener('click', async () => {
  if (!confirm(`Delete ${editingChild.name}'s account and its whole passbook? This cannot be undone.`)) return;
  try {
    await api('DELETE', `children/${editingChild.id}`);
    $('child-dialog').close();
  } catch (err) {
    $('child-form').querySelector('.error').textContent = err.message;
  }
});

document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

$('currency').addEventListener('change', (e) => api('PUT', 'settings', { currency: e.target.value }).catch((err) => {
  alert(err.message);
  render();
}));

function refresh() {
  return api('GET', 'state').catch((err) => {
    if (!state) $('main').replaceChildren(el('p', { className: 'error' }, err.message));
  });
}
// A tab left open overnight picks up the new date and interest when you come back to it.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !document.querySelector('dialog[open]')) refresh();
});
refresh();
