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

The seeded shared accounts are disabled by the migrations. Ask your administrator to provision individual Supabase Auth accounts with matching DFRI profiles (`operator` or `ketua_divisi`), then sign in at [http://localhost:5173/login](http://localhost:5173/login).

Submit a transaction as Operator, then sign in as Ketua Divisi to approve it or reject it with a required note. The Operator can see the decision and note, edit a rejected submission, and send it back to the queue. DFRI data is shared through Supabase. Existing browser-only demo data is not uploaded, and clearing browser storage does not reset shared data.

Under **Manajemen Riset → Data Periset**, operators can manage researcher names, proposal titles, and budget ceilings. When adding a transaction, choose its researcher and proposal. Approved Kredit reduces the remaining budget; pending Kredit reserves funds without reducing it until approval. Approved Debet adds to Saldo Kas but does not consume the budget. No BKU is issued by the database on save, starting at 001 each transaction month; changing a saved transaction to a different month assigns a number in that month.

Under **Manajemen Riset → Daftar Proposal**, operators can manage the same proposal records, including contract number, type, scheme, period, status, and research center. Add a new center from the proposal form; filter by center or rename and remove unused centers from the list. Proposals linked to transactions and centers used by proposals cannot be deleted. Ketua Divisi can browse the proposal list and details without editing them.

The demo covers the operator dashboard, proposal list and detail, transaction list/detail and create/edit/delete, payment and budget views, the user guide, and appearance settings. Transactions can be saved as drafts or submitted to the shared payment queue. The browser can export the proposal list as CSV and print the proposal detail. Signed-in operators can change their own password under **Settings → Password**. Contact your administrator for profile changes or forgotten password resets.

Payment approvals, budget card, and the transaction list are reconstructions from shipped frontend code; the original views could not be verified. The migrations define demo roles, row-level security, and server-side transaction validation. This is not production authentication; two-factor enrollment and document services are not implemented. See [the sitemap](docs/SITEMAP.md) for the source UI contract. Captured site data is not included.

Under **Transaksi & Keuangan → Kwitanku**, try a fictional invoice sample or a non-sensitive local file, edit the receipt, and export the Excel workbook. Kwitanku also includes its PPN and DPP calculator. Receipts are separate from DFRI transactions.

Run `npm test` for the DFRI and Kwitanku suites, `npm run lint` for lint, and `npm run build` for the static bundle.
