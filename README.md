# PACT - Performance Analytics & Code Tracker

PACT is a centralized dashboard for educators to monitor student programming progress by aggregating real-time statistics from LeetCode and GitHub into a comprehensive analytics platform.

## 🚀 Features

- **Student Onboarding**: Register students with platform usernames (validated in real-time)
- **Centralized Dashboard**: View all students with sortable LeetCode and GitHub metrics.
- **Performance Score Calculation**: A unified metric combining:
  - **LeetCode**: Weighted score based on Easy (1pt), Medium (3pt), and Hard (5pt) problems.
  - **GitHub**: Points for contributions (0.2pt) and stars earned.
- **Data Visualization**: Interactive charts for submission trends and language distribution.
- **Export Functionality**: Download student data as CSV.
- **Cron Jobs**: Automated daily data fetching to ensure fresh analytics.
- **Smart Skill Analysis**: AI-powered insights to identify knowledge gaps, with topic breakdowns and personalized problem recommendations.
- **PACT Badges**: Gamified milestone system (Top Solver, Streak Master, etc.) to recognize student achievements.

## 📋 Tech Stack

### Frontend

- React.js (Vite)
- Tailwind CSS
- Shadcn/UI components
- Recharts / Google Charts
- React Router
- Axios

### Backend

- Node.js
- Express.js
- MongoDB (Mongoose)
- Node-cron (scheduling)
- Octokit (GitHub API)

## Setup

Use Node.js 24 and MongoDB. Install the locked workspace dependencies and copy the server configuration.

```bash
npm ci
cp server/.env.example server/.env
npm run dev
```

Open the dashboard at http://localhost:5173. Vite proxies `/api` to port 5000. Set `ADMIN_PASSWORD` in `server/.env` to use the admin console at `/admin`. A GitHub token helps avoid unauthenticated API rate limits. Set `OPENROUTER_API_KEY` to enable AI analysis.

Student self-service requires an email on the student record, a `RESEND_API_KEY`, and an `OTP_FROM_EMAIL` using a verified sending domain. Admins can add or correct student email addresses from the student manager.

## Production

Run `npm ci` and `npm run build`, then start the API with `NODE_ENV=production npm start`. Set `MONGODB_URI` and a fresh `ADMIN_PASSWORD` of at least 16 characters on the server. Rotate any password previously supplied through `VITE_ADMIN_PASSWORD`, since versions built with that variable included it in the browser bundle.

Serve the client and API from the same HTTPS origin. Use one application process because sessions, request limits, and the scheduled refresh are process-local. Set `TRUST_PROXY_HOPS` to the known hop count if running behind a trusted reverse proxy. The proxy must overwrite forwarded headers and prevent direct access to the application port. Use `GET /api/health` for readiness. It responds with HTTP 503 if MongoDB is disconnected.

The dashboard and profile views expose student names, enrollment IDs, and performance data to anyone who can reach the site. Deploy behind institutional access controls unless the institution has approved making those records public. Email addresses require an admin session.

## CI and releases

GitHub Actions verifies pull requests, branch pushes, and weekly scheduled runs. It installs locked dependencies, checks high and critical npm advisories, runs lint and MongoDB-backed tests, and builds the Node.js 24 container. The container must boot with a read-only filesystem, serve the client and health endpoint, pass the admin session smoke check, and clear the scan for fixable high and critical image advisories.

Successful pushes to `main` or a version tag such as `v1.2.0` publish the exact tested Linux AMD64 image to `ghcr.io/dipankarchettri/pact`. Each image has a `sha-<full-commit-sha>` tag, and version tags also publish their version. The publish job reports the registry digest. Use that digest for deployment and keep the previous digest for rollback.

For a host that already has Docker Compose and a reachable MongoDB instance, set up `server/.env` with the production settings above. Then deploy the digest from the workflow summary.

```bash
export PACT_IMAGE='ghcr.io/dipankarchettri/pact@sha256:<digest>'
docker compose pull
docker compose up -d --wait
```

If the package is private, authenticate Docker to GHCR with a credential that can read it before pulling. Compose binds the application to loopback on port 5000 for a local HTTPS reverse proxy. To roll back, repeat the commands with the previous digest. Registry publishing is automated. Deploying to a host requires choosing the host and configuring access there.

## Checks

```bash
npm run lint --workspace client
npm test
npm run build
```

To include the MongoDB integration test, set `PACT_TEST_MONGODB_URI` to an isolated test server. The test creates and removes a randomly named database on that server. It exercises student verification with a stubbed email sender.

API consumers must send `X-Pact-Request: 1` on write requests. Sign in through `POST /api/admin/session` for admin operations. Students obtain a temporary profile-edit token through the email verification flow.

## 🚧 Features to be Implemented

### 📄 Resume Uploader & Parser

Integrated resume management for placement readiness.

- **Upload Portal**: Students can upload their resumes directly to their profiles.
- **Auto-Parsing**: Extract key skills and projects to auto-populate profile tags.
- **Recruiter View**: Allow verified recruiters to view student stats alongside their resumes.

### 👥 Peer Comparison

Benchmark performance against the cohort.

- **Anonymized Comparison**: Overlay a student's activity graph with the batch average.
- **Percentile Ranking**: See where a student stands in terms of problems solved and consistency.

## 📝 License

MIT

---

Built with ❤️ for education
