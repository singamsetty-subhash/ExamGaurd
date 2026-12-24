# ExamGuard architecture

## Status
Steps 1-3 written. Schema tested on MySQL 8. Frontend builds. Backend has not been compiled or run.

## Components
```
Browser (React, Monaco)
   | HTTPS / WSS
 Nginx (app EC2) --- static frontend
   |
 Spring Boot API ---- RDS MySQL 8
   |      |  \------- Redis (heartbeats, rate limits, run queue)
   |      \---------- S3 (report exports, backups)
   | private subnet, auth token
 Judge0 server + workers (separate EC2, no public IP, no database access)
```

## Backend modules
auth, users, exams, questions, attempts, execution, evaluation,
violations, monitoring, reports. Each has controller, service, repository.

## Decisions
- **Tokens:** 15-minute access JWT held in memory; refresh token in an
  HttpOnly, Secure, SameSite=Strict cookie, rotated on each use. Status is
  re-checked per request (Redis cached) so suspension takes effect at once.
- **First admin:** created by a one-off startup command from environment
  variables. No public endpoint.
- **Termination:** one transaction:
  `UPDATE exam_attempts SET status='TERMINATED' WHERE id=? AND status='IN_PROGRESS'`.
  Only the request that changes a row writes the terminating violation.
- **Writes during an attempt:** lock the attempt row, check status and
  server deadline, then write.
- **Heartbeats:** last-seen time in Redis; a sweeper runs every second.
  If Redis or the server was down, apply a grace window instead of
  terminating every student.
- **Time expiry:** the server auto-submits the saved drafts, even if the
  browser is gone.
- **Run vs submit:** run uses visible samples only. Submit queues hidden
  tests; students never receive their inputs or expected outputs.

## Judge0
- Use 1.13.1 or later (earlier releases had sandbox escape vulnerabilities).
- Workers need privileged containers, so they get their own host.
- 1.13.x expects cgroup v1; the Judge0 host must be configured for it.
- Network disabled for submissions; per-question CPU and memory limits.

## Limits of browser monitoring
It cannot see a second device, block OS shortcuts or prove cheating.
Developer tools or a modified client can suppress events; heartbeats and
server-side checks reduce this but do not remove it. A managed kiosk browser
is the future option.

## Policy risk to settle before a real exam
Strict termination on focus loss, with a 6-second timeout, will also end
attempts over OS notifications, permission popups or brief Wi-Fi drops.
Recommended: keep strict as the default, make the timeout configurable, and
give admins an audited "allow new attempt" action.
