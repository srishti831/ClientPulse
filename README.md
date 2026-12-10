# ClientPulse

ClientPulse is a MERN application for managing client relationships. The project is split into a React frontend and an Express/MongoDB backend.

## Prerequisites

- Node.js 20 or later
- npm 10 or later
- MongoDB running locally, or a MongoDB connection string

## Getting started

1. Install the root development tool and the backend dependencies:

   ```bash
   npm install
   cd server
   npm install
   ```

2. Install the frontend dependencies:

   ```bash
   cd ../client
   npm install
   cd ..
   ```

3. Create the backend environment file by copying `server/.env.example` to `server/.env`. Set `MONGODB_URI` and `JWT_SECRET`. Generate a secret with:

   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

4. Start the frontend and backend:

   ```bash
   npm run dev
   ```

The React app runs at `http://localhost:5173`, and the API runs at `http://localhost:5000`.

## Authentication API

- `POST /api/auth/register` accepts `name`, `email`, and `password`, plus optional `companyName` and `workspaceName`. If omitted, the company name defaults to the user's name and the workspace name defaults to the company name. New accounts receive the `admin` role and own their workspace.
- `POST /api/auth/login` accepts `email` and `password` and returns a JWT token.
- `GET /api/auth/me` is protected. Send the token in an `Authorization: Bearer <token>` header. The response includes the user's `workspaceId`.
- `PATCH /api/auth/profile` is protected and updates the signed-in user's `name` and/or `email`. Email addresses must be unique.
- `PATCH /api/auth/password` is protected and accepts `currentPassword` and `newPassword`. The new password must be at least 8 characters and no more than 72 UTF-8 bytes; the current password is checked before bcrypt replaces the stored hash.
- `GET /api/workspace` returns the current workspace's company name, workspace name, owner ID, and creation date to authenticated members.
- `PATCH /api/workspace` updates `companyName` and/or `workspaceName`; this endpoint is admin-only. Workspace IDs, owner, and creation date cannot be changed through the endpoint.

Each signup creates a workspace owned by that user. Protected requests load the user's workspace from MongoDB and reject accounts without one; future CRM queries should scope reads and writes to `req.user.workspace` so one company's records cannot cross into another's.
Accounts created before workspaces were added receive a default workspace named after the user on their next successful login.

Example registration request:

```bash
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Alex Morgan","email":"alex@example.com","password":"a-strong-password","companyName":"Northstar Studio","workspaceName":"Northstar"}'
```

Example login request:

```bash
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"alex@example.com","password":"a-strong-password"}'
```

Use the `token` from the login response to call the protected endpoint:

```bash
curl http://localhost:5000/api/auth/me \
  -H "Authorization: Bearer <token>"
```

Public registration always creates a new workspace owned by an `admin`; submitted `role` or `workspace` fields are ignored. To join an existing workspace, an invitee must accept that workspace's valid invitation.

## Employee roles and invitations

| Capability | Admin | Manager | Sales |
| --- | --- | --- | --- |
| Read clients, contacts, deals, follow-ups, and contracts | Yes | Yes | Yes |
| Create/update clients, contacts, deals, and follow-ups | Yes | Yes | Yes |
| Delete clients, contacts, deals, follow-ups, and contracts | Yes | Yes | No |
| Create/update contracts | Yes | Yes | No |
| Import/export clients by CSV | Yes | Yes | No |
| View dashboard and activity timeline | Yes | Yes | Yes |
| Invite/manage workspace employees | Yes | No | No |
| Create, rename, or delete teams | Main admin (workspace owner) | No | No |
| Add or remove team members | Main admin (workspace owner) | No | No |
| Assign team managers | Main admin (workspace owner) | No | No |
| Read team membership and manager contact details | Main admin: all; others: joined teams | Member teams | Member teams |
| Assign clients, deals, and follow-ups | Any workspace employee | Employees on managed teams | Self only for deals and follow-ups |
| Edit workspace details | Yes | No | No |

