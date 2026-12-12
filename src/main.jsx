import React, { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, Bell, BookOpen, ChartNoAxesCombined, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleUserRound, ClipboardList, FileSpreadsheet, FileText, History, LayoutDashboard, LogIn, Monitor, Moon, Plus, Printer, Save, Search, Send, Shield, Sun, Users, Wallet } from 'lucide-react'
import { approvedTotal, authenticate, available, budgetSummary, canAccessRoute, credentials, dateLabel, deleteResearcher, demoNotices, divisionHead, guide, migrateState, organizations, proposalBudgetItems, reviewTransaction, rupiah, saveResearcher, saveTransaction, seed, types } from './demo.mjs'
import '@fontsource-variable/instrument-sans'
import './style.css'

const Kwitanku = lazy(() => import('./kwitanku/Workspace.jsx'))

const key = 'dfri-demo-data'
const session = 'dfri-demo-session'
const proposalLink = p => '/proposals/' + p.id
const transactionLink = p => proposalLink(p) + '/transactions'
const titles = {
  '/dashboard': 'Dashboard Operator', '/proposals': 'Daftar Proposal Riset', '/transactions/approvals': 'Verifikasi Pembayaran',
  '/reports/budget-card': 'Kartu Kendali Anggaran', '/user-guide': 'Panduan Pengguna',
  '/settings/profile': 'Profile settings', '/settings/password': 'Password settings', '/settings/appearance': 'Appearance settings',
  '/settings/two-factor': 'Two-Factor Authentication',
  '/kwitanku': 'Kwitanku',
  '/periset': 'Data Periset', '/transactions/create': 'Tambah Transaksi',
}
function getState() {
  try { return migrateState(JSON.parse(localStorage.getItem(key)) || seed()) } catch { return seed() }
}
function Link({ to, className, children, ...props }) {
  return <a href={to} className={className} onClick={e => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    go(to)
  }} {...props}>{children}</a>
}
function go(path, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
  if (location.hash) requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView())
  else window.scrollTo(0, 0)
}
function App() {
  const [path, setPath] = useState(location.pathname)
  const [state, setLocalState] = useState(getState)
  const [role, setRole] = useState(() => {
    const stored = sessionStorage.getItem(session) || localStorage.getItem(session)
    return stored === 'ketua' ? 'ketua' : ['true', 'operator'].includes(stored) ? 'operator' : null
  })
  const [theme, setTheme] = useState(() => localStorage.getItem('dfri-demo-theme') || 'system')
  useEffect(() => { const change = () => setPath(location.pathname); addEventListener('popstate', change); return () => removeEventListener('popstate', change) }, [])
  useEffect(() => {
    const sync = event => { if (event.key === key || event.key === null) setLocalState(getState()) }
    addEventListener('storage', sync)
    return () => removeEventListener('storage', sync)
  }, [])
  function setState(update) {
    const next = typeof update === 'function' ? update(getState()) : update
    localStorage.setItem(key, JSON.stringify(next))
    setLocalState(next)
  }
  useEffect(() => {
    localStorage.setItem('dfri-demo-theme', theme)
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    if (!role && path !== '/login') go('/login', true)
    else if (role && (path === '/' || path === '/login' || !canAccessRoute(role, path))) go('/dashboard', true)
  }, [role, path])
  if (!role) return <Login state={state} signin={(accountRole, remember) => {
    (remember ? localStorage : sessionStorage).setItem(session, accountRole)
    setRole(accountRole)
  }} />
  if (!canAccessRoute(role, path)) return null
  const signout = () => { localStorage.removeItem(session); sessionStorage.removeItem(session); setRole(null) }
  const match = path.match(/^\/proposals\/(\d+)(?:\/transactions(?:\/(create|\d+)(?:\/(edit))?)?)?$/)
  const proposal = state.proposals.find(p => p.id === Number(match?.[1]))
  const trx = state.transactions.find(x => x.id === Number(match?.[2]) && x.proposal_id === proposal?.id)
  let heading = titles[path] || 'Halaman tidak ditemukan'
  let page
  const props = { state, setState, theme, setTheme, signout, role }
  const reviewId = path.match(/^\/verifikasi\/(\d+)$/)?.[1]
  if (path === '/dashboard' && role === 'ketua') {
    heading = 'Dashboard Ketua Divisi'
    page = <ReviewDashboard state={state} />
  } else if (reviewId) {
    const submission = state.transactions.find(t => t.id === Number(reviewId) && t.status !== 'DRAFT')
    const research = state.proposals.find(p => p.id === submission?.proposal_id)
    if (research) {
      heading = 'Detail Pengajuan'
      page = <ReviewDetail key={path} proposal={research} trx={submission} {...props} />
    }
  } else if (path === '/dashboard') page = <Dashboard state={state} />
  else if (path === '/periset') page = <Researchers {...props} />
  else if (path === '/transactions/create') page = <TransactionForm key={path} state={state} save={setState} role={role} />
  else if (path === '/proposals') page = <ProposalList state={state} />
  else if (path === '/reports/budget-card') page = <BudgetReport state={state} />
  else if (path === '/transactions/approvals') page = <Approvals state={state} />
  else if (path === '/user-guide') page = <Guide />
  else if (path === '/kwitanku') page = <Suspense fallback={<p>Memuat Kwitanku…</p>}><Kwitanku /></Suspense>
  else if (path.startsWith('/settings/') && titles[path]) page = <Settings key={path} path={path} {...props} />
  else if (proposal) {
    if (match[2] === 'create' || match[3] === 'edit' && trx) {
      heading = trx ? 'Edit Transaksi' : 'Input SPBY'
      page = <TransactionForm key={path} proposal={proposal} trx={trx} state={state} save={setState} role={role} />
    } else if (path === proposalLink(proposal)) {
      heading = proposal.title
      page = <ProposalDetails proposal={proposal} state={state} />
    } else if (!match[2] || trx) {
      heading = trx ? 'Detail Transaksi' : 'Transaksi'
      page = trx ? <TransactionDetail proposal={proposal} trx={trx} /> : <Transactions proposal={proposal} {...props} />
    }
  }
  document.title = heading + ' - Pendanaan Riset DFRI Demo'
  return <Shell path={path} heading={heading} {...props}>{page || <><h1>{heading}</h1><Link to="/dashboard">Kembali ke Dashboard</Link></>}</Shell>
}

