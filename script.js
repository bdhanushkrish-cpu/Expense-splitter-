/* =====================================================
   Roommate Expense Splitter - Stage 1 prototype
   Data is saved in the browser (localStorage) for now.
   Stage 3 will move it to Firebase so all phones share it.
   ===================================================== */

const STORAGE_KEY = 'roommate-splitter-v1';

// ---------- 1. DATA (the "state" of the app) ----------
let state = loadState();

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.members) && Array.isArray(saved.expenses)) return saved;
  } catch (e) { /* ignore broken data and start fresh */ }
  return { members: [], expenses: [], me: null };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// ---------- 2. SMALL HELPERS ----------
const $ = (id) => document.getElementById(id);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Escapes text so names typed by users can never inject HTML into the page.
function esc(text) {
  const d = document.createElement('div');
  d.textContent = text;
  return d.innerHTML;
}

// Shows paise as rupees: 12050 -> "₹120.50". We store money in paise (whole numbers)
// so that 0.1 + 0.2 style rounding errors never happen.
function money(paise) {
  const sign = paise < 0 ? '-' : '';
  return sign + '₹' + (Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function memberName(id) {
  const m = state.members.find((x) => x.id === id);
  return m ? m.name : 'Unknown';
}

function today() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

// ---------- 3. CALCULATIONS ----------
// Equal split: divides the amount (in paise) between the chosen people.
// If it does not divide exactly, the leftover paise are given one each to the
// first people, so the shares always add up to the exact total.
function splitEqual(amountPaise, memberIds) {
  const count = memberIds.length;
  const base = Math.floor(amountPaise / count);
  let leftover = amountPaise - base * count;
  const shares = {};
  memberIds.forEach((id) => {
    shares[id] = base + (leftover > 0 ? 1 : 0);
    if (leftover > 0) leftover--;
  });
  return shares; // example: { idA: 33334, idB: 33333, idC: 33333 }
}

// Balance of each member = what they paid - what they owe.
// Positive: others owe them money. Negative: they owe money.
function calculateBalances() {
  const balance = {};
  state.members.forEach((m) => (balance[m.id] = 0));
  state.expenses.forEach((e) => {
    if (e.paidBy in balance) balance[e.paidBy] += e.amount;
    const shares = splitEqual(e.amount, e.sharedWith);
    Object.keys(shares).forEach((id) => {
      if (id in balance) balance[id] -= shares[id];
    });
  });
  return balance;
}

function totalPaidBy(memberId) {
  return state.expenses.filter((e) => e.paidBy === memberId).reduce((sum, e) => sum + e.amount, 0);
}

// ---------- 4. SCREEN SWITCHING ----------
function showView(name) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  window.scrollTo(0, 0);
}

document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => showView(b.dataset.go)));

// ---------- 5. DRAWING THE SCREENS ----------
function renderAll() {
  renderMemberPickers();
  renderDashboard();
  renderHistory();
  renderMembers();
}

function renderMemberPickers() {
  if (!state.members.find((m) => m.id === state.me)) {
    state.me = state.members.length ? state.members[0].id : null;
  }
  const options = state.members.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  ['meSelect', 'meSelectMobile'].forEach((id) => {
    $(id).innerHTML = options;
    $(id).value = state.me || '';
  });

  // Add-expense form lists
  const prevPaid = $('fPaidBy').value;
  $('fPaidBy').innerHTML = options;
  $('fPaidBy').value = state.members.find((m) => m.id === prevPaid) ? prevPaid : state.me || '';

  const checked = new Set([...document.querySelectorAll('#fShared input:checked')].map((c) => c.value));
  const firstDraw = $('fShared').children.length === 0;
  $('fShared').innerHTML = state.members
    .map((m) => `<label><input type="checkbox" value="${m.id}" ${firstDraw || checked.has(m.id) ? 'checked' : ''}> ${esc(m.name)}</label>`)
    .join('') || '<span class="empty">Add members first.</span>';
}

