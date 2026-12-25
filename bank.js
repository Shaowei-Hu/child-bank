// Bank rules. All money is in whole cents; dates are 'YYYY-MM-DD', months 'YYYY-MM'.
//
// Interest is never stored: it is worked out from the deposits and withdrawals
// each time. That way a backdated or deleted entry corrects the interest too,
// and it doesn't matter if the app was not running on the 1st of the month.

function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

// child.rates is sorted: [{ from: 'YYYY-MM', percent }]
function rateFor(child, month) {
  let percent = child.rates[0].percent;
  for (const r of child.rates) if (r.from <= month) percent = r.percent;
  return percent;
}

// A new rate counts from the current month; finished months keep their old rate.
function setRate(child, percent, month) {
  child.rates = [...child.rates.filter((r) => r.from < month), { from: month, percent }];
}

function interestOn(balance, percent) {
  return Math.round((balance * percent) / 100);
}

// Every entry oldest first, with interest paid on the 1st for the month before.
function buildLedger(child, today) {
  const thisMonth = today.slice(0, 7);
  // Array.sort is stable, so entries on the same day stay in the order entered.
  const txs = [...child.transactions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const ledger = [];
  if (!txs.length) return ledger;

  let balance = 0;
  let i = 0;
  for (let month = txs[0].date.slice(0, 7); month <= thisMonth; month = nextMonth(month)) {
    for (; i < txs.length && txs[i].date.slice(0, 7) === month; i++) {
      balance += txs[i].amount;
      ledger.push({ ...txs[i], type: txs[i].amount > 0 ? 'deposit' : 'withdrawal', balance });
    }
    if (month === thisMonth) break;
    const percent = rateFor(child, month);
    const amount = interestOn(balance, percent);
    if (amount > 0) {
      balance += amount;
      ledger.push({ type: 'interest', date: `${nextMonth(month)}-01`, amount, percent, month, balance });
    }
  }
  return ledger;
}

function summarize(child, today) {
  const ledger = buildLedger(child, today);
  const thisMonth = today.slice(0, 7);
  const balance = ledger.length ? ledger[ledger.length - 1].balance : 0;
  const rate = rateFor(child, thisMonth);
  return {
    id: child.id,
    name: child.name,
    emoji: child.emoji,
    goal: child.goal,
    rate,
    balance,
    interestEarned: ledger.reduce((sum, e) => sum + (e.type === 'interest' ? e.amount : 0), 0),
    nextInterest: { date: `${nextMonth(thisMonth)}-01`, amount: interestOn(balance, rate) },
    ledger,
  };
}

module.exports = { nextMonth, rateFor, setRate, buildLedger, summarize };
