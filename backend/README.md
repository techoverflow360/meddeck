# MedDeck backend

Node.js and Express API with MongoDB Atlas storage.

## Start on this computer

Use Node.js 20.19 or newer. If more than one Node.js version is installed, `npm start` automatically selects a compatible version. You can check the default version with:

```bash
node --version
```

Then open Terminal in this `backend` folder and run:

```bash
npm install
npm start
```

The API starts at `http://127.0.0.1:5001`. Keep this Terminal window open, then start the React frontend in a second Terminal window. Port 5001 avoids the macOS AirPlay service that commonly occupies port 5000.

`npm start` checks the Node.js version, backend settings, Atlas connection, collections, validators, and indexes before accepting requests. A new Atlas database is prepared automatically. If startup stops, read the single error shown in Terminal and correct Atlas Network Access or `.env`.

For a safe connection report that never prints the URI, username, password, or pepper, run:

```bash
npm run diagnose:atlas
```

The report distinguishes DNS/SRV failures, unreachable or paused clusters, rejected credentials, Network Access or TLS failures, and insufficient database permissions.

Run the non-network checks with:

```bash
npm test
```

## Backend settings

Keep `.env` private and never upload it to Git. For a new installation, copy `.env.example` to `.env` and enter the values.

- `MONGODB_URI`: Atlas driver connection string.
- `MONGODB_DATABASE`: database used by MedDeck.
- `AUTH_PASSWORD_PEPPER`: private value of at least 32 bytes. Keep the existing value unchanged so existing password hashes remain valid.
- `SESSION_TTL_DAYS`: sign-in lifetime, from 1 to 365 days.
- `FRONTEND_ORIGINS`: exact comma-separated frontend origins allowed to use the API.
- `HOST`: keep `0.0.0.0` for hosting and local-network access.
- `TRUST_PROXY_HOPS`: keep `0` locally. Set it to the documented proxy count only when the backend is directly behind trusted hosting proxies.

## MongoDB Atlas and deployment

Atlas Network Access must allow the machine that runs this backend. Allowing only a home IP works locally but blocks Vercel or another cloud host. Add the hosting provider's egress addresses or use its supported secure Atlas connection method.

Rotate any database password that has been shared, then update `MONGODB_URI`. Use the privileged Atlas user only for the first automatic schema setup. After the collections and indexes are ready, use a separate least-privilege application user for normal traffic. Do not change `AUTH_PASSWORD_PEPPER` during database-password rotation.

For production:

1. Set `NODE_ENV=production` so sessions use Secure, HttpOnly cookies.
2. Set `FRONTEND_ORIGINS` to the exact public frontend origin.
3. Publish the API under the same website origin as the frontend, normally by forwarding `/api/*` to this backend. This keeps sign-in cookies reliable for returning users.
4. Set `TRUST_PROXY_HOPS` only to the number of trusted reverse proxies in front of Express. Do not guess this value.
5. Store `.env` values in the hosting provider's encrypted environment settings, not in the repository.

The account and study records remain in Atlas after the browser closes or the server restarts. The database cluster and account must remain active for long-term access.

## API routes

- `GET /api/health`
- `GET /api/auth/me`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/study/bootstrap`
- `POST /api/study/sync`
- `GET /api/study/export`

Existing `/api/bootstrap`, `/api/sync`, and `/api/export` clients remain supported.