function renderDashboard() {
  const total = state.expenses.reduce((s, e) => s + e.amount, 0);
  const balance = calculateBalances();
  const myBalance = state.me ? balance[state.me] || 0 : 0;

  $('statTotal').textContent = money(total);
  $('statMembers').textContent = state.members.length;
  $('statPaid').textContent = money(state.me ? totalPaidBy(state.me) : 0);
  $('statBalance').textContent = money(myBalance);

  const card = $('balanceCard');
  card.classList.remove('owed', 'owes');
  if (myBalance > 0) { card.classList.add('owed'); $('balanceNote').textContent = 'Others owe you'; }
  else if (myBalance < 0) { card.classList.add('owes'); $('balanceNote').textContent = 'You owe the room'; }
  else { $('balanceNote').textContent = 'All settled'; }

  // Category chart (simple bars)
  const byCat = {};
  state.expenses.forEach((e) => (byCat[e.category] = (byCat[e.category] || 0) + e.amount));
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const max = cats.length ? cats[0][1] : 1;
  $('chart').innerHTML = cats.length
    ? cats.map(([c, v]) => `<div class="bar-row"><span>${esc(c)}</span><div class="bar"><i style="width:${(v / max) * 100}%"></i></div><b>${money(v)}</b></div>`).join('')
    : '<p class="empty">No expenses yet. Add one to see your chart.</p>';

  // Balances list
  $('balances').innerHTML = state.members.length
    ? state.members.map((m) => {
        const b = balance[m.id] || 0;
        const cls = b > 0 ? 'pos' : b < 0 ? 'neg' : '';
        const text = b > 0 ? 'gets back' : b < 0 ? 'owes' : 'settled';
        return `<div class="list-item"><span>${esc(m.name)}<small>${text}</small></span><span class="${cls}">${money(Math.abs(b))}</span></div>`;
      }).join('')
    : '<p class="empty">No members yet.</p>';

  // Recent transactions
  const recent = [...state.expenses].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  $('recent').innerHTML = recent.length ? recent.map(expenseRow).join('') : '<p class="empty">Nothing here yet.</p>';
}

function expenseRow(e, withDelete) {
  return `<div class="list-item">
    <span>${esc(e.title)}<span class="tag">${esc(e.category)}</span>
      <small>${esc(memberName(e.paidBy))} paid · ${e.date} · split between ${e.sharedWith.length}</small>
      ${e.desc ? `<small>${esc(e.desc)}</small>` : ''}</span>
    <span>${money(e.amount)}${withDelete ? `<br><button class="btn ghost danger small" data-del="${e.id}">Delete</button>` : ''}</span>
  </div>`;
}

function renderHistory() {
  const list = [...state.expenses].sort((a, b) => b.date.localeCompare(a.date));
  $('history').innerHTML = `<div class="card">${list.length ? list.map((e) => expenseRow(e, true)).join('') : '<p class="empty">No expenses recorded yet.</p>'}</div>`;
}

function renderMembers() {
  $('memberList').innerHTML = state.members.length
    ? `<div class="card">${state.members.map((m) => `<div class="list-item"><span>${esc(m.name)}</span><button class="btn ghost danger small" data-rm="${m.id}">Remove</button></div>`).join('')}</div>`
    : '<p class="empty">Add the people who share your room.</p>';
}