Admins have the full workspace permissions; the workspace owner is the main admin. Only the main admin can create, rename, or delete teams, assign team managers, or add/remove team members. Managers and sales users have read-only access to teams they belong to, including the names and email addresses of their team members and managers. Invitations and workspace role management remain separate admin tools. Sales can create and update clients, contacts, deals, and follow-ups, read contracts, and view the dashboard and activity timeline; they cannot delete records, edit contracts, import/export clients, or change team membership. Permissions are checked from the user's current database role and workspace ownership on every protected request.

### Teams and record access

Clients and contacts stay shared at the company workspace level so employees from different teams can work on the same client. New clients created by managers or sales users start assigned to their creator; admin-created clients start unassigned. A client can be assigned to several active workspace employees. Admins may assign any manager or sales employee; managers may assign employees on their managed teams; sales users may assign themselves. Team membership is many-to-many, so a sales employee can belong to more than one team.

Deals and follow-ups are assigned to employees. Sales users see records assigned to themselves. Team managers see records assigned to themselves or any member of teams they manage, including employees who belong to multiple teams. Admins see all workspace records, including unassigned records. New manager/sales records default to their creator; admins may leave a record unassigned or assign it. Existing records without assignment data remain visible to their creator and that creator's manager for backward compatibility. Managers cannot delete a shared client while it has deals or follow-ups assigned outside their managed teams.

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/teams` | All workspace roles | List all teams for the main admin; other users see only teams they belong to |
| `GET` | `/api/teams/workspace-employees` | Main admin | List employees available for team membership controls |
| `GET` | `/api/teams/assignable-employees` | Authenticated roles | List employees the caller may assign to records or clients |
| `POST` | `/api/teams` | Main admin | Create a team and optionally assign managers with `managerIds` |
| `PATCH` | `/api/teams/:teamId` | Main admin | Rename a team or update its manager assignments |
| `DELETE` | `/api/teams/:teamId` | Main admin | Delete the team while preserving employee accounts and CRM records |
| `POST` | `/api/teams/:teamId/members/:employeeId` | Main admin | Add a manager or sales user; employees can be on multiple teams |
| `DELETE` | `/api/teams/:teamId/members/:employeeId` | Main admin | Remove an employee from the team; team managers must first be unassigned as managers |
| `PATCH` | `/api/clients/:clientId/assignees` | Admin; team-scoped manager; sales self only | Add or remove one or more client assignees using `{"add":["<userId>"]}` or `{"remove":["<userId>"]}` |

Team endpoints and assignee updates derive the workspace from the authenticated user; workspace IDs in the request cannot cross tenant boundaries. Client fields, contacts, and contracts remain workspace-shared. Manager dashboard deal and follow-up totals, activities, client health inputs, and AI follow-up context use the same team record scope.

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/invitations` | Admin | Create an invitation with `email` and `role` (`manager` or `sales`) |
| `GET` | `/api/invitations` | Admin | List unexpired, pending invitations for the workspace |
| `POST` | `/api/invitations/:invitationId/resend` | Admin | Issue a fresh token, extend expiry, and invalidate the previous link |
| `DELETE` | `/api/invitations/:invitationId` | Admin | Revoke an unexpired pending invitation and invalidate its link |
| `POST` | `/api/invitations/accept` | Public, invitation token required | Create an employee account in the invitation's workspace |
| `GET` | `/api/team` | Admin | List workspace members and identify the owner |
| `PATCH` | `/api/team/:userId/role` | Admin | Change an employee's role |
| `DELETE` | `/api/team/:userId` | Admin | Remove an employee and invalidate their account |

