# Quick start

1. Install Node.js 24 and start MongoDB.
2. Run `npm ci` at the repository root.
3. Copy `server/.env.example` to `server/.env` and set `MONGODB_URI` and `ADMIN_PASSWORD`.
4. Run `npm run dev`.
5. Open http://localhost:5173 and sign in at `/admin` to add students or import a CSV.

Use `GITHUB_TOKEN` for authenticated GitHub requests. To try student self-service, add the student's email and configure Resend in `server/.env`.

See the [README](README.md) for production configuration and verification commands.
