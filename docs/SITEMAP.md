# Pendanaan Riset Organisasi Riset Penerbangan dan Antariksa — frontend sitemap

The production Vite entry `assets/app-GEdqShpa.js` maps **41** `./pages/**/*.tsx` modules to hashed chunks. The tables identify all 41 resolver entries, including one modal used as a child component. Component names below omit `.tsx`. Paths are taken from bundled Wayfinder definitions or first-party links, breadcrumbs, and submit handlers. They describe the client contract, not proof that a Laravel route is registered or available to a particular role. No live write operations were made.

The public login HTML identifies the Inertia component as `auth/login` and provides the shared keys `auth`, `errors`, `flash`, `name`, and `sidebarOpen`, plus `status`, `canResetPassword`, and `canRegister`. Read-only browser testing confirmed the operator dashboard, proposal list and detail, transaction create form, user guide, profile, password, and appearance. Payment approvals, budget card and transaction list still returned HTTP 502 after a spaced retry with normal navigations. Two-factor navigation requires a separate confirmation. The demo's unavailable views are based on static contracts, not captured responses.

## Layouts and sidebar

- **App** (`app-layout-KpPjY623.js`): collapsible sidebar (initial state from `sidebarOpen`), breadcrumbs, notification bell, and user menu. Sidebar uses `auth.user.permissions` and `auth.user.roles`: an array means any matching permission, empty groups are omitted, and `super_admin` sees all items. It reads the application name and user notifications/unread count. The shell submits POST `/notifications/{id}/read`, POST `/notifications/read-all`, and POST `/logout`; the user menu also links to settings and offers theme controls.
- **Settings** (`layout-cnwQV9TZ.js`): nested within App, with Profile, Password, Two-Factor Auth, and Appearance links.
- **Auth** (`auth-layout-D_hJa2vs.js`): centered authentication card, home-linked brand, background `/login-bg.svg`, and toast UI, no App sidebar.
- **Standalone**: welcome has public branding and a Log in/Dashboard CTA; required password change uses a standalone card. Neither has the App sidebar.

| App sidebar group | Links (required permission if restricted) |
| --- | --- |
| Dashboard | Dashboard `/dashboard` |
| Master Data | Organisasi Riset `/organizations` (`manage_organizations`); Manajemen Pengguna `/users` (`manage_users`); Peran & Hak Akses `/roles` (`manage_roles`) |
| Manajemen Riset | Daftar Proposal `/proposals` (group: any of `view_proposals`, `manage_proposals`, `view_any_transaction`) |
| Transaksi & Keuangan | Verifikasi Pembayaran `/transactions/approvals` (`approve_transactions` or `create_transactions`); Audit Transaksi `/audit/transactions` (`suspend_transactions`); Verifikasi Perubahan RAB `/transactions/budget-revisions` (`verify_budget_revision`); Otorisasi Dana (SP2D) `/funding/authorization` (`authorize_funding`) |
| Laporan & Monitoring | Group requires `view_reports`; Rekapitulasi Global `/reports/recap` (`view_global_recap`); Kartu Kendali Anggaran `/reports/budget-card` (`view_budget_card`); Log Aktivitas `/reports/audit-log` (`view_audit_logs`) |
| Footer | User Guide `/user-guide` |

## Public and account

| Component (layout) | URL | Props read | Forms and actions |
| --- | --- | --- | --- |
| `welcome` (standalone) | `/` | `canRegister` is destructured; shared `auth.user` determines CTA | None; links to login or dashboard. No register module in resolver. |
| `auth/login` (Auth) | `/login` | `status`, `canResetPassword` | POST `/login` with email, password, remember; optional forgot-password link. |
| `auth/forgot-password` (Auth) | `/forgot-password` | `status` | POST `/forgot-password` with email. |
| `auth/reset-password` (Auth) | `/reset-password/{token}` | `token`, `email` | POST `/reset-password` with token, email, password and confirmation. |
| `auth/confirm-password` (Auth) | `/user/confirm-password` | None explicit | POST `/user/confirm-password` with password. |
| `auth/two-factor-challenge` (Auth) | `/two-factor-challenge` | None explicit | POST `/two-factor-challenge` with code or recovery code. |
| `auth/verify-email` (Auth) | `/email/verify` | `status` | POST `/email/verification-notification` to resend; POST `/logout`. |
| `auth/ForcePasswordChange` (standalone) | `/password/change` | None explicit | POST `/password/change` with current password, new password and confirmation. |
| `settings/profile` (App + Settings) | `/settings/profile` | `mustVerifyEmail`, `status`, shared `auth.user` | PATCH `/settings/profile` (name/email), POST `/email/verification-notification`, DELETE `/settings/profile` (password confirmation). |
| `settings/password` (App + Settings) | `/settings/password` | None explicit | PUT `/settings/password` with current password, password and confirmation. |
| `settings/two-factor` (App + Settings) | `/settings/two-factor` | `requiresConfirmation`, `twoFactorEnabled` | POST / DELETE `/user/two-factor-authentication`, POST `/user/confirmed-two-factor-authentication` (code), POST `/user/two-factor-recovery-codes` (regenerate); GET QR, setup key and recovery codes through the two-factor helper. |
| `settings/appearance` (App + Settings) | `/settings/appearance` | Appearance hook, no page props | Local Light/Dark/System switch; no server form. |