Create an invitation with `POST /api/invitations` and JSON such as `{"email":"sam@example.com","role":"sales"}`. The response returns a one-time `acceptanceToken`; it is not included in pending-invitation list responses. Share it with the invitee out of band because no email delivery service is configured. Tokens expire after seven days. Only a SHA-256 hash is stored in MongoDB. If the link is missed, an admin can call `POST /api/invitations/:invitationId/resend`; this rotates the token, invalidates the old link, and starts a new seven-day expiry. An admin can cancel an unexpired pending invitation with `DELETE /api/invitations/:invitationId`, which invalidates its link. The invitee accepts with `POST /api/invitations/accept` and JSON `{"token":"<acceptanceToken>","name":"Sam Lee","password":"a-strong-password"}`. The invitation fixes the email, role, and workspace; values submitted for those fields cannot override it. Acceptance creates the account and returns a login token. Existing accounts cannot join a second workspace in this single-workspace user model.

Only admins can manage invitations or employees. The workspace owner is an admin and cannot be removed or have their role changed. Admins also cannot change or remove their own account. Employee and invitation queries are scoped to the authenticated workspace.

Account settings use the protected profile and password endpoints above. Workspace settings are visible to all authenticated workspace members; only admins can edit the company and workspace names.

## Clients and contacts API

All client and contact endpoints require `Authorization: Bearer <token>`. Records are assigned the authenticated user's workspace by the API; workspace IDs sent in request bodies are ignored.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/clients` | Create a client |
| `GET` | `/api/clients` | List clients in the current workspace |
| `GET` | `/api/clients/:clientId` | View one client |
| `PATCH` | `/api/clients/:clientId` | Edit a client |
| `DELETE` | `/api/clients/:clientId` | Delete a client, its contacts, contracts, deals, and follow-ups |
| `POST` | `/api/clients/:clientId/contacts` | Add a contact to a client |
| `GET` | `/api/clients/:clientId/contacts` | List a client's contacts |
| `GET`, `PATCH`, `DELETE` | `/api/clients/:clientId/contacts/:contactId` | View, edit, or delete a contact |

Client fields are `companyName`, `email`, `phoneNumber`, `website`, `address`, and optional `contractRenewalDate`. Contact fields are `name`, `email`, `phoneNumber`, and `jobTitle`. A contact operation first checks that its parent client belongs to the caller's workspace. Records from another workspace return `404`.

Client create, list, view, and edit responses include a computed `healthScore` with a score from 0 to 100, a status, a short reason, and supporting counts/dates. It uses the latest client/contact/contract/deal/follow-up activity, pending overdue follow-ups, recent won/lost deals, and the nearest upcoming renewal date from active contracts. If a client has no active contract, the optional `contractRenewalDate` client field remains a fallback. Health scores are recalculated on read and are scoped to the authenticated workspace.

The initial scoring weights are simple: activity older than 30, 60, or 90 days costs 10, 20, or 30 points; each overdue follow-up costs 15 points up to 45; recent lost deals cost 15 each up to 30; recent won deals add 5 points each up to 10; and a passed renewal date costs 25 points, a renewal within 30 days costs 15, and one within 60 days costs 8. Scores of 80–100 are `healthy`, 50–79 are `needs attention`, and 0–49 are `at risk`.

### Client CSV import and export

Both CSV endpoints require `Authorization: Bearer <token>` and use the authenticated user's workspace.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/clients/export` | Download workspace clients as CSV |
| `POST` | `/api/clients/import` | Import clients from a multipart upload in the `file` field |

The import accepts `.csv` files with a CSV content type and validates the UTF-8 and parsed CSV content. The header must include `companyName`; supported optional columns are `email`, `phoneNumber`, `website`, `address`, and `contractRenewalDate`. Unknown columns, including workspace or system fields, are rejected. Rows with missing company names, invalid email addresses, invalid renewal dates, or emails already present in the workspace or earlier in the upload are skipped with a row number and reason. The response includes `summary` (`totalRows`, `importedCount`, `skippedCount`), `importedRows` with created IDs, and `skippedRows` with reasons.

