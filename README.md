# TaskFlow — Full-Stack Task Manager (Session 18)

A complete full-stack web application: frontend + backend API + a real
SQLite database + authentication + full CRUD. It uses **zero npm
dependencies**, so there is nothing to install and nothing to break.

## Stack
- **Frontend:** HTML, CSS, vanilla JavaScript (`public/`), served by the backend
- **Backend:** Node.js HTTP API (`server.js`) with REST-style JSON routes
- **Database:** SQLite file `data.db`, created automatically on first run,
  using Node's built-in `node:sqlite` module (Node 22.5+; Node 24 LTS recommended)
- **Auth:** register / login / logout, passwords hashed with Node `crypto`
  scrypt + per-user salt, httpOnly session cookie, protected API routes,
  and every query is limited to the logged-in user's own data

## Features
- Register, log in, log out; wrong password and duplicate email show errors
- Create, read, update, delete tasks (title, notes, priority, status, due date)
- Search, filter by status/priority, one-click Done / Reopen
- Dashboard counters (all / pending / in progress / done)
- Validation on client and server (title required, email format,
  password length, allowed priority/status values, date format)
- Data persists in SQLite after refresh and after server restart
- Two users never see each other's tasks
- Responsive mobile + desktop UI

## Run it
```bash
npm start
```
Then open http://localhost:3000
(No `npm install` needed. To use another port: `PORT=4000 npm start`.)

**Demo account** (created automatically on first run, with 3 sample tasks):
- Email: `demo@taskflow.local`
- Password: `Demo1234`

Or click **Register** and make your own account.

## API routes
| Method | Route | Login? | Purpose |
|---|---|---|---|
| POST | `/api/register` | No | Create account, starts session |
| POST | `/api/login` | No | Log in |
| POST | `/api/logout` | Yes | Log out, deletes session |
| GET | `/api/me` | Yes | Current user |
| GET | `/api/tasks?search=&status=&priority=` | Yes | List own tasks (filtered) |
| POST | `/api/tasks` | Yes | Create task |
| PUT | `/api/tasks/:id` | Yes | Update own task |
| DELETE | `/api/tasks/:id` | Yes | Delete own task |

## Database tables (in `data.db`)
- `users` — id, name, email (unique), password_hash, salt, created_at
- `sessions` — token, user_id, created_at
- `tasks` — id, user_id, title, notes, priority, status, due_date,
  created_at, updated_at

To show the database for a screenshot: open the project folder (the
`data.db` file appears after the first run), or open `data.db` in the free
**DB Browser for SQLite** app and show the `users` / `tasks` tables.

## Project structure
```
server.js        backend API + auth + SQLite + static file serving
public/index.html  auth view + dashboard view
public/app.js      frontend logic (fetch API, CRUD, filters)
public/styles.css  responsive styling
package.json       start script
.env.example       optional PORT setting
data.db            SQLite database (auto-created, do not upload to GitHub)
```
