# Pendanaan Riset DFRI — operator and verification demo

A standalone React/Vite recreation with fictional data. It does not connect to BRIN. Do not enter production credentials or sensitive information.

## Run locally

With Node.js 20.19+ or 22.12+, run from the repository root:

```sh
npm ci
npm run dev
```

Open [http://localhost:5173/login](http://localhost:5173/login) and choose a demo account:

| Role | Email | Password |
| --- | --- | --- |
| Operator | `operator@example.test` | `demo-operator` |
| Ketua Divisi | `ketua@example.test` | `demo-ketua` |

Submit a transaction as Operator, then sign in as Ketua Divisi to approve it or reject it with a required note. The Operator can see the decision and note, edit a rejected submission, and send it back to the queue. Decisions and edits are stored in this browser only. Clearing site storage restores the seed.

Under **Manajemen Riset → Data Periset**, operators can manage researcher names, proposal titles, and budget ceilings. When adding a transaction, choose its researcher and proposal. Approved transactions reduce the remaining budget; pending transactions reserve funds without reducing it until approval. Both dashboards show the same budget summary.

The demo covers the operator dashboard, proposal list and detail, transaction list/detail and create/edit/delete, payment and budget views, the user guide, and profile/password/appearance settings. Transactions can be saved as drafts or submitted to the local payment queue. The browser can export the proposal list as CSV and print the proposal detail.

Payment approvals, budget card, and the transaction list are reconstructions from shipped frontend code; the original views could not be verified. Role checks are client-side only. Production authentication, two-factor enrollment, document services, and server-side authorization are not implemented. See [the sitemap](docs/SITEMAP.md) for the source UI contract. Captured site data is not included.

Under **Transaksi & Keuangan → Kwitanku**, try a fictional invoice sample or a non-sensitive local file, edit the receipt, and export the Excel workbook. Kwitanku also includes its PPN and DPP calculator. Receipts are separate from DFRI transactions.

Run `npm test` for the DFRI and Kwitanku suites, `npm run lint` for lint, and `npm run build` for the static bundle.