Uploads are streamed to a temporary disk file and parsed incrementally. The limits are 2 MB per file, 1,000 data rows, and 16 KB per CSV record. The temporary file is removed after processing. Exports are streamed from MongoDB and prefix spreadsheet formula-like values with an apostrophe before CSV escaping to reduce formula injection risk.

## Deals API

Deal endpoints require `Authorization: Bearer <token>`. A deal must reference a client in the authenticated user's workspace. The API assigns the workspace from the authenticated user and ignores any workspace ID in the request body.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/deals` | Create a deal |
| `GET` | `/api/deals` | List deals in the current workspace |
| `GET` | `/api/deals/:dealId` | View one deal |
| `PATCH` | `/api/deals/:dealId` | Edit deal fields or change its `status` |
| `DELETE` | `/api/deals/:dealId` | Delete a deal |

Create and update requests use `title`, `client` (client ID), `dealValue` (non-negative number), `expectedClosingDate` (date string), and optionally `status`. New deals default to `new lead`. Valid statuses are `new lead`, `contacted`, `qualified`, `proposal sent`, `negotiation`, `won`, and `lost`. Deleting a client also deletes its deals.

## Follow-ups API

Follow-up endpoints require `Authorization: Bearer <token>`. Create requests must link exactly one workspace-owned `client` or `deal` ID. The API assigns the workspace from the authenticated user.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/follow-ups` | Create a follow-up |
| `GET` | `/api/follow-ups` | List follow-ups; each includes `isOverdue` |
| `GET` | `/api/follow-ups/overdue` | List pending follow-ups past their due date |
| `GET` | `/api/follow-ups/:followUpId` | View a follow-up |
| `PATCH` | `/api/follow-ups/:followUpId` | Edit title, notes, due date, or status |
| `PATCH` | `/api/follow-ups/:followUpId/complete` | Mark it completed |
| `DELETE` | `/api/follow-ups/:followUpId` | Delete a follow-up |

Create requests use `title`, optional `notes`, `dueDate` (ISO date or date-time), and exactly one `client` or `deal` ID. Status defaults to `pending`. Statuses are `pending` and `completed`; each response includes `isOverdue`, which is true for pending follow-ups whose due date is before the current UTC date. Deleting a client or deal also removes follow-ups linked to it.

## Contracts and renewals API

Contract endpoints require `Authorization: Bearer <token>`. Each contract references a client in the authenticated user's workspace, and the API assigns the workspace from the token.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/contracts` | Create a contract |
| `GET` | `/api/contracts` | List workspace contracts |
| `GET` | `/api/contracts/upcoming-renewals?days=30` | List active contracts renewing from today through the requested number of days |
| `GET` | `/api/contracts/:contractId` | View one contract |
| `PATCH` | `/api/contracts/:contractId` | Edit contract fields |
| `DELETE` | `/api/contracts/:contractId` | Delete a contract |

Create requests require `contractName`, `client`, `startDate`, `endDate`, `renewalDate`, and a non-negative numeric `value`. Dates accept `YYYY-MM-DD` or an ISO date-time; the end date and renewal date cannot precede the start date. Status defaults to `active`; valid statuses are `active`, `renewed`, `expired`, and `cancelled`. The upcoming-renewals endpoint defaults to 30 days and accepts `days` from 1 to 365; it includes the start and final calendar dates and returns `daysUntilRenewal`. Only active contracts are included. Deleting a client also deletes its contracts.

## Activity timeline and audit API

`GET /api/activities` requires `Authorization: Bearer <token>` and returns the authenticated workspace's activity entries, newest first. Optional query parameters are:

| Parameter | Purpose |
| --- | --- |
| `recordType` | Filter by `client`, `contact`, `deal`, `followUp`, or `contract` |
| `recordId` | Filter to one related record ID |
| `from`, `to` | Filter by inclusive ISO date or ISO date-time range; date-only values use UTC calendar days |
| `page`, `limit` | Paginate results; defaults are page 1 and 50 entries, with a maximum limit of 100 |

