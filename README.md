# ExamGuard

Secure, proctored coding examination platform with Spring Boot, React/Vite, and MySQL 8.

## What's included
- **Auth & student approval:** Registration, login, JWT + rotating HttpOnly refresh cookie, forced password change, admin approval/rejection/suspension, password resets, and creating additional admins.
- **Exam mode (3 randomized sets):** Create exams, add coding questions and hidden test cases to **Set A, Set B, and Set C**. Each student is randomly assigned one set when starting an exam.
- **Strict lockdown mode:** Mandatory fullscreen gate, Keyboard Lock API (`Escape` interception in Chromium), copy/paste/cut/right-click & shortcut blocking, heartbeats, server-synced countdown timer, and server-enforced **3-strike auto-termination**.
- **Not yet connected:** Judge0 code execution worker (submissions are saved securely as `QUEUED` in MySQL and viewable in the admin monitor), email notifications, Redis, automated tests, and AWS deployment.

## Run with Docker (recommended)
1. Copy `.env.example` to `.env` and fill in every value (`JWT_SECRET` must be at least 32 characters).
2. Stop any local Vite/Spring Boot servers using ports `5173` / `8081` (or override `FRONTEND_PORT` / `BACKEND_PORT` in `.env`).
3. Start Docker Desktop, then run:
   ```bash
   docker compose up --build -d
   ```
   *(On Windows, if `docker compose` is unavailable, use `docker-compose up --build -d`.)*
4. Open **http://localhost:5173** and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
5. Stop with:
   ```bash
   docker compose down
   ```

## Run locally (without Docker)
1. Ensure MySQL 8 is running and database `examguard` exists.
2. Create `.env` with `DB_HOST=localhost`, `DB_NAME=examguard`, `DB_USER`, `DB_PASSWORD`, `JWT_SECRET`, `COOKIE_SECURE=false`, `SERVER_PORT=8081`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.
3. Backend:
   ```bash
   mvn -f backend/pom.xml package -DskipTests
   java -jar backend/target/examguard-backend-0.1.0.jar
   ```
4. Frontend:
   ```bash
   cd frontend && npm ci && npm run dev
   ```
5. Open **http://localhost:5173**.
# ExamGaurd