## Dashboards and master data

All rows below use the **App** shell except the export modal.

| Component | URL | Props read | Forms and actions |
| --- | --- | --- | --- |
| `dashboard` | `/dashboard` | `orgStats`, `globalStats` | None. Base dashboard module; server selection among dashboard variants not observed. |
| `Dashboard/Executive` | `/dashboard/executive` (breadcrumb) | `orgStats`, `globalStats`, `topProposals`, `bottomProposals`, `recentTransactions` | GET `/dashboard?recent_page=…` to paginate. |
| `Dashboard/Lead` | `/dashboard/lead` (breadcrumb) | `organization`, `proposals`, `stats`, `topProposals`, `bottomProposals`, `recentTransactions`, `auditNotedCount`, shared `auth` | GET `/dashboard?recent_page=…` to paginate; links to approvals and proposal transactions. |
| `Dashboard/Operator` | `/dashboard/operator` (breadcrumb) | `proposals`, `auditNotedCount` | Links to proposal transactions and new transaction. |
| `Organizations/Index` | `/organizations` | `organizations`, shared `auth` | DELETE `/organizations/{id}`; create/edit links. |
| `Organizations/Form` | `/organizations/create`, `/organizations/{id}/edit` | `organization` (optional) | POST `/organizations` or PUT `/organizations/{id}` with code, name, and PPK/treasurer names and NIPs. |
| `Users/Index` | `/users` | `users`, `filters`, `all_roles`, `all_organizations` | GET `/users` for filters/pagination, GET `/users/export`, DELETE `/users/{id}`; create/edit links. |
| `Users/Form` | `/users/create`, `/users/{id}/edit` | `user` (optional), `roles`, `organizations` | POST `/users` or PUT `/users/{id}` with name, email, role, organization and password/confirmation fields. |
| `Roles/Index` | `/roles` | `roles` | DELETE `/roles/{id}`; create/edit links. |
| `Roles/Form` | `/roles/create`, `/roles/{id}/edit` | `role` (optional), `permissions` | POST `/roles` or PUT `/roles/{id}` with name and selected permissions. |
| `UserGuide` | `/user-guide` | None explicit | None; static navigation and instructions. |

## Proposals and CFPs

`P = /proposals/{proposalId}`, `C = P/csps/{cspId}`, and `T = P/transactions/{transactionId}`. The UI calls the `csps` records CFPs.

| Component | URL | Props read | Forms and actions |
| --- | --- | --- | --- |
| `Proposals/Index` | `/proposals` | `proposals`, `filters`, `organizations`, `pageTitle`, shared `auth` | GET list for search, type, organization, sort and paging; GET `/proposals/export`; DELETE `P`; create/edit/details links. |
| `Proposals/Form` | `/proposals/create`, `P/edit` | `proposal` (optional), `organizations`, shared `auth` | POST `/proposals` or PUT `P` with organization, type, title, researcher, contract and total funds. |
| `Proposals/Show` | `P` | `proposal`, `summary`, shared `auth` | POST `P/documents` (upload), DELETE `/documents/{documentId}`; GET `P/pdf` and `/documents/{documentId}/download`; links to budget, CFPs and transactions. |
| `Proposals/Budget` | `P/budget` | `proposal`, `budgetItems`, `pendingRevision` | POST `P/budget` (name/amount), PUT or DELETE `P/budget/{itemId}`, POST `P/budget-revisions` (items/notes). |
| `Csps/Index` | `P/csps` | `proposal`, `csps`, shared `auth` | DELETE `C`; create/edit/details links. |
| `Csps/Form` | `P/csps/create`, `C/edit` | `proposal`, `csp` (optional), `budget_items` | POST `P/csps` or multipart POST `C` with `_method=PUT` (title, description, Drive link, nominal, budget links/items and attachments); DELETE `/csp-attachments/{attachmentId}`. |
| `Csps/Show` | `C` | `proposal`, `csp`, `transactions`, `canApprove`, `canAddTransaction` | POST `C/submit`, `C/approve`, `C/reject` (rejection note); DELETE `C` or `C/transactions/{transactionId}`; attachment download and transaction create/edit links. |
| `Csps/TransactionForm` | `C/transactions/create`, `C/transactions/{transactionId}/edit` | `proposal`, `csp`, `budget_items`, `transaction` (optional) | POST `C/transactions` or POST `C/transactions/{transactionId}` with `_method=PUT` (CFP budget item, description, amount, date, SPJ link, recipient and status). |

