# Job Fair Interview Manager

A live interview management dashboard for a job fair on **20 December 2026**, from **9:00 AM to 4:00 PM**.

## Features

- Live public display for current candidate, next candidate, expected time, and table
- Recruiter dashboard with Shortlisted, Hired, and Rejected outcomes
- Automatic queue advancement and completed-candidate history
- Organizer table assignments
- PIN-protected recruiter and organizer actions
- CSV candidate import endpoint
- Socket.io live updates
- PostgreSQL schema and migration support
- Responsive high-contrast UI suitable for TVs
- Render-ready Node.js deployment

## Local Development

```sh
npm install
npm run dev
```

Open `http://localhost:5173`. The public display fetches live data from the Express API on port `3001`. Development PIN: `1234`.

## Production

Copy `.env.example` to the environment settings used by Render and set strong values:

```sh
JWT_SECRET=replace-with-a-long-random-secret
ORGANIZER_PIN=replace-with-a-secure-event-pin
DATABASE_URL=postgresql://user:password@host:5432/database
```

Run migrations and start the app:

```sh
npm run migrate
npm run build
npm start
```

## Render Deployment

1. Create a Render PostgreSQL database.
2. Create a Web Service from this repository.
3. Set `DATABASE_URL`, `JWT_SECRET`, `ORGANIZER_PIN`, and `CORS_ORIGIN`.
4. Build command: `npm install && npm run build && npm run migrate`
5. Start command: `npm start`
6. Health check path: `/api/health`

Persistent PostgreSQL storage can be added later with `DATABASE_URL`.
