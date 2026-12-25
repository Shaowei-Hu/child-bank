const EMOJIS = ['🦊', '🐼', '🦁', '🐸', '🐰', '🦄', '🐙', '🦖', '🐝', '🐳'];
const $ = (id) => document.getElementById(id);

let state = null;
let selectedId = localStorage.getItem('selectedChild');
let monthlySaving = 10;
let editingChild = null;
let moneyType = 'deposit';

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
    ? [balanceCard(child), el('div', { className: 'side' }, goalCard(child), whatIfCard(child)), passbook(child)]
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
