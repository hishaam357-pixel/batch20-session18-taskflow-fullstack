'use strict';
/*
 * TaskFlow — full-stack task manager.
 * Backend : Node.js HTTP API (zero npm dependencies, nothing to install)
 * Database: real SQLite database file (data.db) via Node's built-in node:sqlite
 *           (requires Node 22.5+; Node 24 LTS recommended)
 * Auth    : register / login / logout, scrypt password hashing,
 *           httpOnly session cookie, protected routes, per-user data only.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const db = new DatabaseSync(path.join(__dirname, 'data.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'Medium',
    status TEXT NOT NULL DEFAULT 'Pending',
    due_date TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

/* ---------------- auth helpers ---------------- */
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
function createUser(name, email, password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const info = db.prepare('INSERT INTO users (name, email, password_hash, salt) VALUES (?, ?, ?, ?)')
    .run(name, email, hashPassword(password, salt), salt);
  return Number(info.lastInsertRowid);
}
function verifyUser(email, password) {
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) return null;
  const attempt = Buffer.from(hashPassword(password, user.salt), 'hex');
  const stored = Buffer.from(user.password_hash, 'hex');
  if (attempt.length !== stored.length || !crypto.timingSafeEqual(attempt, stored)) return null;
  return user;
}
function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, userId);
  res.setHeader('Set-Cookie', `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${7 * 24 * 3600}`);
}
function currentUser(req) {
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/(?:^|;\s*)session=([a-f0-9]+)/);
  if (!match) return null;
  return db.prepare(
    'SELECT users.id, users.name, users.email FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token = ?'
  ).get(match[1]) || null;
}

/* Seed a demo account once, so the app can be tried immediately. */
(function seedDemo() {
  const demo = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@taskflow.local');
  if (demo) return;
  const id = createUser('Demo User', 'demo@taskflow.local', 'Demo1234');
  const insert = db.prepare('INSERT INTO tasks (user_id, title, notes, priority, status, due_date) VALUES (?, ?, ?, ?, ?, ?)');
  insert.run(id, 'Prepare Session 18 screenshots', 'Cursor, browser and database screenshots.', 'High', 'In Progress', '2026-12-27');
  insert.run(id, 'Buy groceries', 'Milk, eggs, bread.', 'Low', 'Pending', '');
  insert.run(id, 'Revise React notes', 'Hooks: useState and useEffect.', 'Medium', 'Done', '');
})();

/* ---------------- http helpers ---------------- */
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PRIORITIES = ['Low', 'Medium', 'High'];
const STATUSES = ['Pending', 'In Progress', 'Done'];

function validateTask(body) {
  const title = String(body.title || '').trim();
  if (!title) return { error: 'Task title is required.' };
  if (title.length > 120) return { error: 'Title must be 120 characters or less.' };
  const priority = PRIORITIES.includes(body.priority) ? body.priority : 'Medium';
  const status = STATUSES.includes(body.status) ? body.status : 'Pending';
  const due = String(body.due_date || '').trim();
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: 'Due date must be a valid date.' };
  return { value: { title, notes: String(body.notes || '').trim().slice(0, 1000), priority, status, due_date: due } };
}

/* ---------------- API routes ---------------- */
async function api(req, res, url) {
  const route = req.method + ' ' + url.pathname;

  if (route === 'POST /api/register') {
    const body = await readBody(req);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (name.length < 2) return sendJson(res, 400, { error: 'Please enter your name (at least 2 characters).' });
    if (!EMAIL_RE.test(email)) return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    if (password.length < 6) return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      return sendJson(res, 409, { error: 'This email is already registered. Please log in.' });
    }
    const id = createUser(name, email, password);
    startSession(res, id);
    return sendJson(res, 201, { user: { id, name, email } });
  }

  if (route === 'POST /api/login') {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const user = verifyUser(email, String(body.password || ''));
    if (!user) return sendJson(res, 401, { error: 'Wrong email or password.' });
    startSession(res, user.id);
    return sendJson(res, 200, { user: { id: user.id, name: user.name, email: user.email } });
  }

  if (route === 'POST /api/logout') {
    const cookie = req.headers.cookie || '';
    const match = cookie.match(/(?:^|;\s*)session=([a-f0-9]+)/);
    if (match) db.prepare('DELETE FROM sessions WHERE token = ?').run(match[1]);
    res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return sendJson(res, 200, { ok: true });
  }

  /* everything below needs login */
  const user = currentUser(req);
  if (route === 'GET /api/me') {
    if (!user) return sendJson(res, 401, { error: 'Not logged in.' });
    return sendJson(res, 200, { user });
  }
  if (!user) return sendJson(res, 401, { error: 'Please log in first.' });

  if (route === 'GET /api/tasks') {
    const search = (url.searchParams.get('search') || '').trim();
    const status = url.searchParams.get('status') || 'All';
    const priority = url.searchParams.get('priority') || 'All';
    let rows = db.prepare('SELECT * FROM tasks WHERE user_id = ? ORDER BY id DESC').all(user.id);
    if (search) rows = rows.filter((t) => (t.title + ' ' + t.notes).toLowerCase().includes(search.toLowerCase()));
    if (STATUSES.includes(status)) rows = rows.filter((t) => t.status === status);
    if (PRIORITIES.includes(priority)) rows = rows.filter((t) => t.priority === priority);
    return sendJson(res, 200, { tasks: rows });
  }

  if (route === 'POST /api/tasks') {
    const { value, error } = validateTask(await readBody(req));
    if (error) return sendJson(res, 400, { error });
    const info = db.prepare(
      'INSERT INTO tasks (user_id, title, notes, priority, status, due_date) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(user.id, value.title, value.notes, value.priority, value.status, value.due_date);
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(Number(info.lastInsertRowid));
    return sendJson(res, 201, { task });
  }

  const idMatch = url.pathname.match(/^\/api\/tasks\/(\d+)$/);
  if (idMatch && (req.method === 'PUT' || req.method === 'DELETE')) {
    const id = Number(idMatch[1]);
    // Own data only: the task must belong to the logged-in user.
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, user.id);
    if (!existing) return sendJson(res, 404, { error: 'Task not found.' });
    if (req.method === 'DELETE') {
      db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(id, user.id);
      return sendJson(res, 200, { ok: true });
    }
    const { value, error } = validateTask(await readBody(req));
    if (error) return sendJson(res, 400, { error });
    db.prepare(
      "UPDATE tasks SET title = ?, notes = ?, priority = ?, status = ?, due_date = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
    ).run(value.title, value.notes, value.priority, value.status, value.due_date, id, user.id);
    return sendJson(res, 200, { task: db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) });
  }

  return sendJson(res, 404, { error: 'API route not found.' });
}

/* ---------------- static frontend ---------------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let file = url.pathname === '/' ? '/index.html' : url.pathname;
    const filePath = path.join(PUBLIC, file);
    if (filePath !== PUBLIC && !filePath.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(filePath)] || 'application/octet-stream' });
      res.end(data);
    });
  } catch (err) {
    sendJson(res, 500, { error: 'Server error: ' + err.message });
  }
});

server.listen(PORT, () => console.log(`TaskFlow running at http://localhost:${PORT}  (demo login: demo@taskflow.local / Demo1234)`));
