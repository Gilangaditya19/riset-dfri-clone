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

Under **Manajemen Riset → Data Periset**, operators can manage researcher names, proposal titles, and budget ceilings. RAB pos use four standard jenis belanja (Belanja Bahan Riset, Belanja Jasa Lainnya, Jasa Profesi, Perjalanan Dinas Biasa/ Dalam Kota), and each researcher's pagu is divided over the pos of their proposal; the pagu is the sum of that division. Once divided, a Kredit may not exceed the researcher's remaining allocation on its pos, and the allocations of a proposal's researchers may not exceed each pos. Researchers whose pagu is not divided yet keep the old behavior until they are edited. Apply `supabase/migrations/202612260002_researcher_budget_allocations.sql` before using this. When adding a transaction, choose its researcher and proposal. Approved Kredit reduces the remaining budget; pending Kredit reserves funds without reducing it until approval. Approved Debet adds to Saldo Kas but does not consume the budget. Because Debet has no pagu limit, the form and the approval dialog ask for confirmation when a Debet is Rp1 miliar or more, or larger than the total pagu of all proposals. No BKU is issued by the database on save, starting at 001 each transaction month; changing a saved transaction to a different month assigns a number in that month.

Under **Manajemen Riset → Data RPD**, linked researcher accounts can save Rencana Penarikan Dana drafts, submit itemized goods for operator/admin verification, and edit their requests. Operators/admins can also create and edit requests for any researcher by selecting that researcher; they may verify their own submissions. Changes to a submitted or approved request return it to pending verification. The page uses the linked proposal, research center, and researcher contact; researchers can update their contact there. Item images use the private Supabase Storage bucket `rpd-images` (JPG, PNG, or WebP up to 5 MB). Apply `supabase/migrations/202612170001_rpd_requests.sql`, `supabase/migrations/202612170002_rpd_staff_management.sql`, and `supabase/migrations/202612170003_grant_dfri_private_usage.sql` after the earlier migrations before using this feature; storage is subject to the Supabase project's quota.

Under **Transaksi & Keuangan → Rekap Pembelian**, operators/admins pick a researcher and then one approved RPD request at a time (one shopping group; RPD requests are never merged), copy that request's itemized goods into a purchase recap, mark each item as awaiting purchase or purchased, and store one or more invoice and goods-receipt documents per item. Tim Keuangan can view the recap and documents without changing them. Item data is snapshotted from the approved RPD so later RPD resubmissions do not rewrite the purchase record; documents use the private Supabase Storage bucket `purchase-documents` (PDF, JPG, PNG, or WebP up to 10 MB). Apply `supabase/migrations/202612220001_purchase_rekap.sql` through `202612220005_purchase_image_access.sql` and `202612230002_purchase_per_rpd_request.sql` after the earlier migrations before using this feature (`202612220002` may be skipped; `202612230002` retires both older sync functions).

Under **Transaksi & Keuangan → Pengajuan RPD**, operators, Tim Keuangan, and admins see every approved RPD request and record whether the signature block below the RPD has been signed by the head of the research center (*Menyetujui, Kepala Pusat Riset*) and by the team leader (*Pengusul, Ketua Tim Periset*). Filter by either signature (signed / not yet signed), research center, or text. The database stamps who recorded each signature and when, and clears both marks if the request leaves the approved state (for example when it is edited and resubmitted), because the new document needs fresh signatures. Tim Keuangan can also open **Data RPD** read-only: pick a researcher, view their submitted RPD requests (drafts stay private) with item photos, and export PDF, Excel, or HPS, without creating, editing, or reviewing requests. Apply `supabase/migrations/202612230003_rpd_signature_status.sql` and then `202612230004_finance_rpd_access.sql` before using this page; without them the page shows a notice and the rest of the app keeps working.