function SiteFrame({ brandPath, navigation, account, children }) {
  return <div className="site-frame">
    <div className="site-masthead">
      <header className="site-header" onKeyDown={event => {
        const menu = event.target.closest('details[open]')
        if (event.key === 'Escape' && menu) {
          menu.open = false
          menu.querySelector('summary').focus()
        }
      }}>
        <Link to={brandPath} className="site-brand"><img src="/kwitanku/brin_logo_official.svg" alt="BRIN" /><span>Pendanaan Riset <strong>DFRI</strong></span></Link>
        {navigation}
        <div className="site-account">{account || <span className="demo-label">Demo lokal</span>}</div>
      </header>
    </div>
    {children}
    <footer className="site-footer">
      <h2>Organisasi Riset Penerbangan dan Antariksa</h2>
      <p>Badan Riset dan Inovasi Nasional</p>
    </footer>
  </div>
}
function Login({ state, signin }) {
  const [error, setError] = useState('')
  return <SiteFrame brandPath="/login">
    <main className="login-page">
    <section className="login-intro"><p className="eyebrow">Ruang kerja operator</p><h2>Portal Pendanaan Riset</h2><p>Kelola proposal, pantau anggaran, dan siapkan kwitansi dalam satu ruang kerja.</p></section>
    <section className="login-card">
    <p className="eyebrow">Akses operator</p><h1>Masuk ke akun demo</h1><p>Gunakan akun di bawah untuk mencoba portal ini.</p>
    <div className="notice demo-accounts"><strong>Demo lokal</strong><p>Gunakan akun demo, bukan kredensial BRIN.</p><div>{[['Operator', credentials], ['Ketua Divisi', divisionHead]].map(([label, account]) => <div key={label}><strong>{label}</strong><code>{account.email}</code><code>{account.password}</code></div>)}</div></div>
    <form onSubmit={e => {
      e.preventDefault()
      const data = new FormData(e.currentTarget)
      const role = authenticate(state, data.get('email'), data.get('password'))
      if (!role) setError('Email atau password demo tidak sesuai.')
      else signin(role, data.has('remember'))
    }}>
      <Field label="Alamat email"><input name="email" type="email" placeholder="email@example.com" autoComplete="username" required /></Field>
      <Field label="Kata sandi"><input name="password" type="password" autoComplete="current-password" required /></Field>
      <label className="check"><input type="checkbox" name="remember" /> Ingat saya</label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" type="submit"><LogIn size={16} aria-hidden="true" /> Masuk</button>
    </form>
  </section></main></SiteFrame>
}
const navGroups = [
  ['Manajemen Riset', ClipboardList, [['Daftar Proposal', '/proposals'], ['Data Periset', '/periset']]],
  ['Transaksi & Keuangan', Wallet, [['Verifikasi Pembayaran', '/transactions/approvals'], ['Kwitanku', '/kwitanku']]],
  ['Laporan & Monitoring', ChartNoAxesCombined, [['Kartu Kendali Anggaran', '/reports/budget-card']]],
]
function Shell({ path, heading, state, signout, role, children }) {
  const isKetua = role === 'ketua'
  const user = isKetua ? divisionHead : state.auth.user
  const navigation = <nav key={path} className="site-nav" aria-label="Navigasi utama">
    <Link to="/dashboard" className={path === '/dashboard' ? 'selected' : ''} aria-current={path === '/dashboard' ? 'page' : undefined}>Dashboard</Link>
    {!isKetua && navGroups.map(([label, Icon, links]) => <details key={label} name="site-menu">
      <summary className={links.some(([, href]) => path.startsWith(href)) ? 'selected' : ''}>{label}<ChevronDown size={14} aria-hidden="true" /></summary>
      <div className="popover">{links.map(([name, href]) => <Link key={href} to={href} className={path.startsWith(href) ? 'selected' : ''} aria-current={path === href ? 'page' : undefined}><Icon size={15} aria-hidden="true" />{name}</Link>)}</div>
    </details>)}
  </nav>
  const account = <React.Fragment key={path}>
    {!isKetua && <details className="notifications" name="site-menu"><summary aria-label="Notifikasi"><Bell size={18} /><span className="notice-count">9+</span></summary><div className="popover"><strong>Notifikasi Demo</strong>{demoNotices.map(n => <p key={n.id}>{n.text}</p>)}</div></details>}
    <details className="user-menu" name="site-menu">
      <summary className="avatar" aria-label={user.name}><CircleUserRound size={27} aria-hidden="true" /></summary>
      <div className="popover">
        <div className="account-info"><strong>{user.name}</strong><small>{isKetua ? 'Ketua Divisi' : 'Operator • ' + user.organization.name}</small></div>
        <Link to="/user-guide">User Guide</Link>{!isKetua && <Link to="/settings/profile">Settings</Link>}<button onClick={signout}>Log out</button>
      </div>
    </details>
  </React.Fragment>
  return <SiteFrame brandPath="/dashboard" navigation={navigation} account={account}>
    <main className={path === '/user-guide' ? 'guide-page' : path === '/kwitanku' ? 'kwitanku-page' : path.startsWith('/settings/') ? 'settings-page' : ''} aria-label={heading}>
      {path === '/kwitanku' && <PageHeading title="Kwitanku" subtitle="Buat kwitansi Excel dari invoice atau hitung PPN dan DPP." />}
      {children}
    </main>
  </SiteFrame>
}
function Field({ label, help, children }) { return <label className="field"><span>{label}</span>{children}{help && <small>{help}</small>}</label> }
const labels = { DRAFT: 'Draf', PENDING: 'Menunggu Verifikasi', APPROVED: 'Disetujui', REJECTED: 'Ditolak' }
function Status({ value }) { return <span className={'status ' + value.toLowerCase()}>{labels[value]}</span> }
function ReviewNote({ review }) {
  if (!review) return null
  return <div className="review-note">{review.note && <p>{review.note}</p>}<small>{review.reviewer} · <time dateTime={review.timestamp}>{new Date(review.timestamp).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</time></small></div>
}
function PageHeading({ title, subtitle, children }) { return <div className="page-heading"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{children}</div> }
function Table({ headers, children }) {
  return <div className="table-scroll"><table><thead><tr>{headers.map((label, i) => <th key={label || i}>{label}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
}
function TransactionRows({ rows, proposal, manage }) {
  return <Table headers={['Tanggal', 'No. Dokumen', 'Keterangan', 'Jumlah', 'Status', ...(manage ? ['Aksi'] : [])]}>
    {rows.length ? rows.map(trx => <tr key={trx.id}><td>{dateLabel(trx.transaction_date)}</td><td className="doc-numbers">{[trx.receipt_number,trx.spby_number].filter(Boolean).map(code => <code key={code}>{code}</code>)}{!trx.receipt_number && !trx.spby_number && '—'}</td><td><Link to={transactionLink(proposal) + '/' + trx.id}>{trx.description}</Link></td><td>{rupiah(trx.amount)}</td><td><Status value={trx.status} /><ReviewNote review={trx.review} /></td>
      {manage && <td>{manage(trx)}</td>}</tr>) : <tr><td colSpan={manage ? 6 : 5} className="empty">Belum ada transaksi.</td></tr>}
  </Table>
}
function ReviewDashboard({ state }) {
  const [status, setStatus] = useState('PENDING')
  const statuses = ['PENDING', 'APPROVED', 'REJECTED']
  const rows = state.transactions.filter(t => t.status === status)
  return <>
    <section className="dashboard-intro"><div><p className="eyebrow">Verifikasi pengajuan</p><h1>Dashboard Ketua Divisi</h1><p>Tinjau transaksi yang diajukan operator sebelum dicatat sebagai realisasi.</p></div></section>
    <div className="review-stats" aria-label="Filter status pengajuan">{statuses.map(value => <button type="button" className="card stat-card" key={value} aria-pressed={value === status} onClick={() => setStatus(value)}><Status value={value} /><strong>{state.transactions.filter(t => t.status === value).length}</strong></button>)}</div>
    <section className="card review-queue">
      <h2>Antrian Verifikasi</h2>
      <Table headers={['Pengajuan', 'Tanggal', 'Nominal', 'Status', 'Aksi']}>
        {rows.length ? rows.map(trx => {
          const proposal = state.proposals.find(p => p.id === trx.proposal_id)
          return <tr key={trx.id}><td><strong>{trx.description}</strong><small>{proposal?.researcher_name} · {proposal?.title}</small></td><td>{dateLabel(trx.transaction_date)}</td><td>{rupiah(trx.amount)}</td><td><Status value={trx.status} /></td><td><Link className="button" to={'/verifikasi/' + trx.id} aria-label={'Tinjau ' + trx.description}>Lihat Detail</Link></td></tr>
        }) : <tr><td colSpan="5" className="empty">Tidak ada pengajuan dengan status ini.</td></tr>}
      </Table>
    </section>
    <ResearchBudget state={state} />
  </>
}
function ReviewDetail({ proposal, trx, role, setState }) {
  const dialog = useRef(null)
  const [error, setError] = useState('')
  const [rejectError, setRejectError] = useState('')
  const [notice, setNotice] = useState('')
  function decide(status, note = '') {
    try {
      setState(current => reviewTransaction(current, trx.id, status, note, role))
      setError('')
      dialog.current?.close()
      setNotice(status === 'APPROVED' ? 'Pengajuan disetujui.' : 'Pengajuan ditolak.')
    } catch (err) {
      if (status === 'REJECTED') setRejectError(err.message)
      else setError(err.message)
    }
  }
  const proofUrl = /^https?:\/\//i.test(trx.spj_link) ? trx.spj_link : null
  return <>
    <PageHeading title="Detail Pengajuan" subtitle={proposal.researcher_name + ' · ' + proposal.title}><Link className="button" to="/dashboard">Kembali ke Antrian</Link></PageHeading>
    <section className="card review-queue">
      <div className="card-title"><h2>{trx.description}</h2><Status value={trx.status} /></div>
      <dl className="proposal-summary"><div><dt>Tanggal Transaksi</dt><dd>{dateLabel(trx.transaction_date)}</dd></div><div><dt>Nominal</dt><dd>{rupiah(trx.amount)}</dd></div><div><dt>Pos Anggaran</dt><dd>{proposalBudgetItems(proposal).find(b => b.id === trx.budget_item_id)?.name}</dd></div><div><dt>Penerima</dt><dd>{trx.recipient_name}</dd></div><div><dt>Bukti SPJ</dt><dd>{proofUrl ? <a className="text-link" href={proofUrl} target="_blank" rel="noreferrer">Buka bukti SPJ</a> : 'Tidak ada tautan'}</dd></div></dl>
      <ReviewNote review={trx.review} />
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {trx.status === 'PENDING' && <div className="form-actions"><button type="button" className="button danger-text" onClick={() => { setRejectError(''); dialog.current.showModal() }}>Tolak Pengajuan</button><button type="button" className="button primary" onClick={() => decide('APPROVED')}><CheckCircle2 size={16} /> Setujui Pengajuan</button></div>}
    </section>
    <dialog className="review-dialog" ref={dialog} aria-labelledby="reject-title">
      <h2 id="reject-title">Tolak Pengajuan</h2>
      <p>Catatan ini akan ditampilkan kepada operator agar pengajuan dapat diperbaiki.</p>
      <form onSubmit={event => { event.preventDefault(); decide('REJECTED', new FormData(event.currentTarget).get('note')) }}>
        <Field label="Catatan penolakan"><textarea name="note" rows={4} required /></Field>
        {rejectError && <p role="alert" className="error">{rejectError}</p>}
        <div className="form-actions"><button type="button" className="button" onClick={() => dialog.current.close()}>Batal</button><button className="button danger">Tolak Pengajuan</button></div>
      </form>
    </dialog>
  </>
}
function ResearchBudget({ state }) {
  const rows = state.proposals.map(proposal => ({ proposal, ...budgetSummary(proposal, state.transactions) }))
  const stats = [
    ['Total Pagu Anggaran', 'ceiling', Wallet],
    ['Total Terealisasi', 'realized', ChartNoAxesCombined],
    ['Total Sisa Anggaran', 'remaining', ClipboardList],
    ['Dicadangkan (Menunggu Verifikasi)', 'pending', History],
  ]
  return <>
    <section className="dashboard-stats" aria-label="Ringkasan anggaran">
      {stats.map(([label, key, Icon]) => <div className="card stat-card" key={key}><span className="stat-icon"><Icon size={19} aria-hidden="true" /></span><span>{label}</span><strong>{rupiah(rows.reduce((sum, row) => sum + row[key], 0))}</strong></div>)}
    </section>
    <section className="card review-queue">
      <div><h2>Anggaran per Periset</h2><p>Sisa anggaran dihitung dari pagu dikurangi transaksi yang disetujui. Pengajuan menunggu ditampilkan terpisah.</p></div>
      <Table headers={['Periset / Proposal', 'Pagu', 'Realisasi', 'Dicadangkan', 'Sisa Anggaran', 'Progres']}>
        {rows.length ? rows.map(({ proposal, ceiling, realized, pending, remaining }) => <tr key={proposal.id}><td><strong>{proposal.researcher_name}</strong><small>{proposal.title}</small></td><td>{rupiah(ceiling)}</td><td>{rupiah(realized)}</td><td>{rupiah(pending)}</td><td><strong>{rupiah(remaining)}</strong></td><td className="list-progress">{Math.round(100 * realized / ceiling)}%<progress aria-label={'Realisasi ' + proposal.title} value={realized} max={ceiling} /></td></tr>) : <tr><td colSpan="6" className="empty">Belum ada data periset.</td></tr>}
      </Table>
    </section>
  </>
}
function Researchers({ state, setState, role }) {
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const selected = state.proposals.find(p => p.id === editing)
  function change(action, success) {
    try { setState(action); setError(''); setNotice(success); return true }
    catch (err) { setNotice(''); setError(err.message); return false }
  }
  return <>
    <PageHeading title="Data Periset" subtitle="Kelola periset, proposal, dan pagu anggaran yang digunakan saat menambah transaksi." />
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="researchers-layout">
      <section className="card review-queue">
        <h2>{selected ? 'Edit Periset' : 'Tambah Periset'}</h2>
        <form key={selected?.id ?? 'new'} onSubmit={event => {
          event.preventDefault()
          const form = event.currentTarget
          const input = Object.fromEntries(new FormData(form))
          if (change(current => saveResearcher(current, input, editing, role), 'Data periset disimpan.')) {
            form.reset()
            setEditing(null)
          }
        }}>
          <Field label="Nama Periset"><input name="researcher_name" defaultValue={selected?.researcher_name} required /></Field>
          <Field label="Judul Proposal"><input name="title" defaultValue={selected?.title} required /></Field>
          <Field label="Pagu Anggaran (Rp)"><input name="total_fund" type="number" min="1" step="1" defaultValue={selected?.total_fund} required /></Field>
          <div className="form-actions">{selected && <button type="button" className="button" onClick={() => { setEditing(null); setError('') }}>Batal</button>}<button className="button primary"><Save size={16} /> Simpan Periset</button></div>
        </form>
      </section>
      <section className="card review-queue">
        <div><h2>Daftar Periset</h2><p>Data yang sudah terhubung ke transaksi tidak dapat dihapus.</p></div>
        <Table headers={['Periset / Proposal', 'Pagu Anggaran', 'Aksi']}>
          {state.proposals.length ? state.proposals.map(p => <tr key={p.id}><td><Link to={proposalLink(p)}><strong>{p.researcher_name}</strong><small>{p.title}</small></Link></td><td>{rupiah(p.total_fund)}</td><td><div className="actions"><button className="button" onClick={() => { setEditing(p.id); setError(''); setNotice('') }}>Edit</button><button className="button danger-text" disabled={state.transactions.some(t => t.proposal_id === p.id)} onClick={() => {
            if (confirm('Hapus data periset ini?') && change(current => deleteResearcher(current, p.id, role), 'Data periset dihapus.') && editing === p.id) setEditing(null)
          }}>Hapus</button></div></td></tr>) : <tr><td colSpan="3" className="empty">Belum ada data periset.</td></tr>}
        </Table>
      </section>
    </div>
  </>
}
function Dashboard({ state }) {
  const auditNoted = state.transactions.filter(t => t.audit_status === 'NOTED')
  const auditProposal = state.proposals.find(p => p.id === auditNoted[0]?.proposal_id)
  return <><section className="dashboard-intro"><div><p className="eyebrow">Dashboard operator</p><h1>Selamat Datang, Operator</h1><p>Kelola transaksi dan pantau anggaran proposal Anda.</p></div><Link className="button" to="/transactions/create"><Plus size={16} /> Tambah Transaksi</Link></section>
    <ResearchBudget state={state} />
    {auditProposal && <div className="audit-banner"><Shield size={17} /><div><strong>Catatan Audit</strong><div>Terdapat <b>{auditNoted.length}</b> transaksi dengan catatan dari auditor yang perlu diperhatikan. <Link className="button audit-button" to={transactionLink(auditProposal)}>Lihat Transaksi →</Link></div></div></div>}
    {state.proposals.map(p => {
      const rows = state.transactions.filter(trx => trx.proposal_id === p.id)
      const total = approvedTotal(rows)
      return <section className="card dashboard-card" key={p.id}>
        <div className="card-title"><div><h2>{p.title}</h2><code className="code-pill">{p.contract_number}</code></div><Link className="button primary" to={transactionLink(p) + '/create'}><Plus size={16} /> Tambah Transaksi</Link></div>
        <div className="termin-grid"><div className="termin-progress">{[70, 30].map((portion, i) => {
          const pagu = Number(p.total_fund) * portion / 100
          const realized = i ? Math.max(0, total - Number(p.total_fund) * .7) : Math.min(pagu, total)
          return <div className="metric" key={portion}>
            <div className="metric-line"><span>Realisasi Termin {i + 1} ({portion}%)</span><b>{Math.round(realized * 100 / pagu)}%</b></div>
            <div className="metric-line"><span><strong>{rupiah(realized)}</strong> / {rupiah(pagu)}</span>{!i && <span className="code-pill">Sisa: <b>{rupiah(pagu-realized)}</b></span>}</div>
            <progress aria-label={'Realisasi termin ' + (i+1)} max={pagu} value={realized} />
          </div>
        })}</div>
        <div className="termin-status">{[1,2].map(n => <div key={n}>Otorisasi Termin {n}<span className="status approved"><CheckCircle2 size={12} /> Terotorisasi</span></div>)}</div></div>
        <h3><History size={16} /> Aktivitas Terakhir</h3>
        <TransactionRows proposal={p} rows={rows.slice(0, 5)} />
        {rows.slice(5).some(t => t.review) && <details><summary>Hasil verifikasi lainnya</summary><TransactionRows proposal={p} rows={rows.slice(5).filter(t => t.review)} /></details>}
        <Link className="text-link" to={transactionLink(p)}>Lihat Semua Transaksi →</Link>
      </section>
    })}
  </>
}
function ProposalList({ state }) {
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [org, setOrg] = useState('')
  const rows = state.proposals.filter(p => [p.title,p.researcher_name,p.contract_number].join(' ').toLowerCase().includes(search.toLowerCase()) && (!type || type === p.type) && (!org || Number(org) === p.organization_id))
  function exportList() {
    const csvCell = value => '"' + String(value).replace(/^[\s]*[=+@-]/, match => "'" + match).replaceAll('"', '""') + '"'
    const csv = [['Proposal','Nomor kontrak','Pelaksana','Jenis','Total pendanaan'], ...rows.map(p => [p.title,p.contract_number,p.researcher_name,types[p.type],p.total_fund])].map(row => row.map(csvCell).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}))
    Object.assign(document.createElement('a'), {href:url,download:'proposal-demo.csv'}).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <><PageHeading title="Daftar Proposal Riset" subtitle={'Total ' + rows.length + ' proposal ditemukan.'}><button className="button" onClick={exportList}><FileSpreadsheet size={15} /> Export CSV</button></PageHeading>
    <section className="card proposal-directory" aria-label="Daftar proposal"><div className="filters proposal-filters"><label className="search"><Search size={16} /><input aria-label="Cari proposal" placeholder="Cari judul, nomor kontrak, atau peneliti..." value={search} onChange={e => setSearch(e.target.value)} /></label>
      <select aria-label="Jenis" value={type} onChange={e => setType(e.target.value)}><option value="">Semua Jenis</option>{Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select aria-label="Organisasi" value={org} onChange={e => setOrg(e.target.value)}><option value="">Semua Organisasi</option>{organizations.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
      {(search || type || org) && <button className="button" onClick={() => { setSearch(''); setType(''); setOrg('') }}>Reset Filter</button>}
    </div>
    <Table headers={['Proposal', 'Pelaksana', 'Jenis', 'Total Pendanaan', 'Progres', 'Verifikasi Transaksi', 'Aksi']}>{rows.length ? rows.map(p => {
      const submissions = state.transactions.filter(t => t.proposal_id === p.id && t.status !== 'DRAFT')
      const total = approvedTotal(submissions)
      return <tr key={p.id}><td><Link to={proposalLink(p)}><strong>{p.title}</strong></Link><small><code>{p.contract_number}</code></small></td><td>{p.researcher_name}<small>{organizations[0].name}</small></td><td><span className="status">{types[p.type]}</span></td><td><code>{rupiah(p.total_fund)}</code></td><td className="list-progress">{Math.round(total * 100 / p.total_fund)}% <progress value={total} max={p.total_fund} /><small><code>{rupiah(total)}</code></small></td><td>{submissions.length ? <ul className="review-list">{submissions.map(trx => <li key={trx.id}><Link to={transactionLink(p) + '/' + trx.id}>{trx.description}</Link> <Status value={trx.status} /><ReviewNote review={trx.review} /></li>)}</ul> : '—'}</td><td><Link className="icon details-link" to={proposalLink(p)} aria-label="Lihat Detail Proposal"><FileText size={16} /></Link></td></tr>
    }) : <tr><td colSpan="7" className="empty">Tidak ada data proposal yang cocok.</td></tr>}</Table>
    <div className="pagination"><button className="button" disabled aria-label="Halaman sebelumnya"><ChevronLeft size={15} /></button><span className="button primary" aria-current="page">1</span><button className="button" disabled aria-label="Halaman berikutnya"><ChevronRight size={15} /></button></div></section>
  </>
}
function ProposalDetails({ proposal: p, state }) {
  const [tab, setTab] = useState('Informasi Umum')
  const rows = state.transactions.filter(t => t.proposal_id === p.id)
  const budget = proposalBudgetItems(p).reduce((sum,b) => sum + Number(b.amount),0)
  return <><div className="page-heading"><div className="back-heading"><Link to="/proposals" className="icon" aria-label="Kembali"><ArrowLeft size={16} /></Link><div><h1>{p.title}</h1><div className="heading-meta"><code className="code-pill">{p.contract_number}</code><span>• {p.researcher_name}</span><span className="termin-pill">Termin 1 ✓</span><span className="termin-pill purple">Termin 2 ✓</span></div></div></div><button className="button" onClick={() => window.print()}><Printer size={16} /> Cetak PDF</button></div>
    <div className="segmented" aria-label="Bagian proposal">{['Informasi Umum','Dokumen Legalitas','RAB / Anggaran','Transaksi / SPBY','CFP'].map(label => <button key={label} className="button" aria-pressed={tab === label} onClick={() => setTab(label)}>{label}</button>)}</div>
    {tab === 'Informasi Umum' && <div className="card"><h2>Informasi Proposal</h2><div className="proposal-summary">
      <div><small>Judul Riset</small><strong>{p.title}</strong></div><div><small>Jenis Pendanaan</small><strong>{types[p.type]}</strong></div>
      <div><small>Organisasi</small><strong>{organizations[0].name}</strong></div><div><small>Ketua Tim Riset</small><strong>{p.researcher_name}</strong></div>
      <div><small>Total Pagu Dana</small><code className="amount-green">{rupiah(p.total_fund)}</code></div><div><small>Total RAB Terplot</small><code className="amount-blue">{rupiah(budget)}</code></div>
      <div><small>Nomor Kontrak</small><code>{p.contract_number}</code></div><div className="disbursement"><small>Status Pencairan</small>{[70,30].map((n,i)=><div key={n}><span>Termin {i+1} ({n}%)</span><b>Sudah Cair</b><progress value="1" max="1" /></div>)}</div></div></div>}
    {tab === 'Dokumen Legalitas' && <div className="card"><h2>Dokumen Legalitas</h2><p>Tidak ada dokumen asli yang disalin ke demo.</p></div>}
    {tab === 'RAB / Anggaran' && <BudgetTable proposal={p} state={state} />}
    {tab === 'Transaksi / SPBY' && <><TransactionRows proposal={p} rows={rows} /><Link className="text-link" to={transactionLink(p)}>Lihat Semua Transaksi →</Link></>}
    {tab === 'CFP' && <div className="card"><h2>Call For Proposal</h2><p>Belum ada CFP untuk proposal ini.</p></div>}
  </>
}
function Transactions({ proposal, state, setState }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const rows = state.transactions.filter(t => t.proposal_id === proposal.id && (!status || t.status === status) && t.description.toLowerCase().includes(search.toLowerCase()))
  return <><PageHeading title="Transaksi" subtitle={proposal.researcher_name + ' · ' + proposal.title}><Link className="button primary" to={transactionLink(proposal) + '/create'}><Plus size={16} /> Tambah Transaksi</Link></PageHeading>
    <div className="filters"><input aria-label="Cari transaksi" placeholder="Cari transaksi..." value={search} onChange={e => setSearch(e.target.value)} /><select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}><option value="">Semua Status</option>{Object.entries(labels).map(([k,v]) => <option value={k} key={k}>{v}</option>)}</select></div>
    <TransactionRows rows={rows} proposal={proposal} manage={t => t.status !== 'APPROVED' && <div className="actions"><Link className="button" to={transactionLink(proposal) + '/' + t.id + '/edit'}>Edit</Link><button className="button danger-text" onClick={() => {
      if (confirm('Hapus transaksi ini?')) setState(current => ({ ...current, transactions: current.transactions.filter(row => row.id !== t.id || row.status === 'APPROVED') }))
    }}>Hapus</button></div>} />
  </>
}
function TransactionDetail({ proposal, trx }) {
  return <><PageHeading title="Detail Transaksi" subtitle={proposal.title}><Link className="button" to={transactionLink(proposal)}>Kembali</Link></PageHeading>
    <div className="card"><h2>{trx.description}</h2><p>{dateLabel(trx.transaction_date)}</p><p>{rupiah(trx.amount)}</p><p>{trx.recipient_name}</p><Status value={trx.status} /><ReviewNote review={trx.review} />{trx.status === 'REJECTED' && <div className="form-actions"><Link className="button primary" to={transactionLink(proposal) + '/' + trx.id + '/edit'}>Perbaiki Pengajuan</Link></div>}</div>
  </>
}
function TransactionForm({ proposal: initialProposal, trx, state, save, role }) {
  const [data, setData] = useState(() => ({ proposal_id: initialProposal?.id ?? '', transaction_date: new Date().toLocaleDateString('en-CA'), budget_item_id: '', description: '', amount: '', recipient_name: '', spj_link: '', ...trx }))
  const [error, setError] = useState('')
  const proposal = state.proposals.find(p => p.id === Number(data.proposal_id))
  const items = proposal ? proposalBudgetItems(proposal) : []
  const balance = proposal && budgetSummary(proposal, state.transactions, trx?.id)
  const back = initialProposal ? transactionLink(initialProposal) : '/dashboard'
  const update = e => setData({ ...data, [e.target.name]: e.target.value })
  const submit = e => {
    e.preventDefault()
    const status = e.nativeEvent.submitter?.value || (trx?.status === 'REJECTED' ? 'PENDING' : trx?.status || 'DRAFT')
    try { save(current => saveTransaction(current, proposal, data, trx?.id, status, role)); go(transactionLink(proposal)) }
    catch (err) { setError(err.message) }
  }
  return <><div className="back-heading"><Link className="icon" to={back} aria-label="Kembali"><ArrowLeft size={16} /></Link><div><h1>{trx ? 'Edit Transaksi' : 'Input Transaksi'}</h1>{proposal && <div className="heading-meta"><code className="code-pill">{proposal.contract_number}</code><strong>{proposal.title}</strong></div>}</div></div>
    <section className="card expense-card"><h2>Formulir Pengeluaran</h2><p>Pastikan nominal tidak melebihi sisa anggaran per item.</p>
      {trx?.status === 'REJECTED' && <div className="notice"><strong>Catatan penolakan</strong><ReviewNote review={trx.review} /></div>}
      <form onSubmit={submit}>
        <Field label="Untuk periset" help={balance ? 'Tersedia setelah cadangan: ' + rupiah(balance.remaining - balance.pending) : undefined}><select name="proposal_id" value={data.proposal_id} required disabled={!!trx} onChange={e => setData({ ...data, proposal_id: e.target.value, budget_item_id: '' })}>
          <option value="">Pilih periset dan proposal</option>
          {state.proposals.map(p => <option key={p.id} value={p.id}>{p.researcher_name} · {p.title} · Sisa {rupiah(budgetSummary(p, state.transactions).remaining)}</option>)}
        </select></Field>
        {!state.proposals.length && <p>Belum ada periset. <Link className="text-link" to="/periset">Tambah data periset</Link></p>}
        <Field label="Tanggal Transaksi"><input name="transaction_date" type="date" value={data.transaction_date} onChange={update} required /></Field>
        <Field label="Pos Anggaran Proposal (RAB)"><select name="budget_item_id" value={data.budget_item_id} onChange={update} required><option value="">Pilih Item Anggaran</option>{items.map(b => <option value={b.id} key={b.id}>{b.name} — Sisa {rupiah(available(b, state.transactions, trx?.id))}</option>)}</select></Field>
        <Field label="Uraian Pengeluaran"><input name="description" value={data.description} onChange={update} placeholder="Contoh: Pembelian bahan kimia X untuk penelitian" required /></Field>
        <Field label="Nominal (Rp)"><input name="amount" type="number" min="1" value={data.amount} onChange={update} placeholder="0" required /></Field>
        <Field label="Link Bukti SPJ (Opsional)" help="URL ke Google Drive atau penyimpanan cloud lainnya."><input type="url" name="spj_link" value={data.spj_link} onChange={update} placeholder="https://" /></Field>
        <Field label="Nama Penerima Uang" help="Jika dikosongkan, akan menggunakan nama Ketua Riset."><input name="recipient_name" value={data.recipient_name} onChange={update} placeholder="Opsional" /></Field>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="form-actions"><Link className="button" to={back}>Batal</Link>{trx?.status !== 'REJECTED' && <button className="button" value="DRAFT"><Save size={16} /> Simpan Draft</button>}<button className="button primary" value="PENDING"><Send size={16} /> {trx?.status === 'REJECTED' ? 'Ajukan Ulang' : 'Ajukan Persetujuan'}</button></div>
      </form>
    </section>
  </>
}
function BudgetTable({ proposal, state }) {
  return <Table headers={['Mata Anggaran (RAB)', 'Pagu', 'Realisasi', 'Sisa', 'Persentase']}>
    {proposalBudgetItems(proposal).map(b => {
      const balance = available(b, state.transactions.filter(t => t.status === 'APPROVED'))
      return <tr key={b.id}><td>{b.name}</td><td>{rupiah(b.amount)}</td><td>{rupiah(b.amount - balance)}</td><td>{rupiah(balance)}</td><td>{Number(b.amount) ? ((b.amount - balance) * 100 / b.amount).toFixed(1) : 0}%</td></tr>
    })}
  </Table>
}
function BudgetReport({ state }) {
  const [organization, setOrganization] = useState('')
  return <><PageHeading title="Kartu Kendali Anggaran" subtitle="Detail realisasi anggaran per mata anggaran (RAB)." />
    <div className="filters"><Field label="Filter Organisasi"><select value={organization} onChange={e=>setOrganization(e.target.value)}><option value="">Semua Organisasi</option>{organizations.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></Field></div>
    {state.proposals.filter(p=>!organization || p.organization_id===Number(organization)).map(p => {
      const total = approvedTotal(state.transactions.filter(t=>t.proposal_id===p.id))
      return <section className="card" key={p.id}><div className="card-title"><div><h2>{p.title}</h2><p><code>{p.contract_number}</code> · Termin 1 OK · Termin 2 OK</p></div><Link className="button" to={transactionLink(p)}>Lihat Transaksi</Link></div><div className="proposal-summary"><div><small>Realisasi Dana (SP2D Terbit)</small><strong>{rupiah(total)}</strong></div><div><small>Sisa Dana (70%)</small><strong>{rupiah(Math.max(0,p.total_fund*.7-total))}</strong></div></div><BudgetTable proposal={p} state={state} /></section>
    })}
  </>
}
function Approvals({ state }) {
  const [status, setStatus] = useState('')
  return <><PageHeading title="Verifikasi Pembayaran" subtitle="Pantau transaksi yang diajukan untuk verifikasi." />
    <div className="filters"><Field label="Status"><select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Semua Status</option>{['PENDING','APPROVED','REJECTED'].map(s=><option key={s} value={s}>{labels[s]}</option>)}</select></Field></div>
    {state.proposals.map(p => <section className="card" key={p.id}><h2>{p.title}</h2><TransactionRows proposal={p} rows={state.transactions.filter(t => t.proposal_id === p.id && t.status !== 'DRAFT' && (!status || t.status === status))} /></section>)}
  </>
}
function Guide() {
  const icons = [CircleAlert,Users,Shield,ClipboardList,Shield,CircleUserRound,CheckCircle2,LayoutDashboard,FileText,BookOpen]
  return <div className="guide"><nav><h2>Daftar Isi</h2>{guide.map(([title], i) => {const Icon=icons[i];return <a key={title} href={'#panduan-' + i}><Icon size={15} />{title}</a>})}<div className="guide-version"><small>Versi Dokumentasi</small><strong>SBKU v2.4.1 · Demo</strong></div></nav>
    <div className="guide-content">
      <section id="panduan-0"><span className="guide-badge">Dokumentasi Resmi · Demo</span><h1>Sistem Manajemen <span>SBKU</span></h1><p>Platform terintegrasi untuk pengelolaan Rencana Anggaran Biaya (RAB), verifikasi realisasi, dan monitoring dana riset secara transparan di Badan Riset dan Inovasi Nasional.</p>
        <div className="guide-goal"><CircleAlert size={16} /><div><strong>Tujuan Utama</strong><p>Mengotomatiskan proses verifikasi kuitansi dan memastikan tertib administrasi keuangan sesuai pagu yang ditetapkan.</p></div></div>
      </section>
      <section id="panduan-1"><h2><Users size={22} /> Peran &amp; Hak Akses</h2><div className="role-cards">{[['Operator','INPUTTER',CircleUserRound,'Mencatat transaksi dan memantau sisa anggaran.'],['Ketua Tim','VERIFIER',CheckCircle2,'Memeriksa dan memverifikasi pengajuan pengeluaran.'],['Executive / Admin','MONITOR',LayoutDashboard,'Memantau rekapitulasi dan realisasi lintas organisasi.']].map(([role,label,Icon,detail])=><div className="card" key={role}><Icon size={24} /><h3>{role}</h3><span className="status">{label}</span><p>{detail}</p></div>)}</div></section>
      {guide.slice(2).map(([title,content],i)=>{const Icon=icons[i+2];return <section id={'panduan-'+(i+2)} key={title}><h2><Icon size={22} />{title}</h2><div className="card"><p>{content}</p></div></section>})}
    </div></div>
}
const settingsNav = [['profile', 'Profile'], ['password', 'Password'], ['two-factor', 'Two-Factor Auth'], ['appearance', 'Appearance']]
function Settings({ path, state, setState, theme, setTheme, signout }) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const user = state.auth.user
  function handle(e, action) {
    e.preventDefault()
    try { action(new FormData(e.currentTarget)); setError(''); setMessage('Saved') }
    catch (err) { setMessage(''); setError(err.message) }
  }
  return <><PageHeading title="Settings" subtitle="Manage your profile and account settings" />
    <div className="settings"><nav>{settingsNav.map(([slug, label]) => <Link key={slug} to={'/settings/' + slug} className={path.endsWith('/' + slug) ? 'selected' : ''}>{label}</Link>)}</nav>
      <section>
        {path.endsWith('/profile') && <><h2>Profile information</h2><p>Update your name and email address</p>
          <form onSubmit={e => handle(e, data => setState(current => ({ ...current, auth: { user: { ...current.auth.user, name: data.get('name').trim(), email: data.get('email').trim() } } })))}>
            <Field label="Name"><input name="name" defaultValue={user.name} required /></Field>
            <Field label="Email address"><input name="email" type="email" defaultValue={user.email} required /></Field>
            <button className="button primary">Save</button>
          </form>
          <section className="delete-account"><h2>Delete account</h2><p>Delete your demo account and its local resources</p><div className="danger-zone"><strong>Warning</strong><p>This resets the local demo only.</p>
            {!deleting ? <button className="button danger" onClick={() => setDeleting(true)}>Delete account</button> : <form onSubmit={e => handle(e, data => {
              if (data.get('password') !== state.password) throw new Error('Password tidak sesuai.')
              setState(seed()); signout()
            })}><Field label="Password"><input name="password" type="password" required /></Field><div className="actions"><button type="button" className="button" onClick={() => setDeleting(false)}>Cancel</button><button className="button danger">Reset demo account</button></div></form>}
          </div></section></>}
        {path.endsWith('/password') && <><h2>Update password</h2><p>Ensure your account is using a long, random password to stay secure</p>
          <form onSubmit={e => { const form = e.currentTarget; handle(e, data => {
            if (data.get('current') !== state.password) throw new Error('Password saat ini tidak sesuai.')
            if (data.get('password') !== data.get('confirm')) throw new Error('Konfirmasi password tidak sama.')
            setState(current => ({ ...current, password: data.get('password') })); form.reset()
          }) }}>
            <Field label="Current password"><input name="current" type="password" placeholder="Current password" required /></Field>
            <Field label="New password"><input name="password" type="password" placeholder="New password" minLength={8} required /></Field>
            <Field label="Confirm password"><input name="confirm" type="password" placeholder="Confirm password" minLength={8} required /></Field>
            <button className="button primary">Save password</button>
          </form></>}
        {path.endsWith('/appearance') && <><h2>Appearance settings</h2><p>Update your account's appearance settings</p>
          <div className="theme segmented">{[['light',Sun],['dark',Moon],['system',Monitor]].map(([option,Icon]) => <button key={option} className="button" aria-pressed={theme === option} onClick={() => setTheme(option)}><Icon size={16} /> {option}</button>)}</div></>}
        {path.endsWith('/two-factor') && <><h2>Two-Factor Authentication</h2><p>Two-factor authentication is not connected in this local demo.</p></>}
        {error && <p className="error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
      </section>
    </div>
  </>
}

createRoot(document.getElementById('root')).render(<App />)
