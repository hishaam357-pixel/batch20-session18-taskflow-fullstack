'use strict';
const $ = (id) => document.getElementById(id);
let mode = 'login';       // login | register
let editingId = null;
let tasks = [];

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed (' + res.status + ')');
  return data;
}
function showError(id, msg) {
  const el = $(id);
  el.textContent = msg ? '⚠ ' + msg : '';
  el.classList.toggle('hidden', !msg);
}
function flash(msg) {
  const el = $('notice');
  el.textContent = '✅ ' + msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 2600);
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- auth ---------- */
function setMode(next) {
  mode = next;
  $('tabLogin').classList.toggle('active', mode === 'login');
  $('tabRegister').classList.toggle('active', mode === 'register');
  $('nameLabel').classList.toggle('hidden', mode === 'login');
  $('authSubmit').textContent = mode === 'login' ? 'Log in' : 'Create account';
  showError('authError', '');
}
$('tabLogin').addEventListener('click', () => setMode('login'));
$('tabRegister').addEventListener('click', () => setMode('register'));
$('demoBtn').addEventListener('click', () => {
  setMode('login');
  $('authEmail').value = 'demo@taskflow.local';
  $('authPassword').value = 'Demo1234';
});
$('authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  showError('authError', '');
  const payload = { email: $('authEmail').value.trim(), password: $('authPassword').value };
  if (mode === 'register') payload.name = $('authName').value.trim();
  try {
    const { user } = await api(mode === 'login' ? '/api/login' : '/api/register', {
      method: 'POST', body: JSON.stringify(payload),
    });
    enterApp(user);
  } catch (err) { showError('authError', err.message); }
});
$('logoutBtn').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  $('appView').classList.add('hidden');
  $('authView').classList.remove('hidden');
  setMode('login');
});
function enterApp(user) {
  $('welcome').textContent = 'Assalam-o-Alaikum, ' + user.name + ' (' + user.email + ') — these are only your tasks.';
  $('authView').classList.add('hidden');
  $('appView').classList.remove('hidden');
  loadTasks();
}

/* ---------- tasks CRUD ---------- */
async function loadTasks() {
  const q = new URLSearchParams({
    search: $('search').value.trim(),
    status: $('filterStatus').value,
    priority: $('filterPriority').value,
  });
  try {
    const data = await api('/api/tasks?' + q.toString());
    tasks = data.tasks;
    render();
  } catch (err) { flash(err.message); }
}
function render() {
  $('statAll').textContent = tasks.length;
  $('statPending').textContent = tasks.filter((t) => t.status === 'Pending').length;
  $('statProgress').textContent = tasks.filter((t) => t.status === 'In Progress').length;
  $('statDone').textContent = tasks.filter((t) => t.status === 'Done').length;

  if (!tasks.length) {
    $('taskList').innerHTML = '<p class="empty">No tasks found. Add your first task from the form.</p>';
    return;
  }
  $('taskList').innerHTML = tasks.map((t) => `
    <article class="row ${t.status === 'Done' ? 'done' : ''}">
      <div class="row-main">
        <b>${esc(t.title)}</b>
        ${t.notes ? `<small>${esc(t.notes)}</small>` : ''}
        <small>${t.due_date ? '📅 Due ' + esc(t.due_date) + ' • ' : ''}Created ${esc(String(t.created_at).slice(0, 10))}</small>
      </div>
      <span class="badge pri-${t.priority.toLowerCase()}">${t.priority}</span>
      <span class="badge st-${t.status.replace(' ', '-').toLowerCase()}">${t.status}</span>
      <div class="row-actions">
        ${t.status !== 'Done'
          ? `<button class="btn small green-btn" data-act="done" data-id="${t.id}">✔ Done</button>`
          : `<button class="btn small" data-act="reopen" data-id="${t.id}">Reopen</button>`}
        <button class="btn small" data-act="edit" data-id="${t.id}">Edit</button>
        <button class="btn small danger" data-act="delete" data-id="${t.id}">Delete</button>
      </div>
    </article>`).join('');
}
$('taskList').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  const task = tasks.find((t) => t.id === id);
  try {
    if (btn.dataset.act === 'delete') {
      if (!confirm('Delete "' + task.title + '"?')) return;
      await api('/api/tasks/' + id, { method: 'DELETE' });
      flash('Task deleted.');
    } else if (btn.dataset.act === 'edit') {
      editingId = id;
      $('formTitle').textContent = '✏️ Edit task';
      $('saveBtn').textContent = 'Save changes';
      $('cancelEditBtn').classList.remove('hidden');
      $('fTitle').value = task.title; $('fNotes').value = task.notes;
      $('fPriority').value = task.priority; $('fStatus').value = task.status;
      $('fDue').value = task.due_date || '';
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    } else {
      const status = btn.dataset.act === 'done' ? 'Done' : 'Pending';
      await api('/api/tasks/' + id, {
        method: 'PUT',
        body: JSON.stringify({ title: task.title, notes: task.notes, priority: task.priority, status, due_date: task.due_date }),
      });
      flash(status === 'Done' ? 'Task completed. Well done!' : 'Task reopened.');
    }
    loadTasks();
  } catch (err) { flash(err.message); }
});

$('taskForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  showError('formError', '');
  const payload = {
    title: $('fTitle').value.trim(), notes: $('fNotes').value.trim(),
    priority: $('fPriority').value, status: $('fStatus').value, due_date: $('fDue').value,
  };
  if (!payload.title) return showError('formError', 'Task title is required.');
  try {
    if (editingId) {
      await api('/api/tasks/' + editingId, { method: 'PUT', body: JSON.stringify(payload) });
      flash('Task updated.');
    } else {
      await api('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
      flash('Task added.');
    }
    resetForm();
    loadTasks();
  } catch (err) { showError('formError', err.message); }
});
function resetForm() {
  editingId = null;
  $('taskForm').reset();
  $('fPriority').value = 'Medium';
  $('formTitle').textContent = '➕ New task';
  $('saveBtn').textContent = 'Add task';
  $('cancelEditBtn').classList.add('hidden');
  showError('formError', '');
}
$('cancelEditBtn').addEventListener('click', resetForm);
['search', 'filterStatus', 'filterPriority'].forEach((id) =>
  $(id).addEventListener('input', loadTasks));

/* ---------- start: already logged in? ---------- */
(async () => {
  try {
    const { user } = await api('/api/me');
    enterApp(user);
  } catch {
    $('authView').classList.remove('hidden');
    setMode('login');
  }
})();
