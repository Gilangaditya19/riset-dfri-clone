# Pendanaan Riset DFRI — operator demo

A standalone React/Vite recreation with fictional data. It does not connect to BRIN. Do not enter production credentials or sensitive information.

## Run locally

With Node.js 20.19+ or 22.12+, run from the repository root:

```sh
npm ci
npm run dev
```

Open [http://localhost:5173/login](http://localhost:5173/login) and sign in with `operator@example.test` / `demo-operator`. Changes are stored in this browser only. Clearing site storage restores the seed.

The demo covers the operator dashboard, proposal list and detail, transaction list/detail and create/edit/delete, payment and budget views, the user guide, and profile/password/appearance settings. Transactions can be saved as drafts or submitted to the local payment queue. The browser can export the proposal list as CSV and print the proposal detail.

Payment approvals, budget card, and the transaction list are reconstructions from shipped frontend code; the original views could not be verified. Production authentication, two-factor enrollment, document services, server-side authorization, and other roles are not implemented. See [the sitemap](docs/SITEMAP.md) for the source UI contract. Captured site data is not included.

Under **Transaksi & Keuangan → Kwitanku**, try a fictional invoice sample or a non-sensitive local file, edit the receipt, and export the Excel workbook. Kwitanku also includes its PPN and DPP calculator. Receipts are separate from DFRI transactions.

Run `npm test` for the DFRI and Kwitanku suites, `npm run lint` for lint, and `npm run build` for the static bundle.
