# Ship chat, tasks and activity feed (prompt 27, Part A.9)

Flag: `ship_collab` (off by default). When on, an expanded ship in the fleet registry shows a **Team** block with three tabs.

| Tab | Who reads | Who writes |
|---|---|---|
| Chat | every member | every member; a message is deleted by its author or an admin |
| Tasks | every member | fleet manager and above open, assign, edit and delete; the assignee may mark their own task done or open again |
| Activity | every member | written by the server: the `company_audit` rows for ships, photos, photo notes, messages and tasks |

Invites, roles, company settings and logos stay in the admin audit log (`/audit`, admin only); the members' feed (`/activity`) never lists them.

Nothing is sent outside the app: no e-mail, push or chat notification.

## Data

Migration `db/d1/0016_ship_collaboration.sql`: `ship_messages` and `ship_tasks`, each with `company_id` and `ship_id`. Access checks are the company router's own (`requireMember`, `getShip`). A task can only be assigned to a member of the same company. When a member leaves, their open tasks go back to unassigned. Deleting a ship or company deletes its messages and tasks.

Routes: `GET/POST /api/v1/companies/:cid/ships/:sid/messages`, `DELETE .../messages/:mid`, `GET/POST .../tasks`, `PATCH/DELETE .../tasks/:tid`, `GET /api/v1/companies/:cid/activity[?ship=:sid]`. Contract: `src/contracts/shipCollab.ts`.