## Finance, audit, and reporting

| Component | URL | Props read | Forms and actions |
| --- | --- | --- | --- |
| `Transactions/Index` | `P/transactions` | `proposal`, `transactions`, `summary`, `filters`, shared `auth` | GET list with search/status; DELETE `T`; create/edit and receipt/SPBy links. |
| `Transactions/Form` | `P/transactions/create`, `T/edit` | `proposal`, `budget_items`, `cfps`, `transaction` (optional) | Multipart POST `P/transactions` or POST `T` with `_method=PUT` (budget/CFP references, description, amount, date, document, SPJ link, recipient and status). |
| `Transactions/Approvals` | `/transactions/approvals` | `proposals`, `organizations`, `filters`, shared `auth` | GET list with status, organization and audit status; POST `T/approve` (note), `T/reject` (reason), `T/audit-revise` (note), `T/cancel-verification`; DELETE `T`. |
| `Transactions/BudgetRevisions/Index` | `/transactions/budget-revisions` | `revisions`, `filters` | GET list with status; POST `/budget-revisions/{id}/approve`, POST `/budget-revisions/{id}/reject`. |
| `Audit/Index` | `/audit/transactions` | `transactions`, `organizations`, `filters` | GET filters/export; POST `T/audit-hold`, `T/audit-pass`, `T/audit-revoke`; PATCH `T/audit-note`; POST `/audit/transactions/bulk-hold`, `bulk-pass`, or `bulk-revoke` with selected IDs and note. |
| `Funding/Authorization` | `/funding/authorization` | `proposals`, `filters`, `organizations` | GET search/organization filters; POST `/funding/{proposalId}/upload` (SP2D number, type, file). |
| `Reports/Recap` | `/reports/recap` | `stats` | No submit handler observed. |
| `Reports/AuditLog` | `/reports/audit-log` | `logs`, `users`, `filters` | GET filters/pagination; GET `/reports/audit-log/export`. |
| `Reports/BudgetCard` | `/reports/budget-card` | `data`, `organizations`, shared `auth` | GET organization filter; POST `P/transactions` (multipart), DELETE `T`, POST `T/cancel-verification`; edit and receipt/SPBy links; opens export modal. |
| `Reports/ExportReceiptsModal` (child dialog) | No standalone URL found; imported by `Reports/BudgetCard` | `open`, `onOpenChange`, `organizations`, `userOrganizationId`, `isSuperAdmin`, `proposalId`, `initialSearch`, `budgetItems` | POST `/reports/budget-card/export` (dates, status, organization, format, search, budget item and proposal context); GET `/reports/exports/{id}/status` until the API returns a download URL. |

## Stack and limits

- Laravel backend inferred from Wayfinder-style route/Form helpers and method overrides, with Inertia React and Vite code splitting. React and React DOM identify as **19.2.3**; compiled components use React Compiler memo-cache calls.
- The CSS uses Tailwind v4-style native layers, registered custom properties and OKLCH tokens; the exact Tailwind version was not embedded in the stylesheet header. Components follow shadcn/ui conventions with Radix primitives (`radix-ui` markers and `data-slot` wrappers), with Lucide icons, Sonner toasts and Recharts. Exact package versions other than React/React DOM aren't established by the captured headers.
- The demo uses a local mock data and action layer. The bundles expose UI behavior and expected prop shapes; they do not include backend controllers, middleware, server validation or permissions, or database state. Do not use production credentials or replay writes to the source site.
- REA parsed 109 JavaScript files with zero parse failures, but semantic alias analysis reached its resource bounds for the Vite entry. The resolver list and forms above were corroborated by direct inspection of the shipped chunks. The capture and raw analysis evidence are not tracked in this repository.