On the same page, the **Dokumen TTD** column uploads the scanned or exported RPD after it has been signed (PDF, JPG, PNG, or WebP, up to 10 MB, several files per RPD). Files go to the private `rpd-signed-documents` bucket and open through short-lived signed links; only operators, Tim Keuangan, and admins can see them. The uploader or an admin can delete a document. Documents uploaded before the request's latest approval stay listed but are marked *Sebelum persetujuan terakhir* and do not count as uploaded in the filter and summary. Uploading does not tick the signature boxes: whoever uploads checks the document and marks the signatures it shows. Apply `supabase/migrations/202612230006_rpd_signed_documents.sql` to enable the column.

**Manajemen Riset → Pengajuan SPPD** (Surat Perintah Perjalanan Dinas) lets a researcher, or an operator/admin on their behalf, file a business trip. A request lists:
- who travels (the researcher and team members, with optional NIP; names from the same proposal are suggested);
- the destination and an optional purpose;
- departure and return dates;
- the transport type (pesawat, kereta, kendaraan roda 4, or roda 2), with the flight, train, or vehicle details and the departure times;
- the lodging;
- the estimated cost.

The estimate is computed from three rates: uang harian per person per day, penginapan per person per night, and transport as one total for everyone. Days are counted inclusively, and nights are days minus one. Requests follow the RPD lifecycle: save as a draft, submit for verification, then an operator/admin approves or returns them with a note. Editing a submitted or approved request sends it back for verification. Tim Keuangan sees submitted requests read-only. Apply `supabase/migrations/202612230007_sppd_requests.sql` before using the page; without it the page shows a notice.

Photos are compressed in the browser before every upload: RPD item images, purchase documents, signed RPD documents, and SPPD documents. JPG, PNG, and WebP files over 300 KB are resized so the longest side is at most 2000 px and saved as JPEG (quality 0.82). This drops location metadata and usually turns a 4–12 MB phone photo into a few hundred KB. PDFs, small images, and images that would not shrink by at least 10 % are uploaded unchanged. The size limits (5 MB for RPD images, 10 MB for documents) apply to the compressed file, so originals up to 30 MB are accepted.

After an SPPD is approved, **Transaksi & Keuangan → Rekap SPPD** collects what was actually spent:
- Operators, Tim Keuangan, and admins pick the SPPD and upload its supporting documents: surat tugas, tiket/boarding pass, invoice penginapan, kwitansi, laporan perjalanan, and others. Files are PDF, JPG, PNG, or WebP up to 10 MB, stored in the private `sppd-documents` bucket.
- They enter the actual uang harian, transport, penginapan, and other costs, shown next to the estimate, and choose the RAB line and the realization date.
- A realization can be submitted once the trip has started and at least one kwitansi has been uploaded.

Submitting creates a pending Kredit transaction for the researcher. It is checked against the researcher's, the proposal's, and the RAB line's remaining budget, and it is verified in **Verifikasi Pembayaran** like any other transaction. It can also be verified directly from Rekap SPPD by Ketua Divisi, Tim Keuangan, or an admin, but never by the person who submitted it. Once approved, the amount counts as realisasi and reduces the researcher's sisa pagu.

While a realization is waiting or approved, the SPPD, its documents, and the transaction are locked. To change a pending realization, the submitter withdraws it. A rejected realization can be corrected and submitted again, which creates a new transaction; the rejected one stays as history. Ketua Divisi can open the page to check the documents and verify, without editing anything. Apply `supabase/migrations/202612230010_sppd_realizations.sql` to enable it.

**Laporan & Monitoring → Rekap Realisasi** summarizes realisasi for one fiscal year. Realisasi means approved Kredit transactions, including SPPD realizations. Filter by funding source (BKU/RIIM) and research center. The page shows realisasi:
- per month, with cumulative absorption and pending amounts;
- per procurement method (E-Commerce, Penyedia, Swakelola);
- per funding source, with pagu and sisa;
- per research center × month, with pagu (sum of researcher pagu) and sisa;
- per researcher, with pagu, sisa, and pending amounts (researchers without realisasi are listed too);
- per jenis belanja, and per researcher × jenis belanja (allocation against realisasi);
- per proposal (code = Tim Program project ID or contract number).