// ---------- 6. USER ACTIONS ----------
// Add an expense, after checking every input.
$('expenseForm').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const title = $('fTitle').value.trim();
  const amount = Math.round(parseFloat($('fAmount').value) * 100); // rupees -> paise
  const date = $('fDate').value;
  const shared = [...document.querySelectorAll('#fShared input:checked')].map((c) => c.value);
  const paidBy = $('fPaidBy').value;
  let error = '';

  if (!state.members.length) error = 'Add at least one member first.';
  else if (!title) error = 'Please enter a title.';
  else if (!(amount > 0)) error = 'Amount must be greater than zero.';
  else if (amount > 100000000) error = 'Amount is too large.';
  else if (!date) error = 'Please choose a date.';
  else if (!paidBy) error = 'Please choose who paid.';
  else if (!shared.length) error = 'Choose at least one person to share with.';

  $('formError').textContent = error;
  if (error) return;

  state.expenses.push({
    id: newId(), title, amount, date, paidBy, sharedWith: shared,
    category: $('fCategory').value, desc: $('fDesc').value.trim()
  });
  saveState();
  $('expenseForm').reset();
  $('fDate').value = today();
  renderAll();
  showView('history');
});

// Delete an expense (history list).
$('history').addEventListener('click', (ev) => {
  const id = ev.target.dataset.del;
  if (!id) return;
  if (confirm('Delete this expense?')) {
    state.expenses = state.expenses.filter((e) => e.id !== id);
    saveState();
    renderAll();
  }
});

// Add a member.
$('memberForm').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const name = $('mName').value.trim();
  let error = '';
  if (!name) error = 'Please enter a name.';
  else if (state.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) error = 'That name is already in the room.';
  else if (state.members.length >= 12) error = 'A room can have up to 12 members.';
  $('memberError').textContent = error;
  if (error) return;
  state.members.push({ id: newId(), name });
  saveState();
  $('mName').value = '';
  renderAll();
});

// Remove a member (only if they are not part of any expense).
$('memberList').addEventListener('click', (ev) => {
  const id = ev.target.dataset.rm;
  if (!id) return;
  const used = state.expenses.some((e) => e.paidBy === id || e.sharedWith.includes(id));
  if (used) { $('memberError').textContent = 'This member is part of existing expenses, so they cannot be removed.'; return; }
  state.members = state.members.filter((m) => m.id !== id);
  saveState();
  $('memberError').textContent = '';
  renderAll();
});

// Change who "I" am (temporary until Stage 3 adds real login).
['meSelect', 'meSelectMobile'].forEach((id) =>
  $(id).addEventListener('change', (ev) => { state.me = ev.target.value; saveState(); renderAll(); })
);

// Sample data for demos.
$('loadSample').addEventListener('click', () => {
  if (state.expenses.length && !confirm('This replaces your current data. Continue?')) return;
  const [a, b, c] = ['Asha', 'Ravi', 'Kiran'].map((name) => ({ id: newId(), name }));
  const all = [a.id, b.id, c.id];
  const d = (n) => { const x = new Date(); x.setDate(x.getDate() - n); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
  state = {
    me: a.id,
    members: [a, b, c],
    expenses: [
      { id: newId(), title: 'Monthly rent', amount: 1800000, category: 'Rent', date: d(12), paidBy: a.id, sharedWith: all, desc: '' },
      { id: newId(), title: 'Electricity bill', amount: 184050, category: 'Electricity', date: d(8), paidBy: b.id, sharedWith: all, desc: 'November bill' },
      { id: newId(), title: 'Wi-Fi recharge', amount: 79900, category: 'Internet', date: d(6), paidBy: c.id, sharedWith: all, desc: '' },
      { id: newId(), title: 'Vegetables and milk', amount: 62500, category: 'Groceries', date: d(3), paidBy: a.id, sharedWith: [a.id, b.id], desc: 'Kiran was away' },
      { id: newId(), title: 'Gas cylinder', amount: 112000, category: 'Gas', date: d(1), paidBy: b.id, sharedWith: all, desc: '' }
    ]
  };
  saveState();
  renderAll();
});

// Clear everything.
$('resetAll').addEventListener('click', () => {
  if (confirm('Delete all members and expenses on this device?')) {
    state = { members: [], expenses: [], me: null };
    saveState();
    $('fShared').innerHTML = '';
    renderAll();
  }
});

// ---------- 7. START ----------
$('fDate').value = today();
renderAll();
