# Pendanaan Riset Organisasi Riset Penerbangan dan Antariksa

The main navigation adapts the [React Bits Gooey Nav](https://github.com/DavidHDev/react-bits/tree/c58b18c20c0ef0e22a22b01fec3ae2ff59f5d5e3/src/content/Components/GooeyNav) JavaScript/CSS component; its [license](src/gooey-nav/LICENSE.md) is included.
The login intro uses the [React Bits Lightfall](https://reactbits.dev/backgrounds/lightfall) JavaScript/CSS component; its [license](src/lightfall/LICENSE.md) is included.
The dashboard hero uses the [React Bits ShapeWaves](https://reactbits.dev/backgrounds/shape-waves) JavaScript/CSS component; its [license](src/shapewaves/LICENSE.md) is included.

A standalone React/Vite recreation with fictional data. It does not connect to BRIN. Do not enter production credentials or sensitive information.

## Run locally

With Node.js 22.12+ or a newer supported LTS release, run from the repository root:

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for your Supabase project. A database administrator must apply the files under `supabase/migrations/` in order before the app can sign in or load data. Use only a publishable key in Vite, never a service-role key.

For a local app pointed at a separate staging project, put that project's URL and publishable key in the Git-ignored `.env.staging.local` file, then run `npm run dev -- --mode staging --port 5174`. This keeps the staging connection separate from `.env.local`; it does not make the database itself local. Never put a service-role key in either frontend environment file. Do not apply migrations to an existing project until its environment and migration history are confirmed; review and test the ordered migration files on a fresh staging project first.

The seeded shared accounts are disabled by the migrations. Ask your administrator to provision individual Supabase Auth accounts with matching DFRI profiles (`operator`, `ketua_divisi`, `researcher`, `program`, `finance`, or `admin`), then sign in at [http://localhost:5173/login](http://localhost:5173/login). A researcher account must also be linked to its row in `researchers.profile_id`; this limits proposal visibility to that researcher's own project. Manage account roles and these links through a trusted administrator process, not from the browser or a service-role key.

Operators manage proposal and researcher data. Tim Program and periset can view permitted proposals; a proposal/RAB submission and revision workflow is not implemented. Periset can submit itemized RPD requests as described below. Tim Keuangan and administrators can create and process transactions, while Ketua Divisi, Tim Keuangan, and administrators can review submissions. A user cannot review their own transaction. Researchers only see a proposal after their account is linked to its researcher record. DFRI data is shared through Supabase. Existing browser-only demo data is not uploaded, and clearing browser storage does not reset shared data.

Under **Manajemen Riset → Data Periset**, operators can manage researcher names, proposal titles, and budget ceilings. When adding a transaction, choose its researcher and proposal. Approved Kredit reduces the remaining budget; pending Kredit reserves funds without reducing it until approval. Approved Debet adds to Saldo Kas but does not consume the budget. No BKU is issued by the database on save, starting at 001 each transaction month; changing a saved transaction to a different month assigns a number in that month.

Under **Manajemen Riset → Data RPD**, linked researcher accounts can save Rencana Penarikan Dana drafts, submit itemized goods for operator/admin verification, and edit their requests. Operators/admins can also create and edit requests for any researcher by selecting that researcher; they may verify their own submissions. Changes to a submitted or approved request return it to pending verification. The page uses the linked proposal, research center, and researcher contact; researchers can update their contact there. Item images use the private Supabase Storage bucket `rpd-images` (JPG, PNG, or WebP up to 5 MB). Apply `supabase/migrations/202612170001_rpd_requests.sql`, `supabase/migrations/202612170002_rpd_staff_management.sql`, and `supabase/migrations/202612170003_grant_dfri_private_usage.sql` after the earlier migrations before using this feature; storage is subject to the Supabase project's quota.

Under **Transaksi & Keuangan → Rekap Pembelian**, operators/admins pick a researcher and then one approved RPD request at a time (one shopping group; RPD requests are never merged), copy that request's itemized goods into a purchase recap, mark each item as awaiting purchase or purchased, and store one or more invoice and goods-receipt documents per item. Tim Keuangan can view the recap and documents without changing them. Item data is snapshotted from the approved RPD so later RPD resubmissions do not rewrite the purchase record; documents use the private Supabase Storage bucket `purchase-documents` (PDF, JPG, PNG, or WebP up to 10 MB). Apply `supabase/migrations/202612220001_purchase_rekap.sql` through `202612220005_purchase_image_access.sql` and `202612230002_purchase_per_rpd_request.sql` after the earlier migrations before using this feature (`202612220002` may be skipped; `202612230002` retires both older sync functions).

Printed and Excel RPD documents end with a signature block: **Menyetujui, Kepala <pusat riset>** (name, NIP and signing city set per center under **Kelola Pusat Riset**) and **Pengusul** (the team leader's name and NIP, editable by the researcher on the RPD page or by operators in Data Periset), dated when the request was submitted. The signature space is left empty for the official electronic-signature mark. Apply `supabase/migrations/202612230001_rpd_signatures.sql`.

On the operator dashboard, choose BKU or RIIM, then **Per Pusat Riset** to pick a center and optionally one researcher; the budget cards, chart, researcher table and the proposal RAB breakdown follow that choice. A proposal can fund several research centers (`supabase/migrations/202612220006_proposal_funding_source.sql` and `202612220007_proposal_center_ids.sql`); the centers chosen on the proposal are authoritative, and researchers can only be assigned to one of them.

Under **Manajemen Riset → Daftar Proposal**, operators can manage the same proposal records, including fiscal year, optional Tim Program project ID, contract number, type, scheme, period, status, and research center. The fiscal-year picker offers the current year and following four years while retaining years already present in the data. A Tim Program project ID can be reused across different fiscal years, but not twice within one year. Filter and export proposals by fiscal year. Add a new center from the proposal form; filter by center or rename and remove unused centers from the list. Proposals linked to transactions and centers used by proposals cannot be deleted. Ketua Divisi can browse the proposal list and details without editing them. The project ID is a mapping field only; live synchronization with the Tim Program app is not configured yet.

The proposal form supports an itemized RAB using budget-line names and rupiah amounts; the total proposal ceiling is calculated from those lines. The total must match, transaction-linked lines cannot be removed, and a line cannot be lowered below its approved or pending commitments. RAB revisions, researcher/program submission and approval states, and the Tim Program data template are not implemented yet.

The demo covers the operator dashboard, proposal list and detail, transaction list/detail and create/edit/delete, payment and budget views, the user guide, and appearance settings. Transactions can be saved as drafts or submitted to the shared payment queue. The browser can export the proposal list as CSV and print the proposal detail. Signed-in operators can change their own password under **Settings → Password**. Contact your administrator for profile changes or forgotten password resets.

The dashboard budget progress and budget card count approved transactions; they do not prove that funds have been paid or that an SP2D has been issued. Disbursement and SP2D status are not recorded in the current data model. Payment approvals, budget card, and the transaction list are reconstructions from shipped frontend code; the original views could not be verified. The migrations define demo roles, row-level security, and server-side transaction validation. This is not production authentication; two-factor enrollment and document services are not implemented. See [the sitemap](docs/SITEMAP.md) for the source UI contract. Captured site data is not included.

Under **Transaksi & Keuangan → Kwitanku**, try a fictional invoice sample or a non-sensitive local file, edit the receipt, and export the Excel workbook. Kwitanku also includes its PPN and DPP calculator. Receipts are separate from DFRI transactions.

Run `npm test` for the DFRI and Kwitanku suites, `npm run lint` for lint, and `npm run build` for the static bundle.