Example: `GET /api/activities?recordType=deal&from=2026-12-01&to=2026-12-10&limit=25`. The response contains `activities` and `pagination` (`page`, `limit`, `total`, and `totalPages`). Each activity includes `workspace`, `performedBy` (name only), `actionType` (`created`, `updated`, `deleted`, or `noteAdded`), `recordType`, `recordId`, `description`, `changedFields`, and `occurredAt`; meeting summary activities also include `details`.

The API records create, update, and delete actions for clients, contacts, deals, follow-ups, and contracts. Completing or reopening a follow-up is recorded as an update. Activity descriptions are generic; audit entries retain changed field names but never request values, passwords, or before/after data. Deleting a client or deal records the parent deletion, including that linked records were removed.

## AI meeting notes assistant

The meeting notes assistant uses Gemini through the backend only. Set `GEMINI_API_KEY` in `server/.env`; `GEMINI_MODEL` is optional and defaults to `gemini-3.8-flash`. Never put this key in frontend environment variables or source files. Restart the backend after changing its environment.

| Method | Endpoint | Permission | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/clients/:clientId/meeting-notes/generate` | Read clients | Generate a summary, key points, action items, and suggested follow-ups from `{ "notes": "..." }` |
| `POST` | `/api/clients/:clientId/meeting-notes/save-summary` | Write clients | Save an edited `{ "summary": "..." }` to that client's activity timeline |
| `POST` | `/api/clients/:clientId/follow-up-message/generate` | Read clients | Generate an email or short message using client, deal, and follow-up context |
| `POST` | `/api/deals/:dealId/follow-up-message/generate` | Read deals | Generate an email or short message using deal, client, and follow-up context |

Both endpoints require a JWT and verify that the client belongs to the authenticated workspace. The notes input is limited to 48 KB. ClientPulse does not persist raw meeting notes. Gemini is called with storage disabled; only a summary is saved when a user chooses **Save summary to timeline**. The response is requested as structured JSON and validated before it is returned. The assistant never updates client fields. Suggested follow-ups start unselected; users edit them, choose due dates, and confirm creation. The frontend then calls the existing `POST /api/follow-ups` endpoint for each confirmed item, which applies the normal follow-up permission and workspace checks.

The message endpoints also require a JWT and use the authenticated workspace for every CRM lookup. Their JSON body requires `tone` (`professional`, `friendly`, or `brief`) and `channel` (`email` or `message`). Each returns a validated `followUpMessage` with `subject` and `message`. The frontend keeps the draft editable and only copies it to the clipboard when requested; ClientPulse does not send email or chat messages.

## Dashboard API

`GET /api/dashboard` requires `Authorization: Bearer <token>` and returns summary counts and values, one pipeline entry for each deal stage, and active contract renewals due from today through the next 30 calendar days. Active deals are deals outside the `won` and `lost` stages. Every query is scoped to the authenticated user's workspace. Empty workspaces return zero summary values, zeroed pipeline stages, and an empty `upcomingRenewals` list.

The response is wrapped in `dashboard` and contains `generatedAt`, `renewalWindowDays`, `summary`, `dealPipeline`, and `upcomingRenewals`. The summary includes total clients and contacts, active/won/lost deal counts, active deal value, pending and overdue follow-up counts, and upcoming renewal count. Each pipeline item contains `stage`, `count`, and `value`; each upcoming renewal contains its contract fields, populated client company name, and `daysUntilRenewal`.

## Health check

Open `http://localhost:5000/api/health` to check the API. The response includes the MongoDB connection state. The API can start while MongoDB is unavailable so the health endpoint remains accessible during setup.

## Project structure

```text
client/       React application (Vite)
server/       Express API and MongoDB connection
```