It also shows the organization's monthly cash balance: approved Debet minus Kredit, with the opening balance carried from earlier years. A cross-check confirms every table adds up to the same total. **Unduh Excel** exports all tables to one worksheet laid out like the BKU spreadsheet. Ketua Divisi, Tim Keuangan, admins, and operators can open it. Operators read every transaction and profile, like Tim Keuangan, once `supabase/migrations/202612260001_operator_read_transactions.sql` is applied; verifying transactions stays with Ketua Divisi, Tim Keuangan, and admins. Expenditure accounts (akun 521211, 524111, …), RO, and pengembalian dana are not tracked yet.

**Temporary:** until profile data from Tim Program is available, Tim Keuangan has every operator permission in addition to its own verification access. The switch is `FINANCE_ACTS_AS_OPERATOR` in `src/demo.mjs` plus `supabase/migrations/202612230005_finance_operator_access.sql`, which widens `dfri_private.has_role`. To restore the normal finance role, set the flag to `false` and run the original `has_role` definition quoted in that migration; finance then keeps the read-only RPD access and signature marking from `202612230004`.

Printed and Excel RPD documents end with a signature block: **Menyetujui, Kepala <pusat riset>** (name, NIP and signing city set per center under **Kelola Pusat Riset**) and **Pengusul** (the team leader's name and NIP, editable by the researcher on the RPD page or by operators in Data Periset), dated when the request was submitted. The signature space is left empty for the official electronic-signature mark. Apply `supabase/migrations/202612230001_rpd_signatures.sql`.

On the operator dashboard, choose BKU or RIIM, then **Per Pusat Riset** to pick a center and optionally one researcher; the budget cards, chart, researcher table and the proposal RAB breakdown follow that choice. A proposal can fund several research centers (`supabase/migrations/202612220006_proposal_funding_source.sql` and `202612220007_proposal_center_ids.sql`); the centers chosen on the proposal are authoritative, and researchers can only be assigned to one of them.

Under **Manajemen Riset → Daftar Proposal**, operators can manage the same proposal records, including fiscal year, optional Tim Program project ID, contract number, type, scheme, period, status, and research center. The fiscal-year picker offers the current year and following four years while retaining years already present in the data. A Tim Program project ID can be reused across different fiscal years, but not twice within one year. Filter and export proposals by fiscal year. Add a new center from the proposal form; filter by center or rename and remove unused centers from the list. Proposals linked to transactions and centers used by proposals cannot be deleted. Ketua Divisi can browse the proposal list and details without editing them. The project ID is a mapping field only; live synchronization with the Tim Program app is not configured yet.

The proposal form supports an itemized RAB using budget-line names and rupiah amounts; the total proposal ceiling is calculated from those lines. The total must match, transaction-linked lines cannot be removed, and a line cannot be lowered below its approved or pending commitments. RAB revisions, researcher/program submission and approval states, and the Tim Program data template are not implemented yet.

The demo covers the operator dashboard, proposal list and detail, transaction list/detail and create/edit/delete, payment and budget views, the user guide, and appearance settings. Transactions can be saved as drafts or submitted to the shared payment queue. The browser can export the proposal list as CSV and print the proposal detail. Signed-in operators can change their own password under **Settings → Password**. Contact your administrator for profile changes or forgotten password resets.

The dashboard budget progress and budget card count approved transactions; they do not prove that funds have been paid or that an SP2D has been issued. Disbursement and SP2D status are not recorded in the current data model. Payment approvals, budget card, and the transaction list are reconstructions from shipped frontend code; the original views could not be verified. The migrations define demo roles, row-level security, and server-side transaction validation. This is not production authentication; two-factor enrollment and document services are not implemented. See [the sitemap](docs/SITEMAP.md) for the source UI contract. Captured site data is not included.

Under **Transaksi & Keuangan → Kwitanku**, try a fictional invoice sample or a non-sensitive local file, edit the receipt, and export the Excel workbook. Kwitanku also includes its PPN and DPP calculator. Receipts are separate from DFRI transactions.

Run `npm test` for the DFRI and Kwitanku suites, `npm run lint` for lint, and `npm run build` for the static bundle.
