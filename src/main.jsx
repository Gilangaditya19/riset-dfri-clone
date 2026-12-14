import React, { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import toast from 'react-hot-toast'
import { ArrowLeft, Bell, BookOpen, ChartNoAxesCombined, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleUserRound, ClipboardList, Eye, EyeOff, FileSpreadsheet, FileText, History, LockKeyhole, LogIn, Mail, Monitor, Moon, Plus, Printer, Save, Search, Send, Shield, Sun, Users, Wallet } from 'lucide-react'
import { approvedTotal, available, budgetSummary, canAccessRoute, canReviewTransaction, dateLabel, proposalBudgetItems, rupiah, types } from './demo.mjs'
import { dfri } from './supabase.mjs'
import { minPasswordLength, proposalStatuses, researcherAllowance, researcherBudget, researcherNamesById } from './dfri-data.mjs'
import GooeyNav from './gooey-nav/GooeyNav.jsx'
import { activeNavIndex, isNavRoute } from './nav-route.mjs'
import { ActionToaster, useActionConfirmation } from './action-toast.jsx'
import { budgetPercent, budgetProposalOptions, dashboardBudget, filterBudgetRows, researcherBudgetRows } from './dashboard-budget.mjs'
import { BudgetReportResults } from './budget-report.mjs'
import { chartsReportPath } from './report-charts.mjs'
import { cashBalance, isDebit, procurementMethods, transactionKinds } from './transaction-ledger.mjs'
import { markNotificationsRead, readNotificationIds, selectNotificationSnapshot, transactionNotifications } from './transaction-notifications.mjs'
import { RocketLoader } from './rocket-loader.mjs'
import { guideSectionId, normalizeGuidePath } from './user-guide.mjs'
import '@fontsource-variable/roboto-condensed'
import '@fontsource-variable/source-serif-4'
import '@fontsource-variable/source-code-pro'
import './style.css'

const Kwitanku = lazy(() => import('./kwitanku/Workspace.jsx'))
const ChartsReport = lazy(() => import('./ChartsReport.jsx'))
const Lightfall = lazy(() => import('./lightfall/Lightfall.jsx'))
const ShapeWaves = lazy(() => import('./shapewaves/ShapeWaves.jsx'))
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const subscribeToMotionPreference = notify => {
  reducedMotion.addEventListener('change', notify)
  return () => reducedMotion.removeEventListener('change', notify)
}
const prefersReducedMotion = () => reducedMotion.matches
const organizationName = 'Organisasi Riset Penerbangan dan Antariksa'
const portalName = 'Pendanaan Riset ' + organizationName

const proposalLink = p => '/proposals/' + p.id
const transactionLink = p => p ? proposalLink(p) + '/transactions' : '/transactions'
const titles = {
  '/dashboard': 'Dashboard Operator', '/proposals': 'Daftar Proposal Riset', '/transactions/approvals': 'Verifikasi Pembayaran',
  '/reports/budget-card': 'Kartu Kendali Anggaran', [chartsReportPath]: 'Laporan Diagram', '/user-guide': 'Panduan Pengguna',
  '/settings/profile': 'Profile settings', '/settings/password': 'Password settings', '/settings/appearance': 'Appearance settings',
  '/kwitanku': 'Kwitanku',
  '/periset': 'Data Periset', '/transactions/create': 'Tambah Transaksi',
}
function navigateLink(to) {
  return e => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    go(to)
  }
}
function Link({ to, className, children, ...props }) {
  return <a href={to} className={className} onClick={navigateLink(to)} {...props}>{children}</a>
}
function go(path, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
  if (location.hash) requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView())
  else window.scrollTo(0, 0)
}
function ConnectionStatus({ error, retry, signout }) {
  if (!error) return <SiteFrame brandPath="/login"><main className="connection-loading">
    <RocketLoader />
    {signout && <button className="button" onClick={signout}>Keluar</button>}
  </main></SiteFrame>
  return <SiteFrame brandPath="/login"><main><section className="card review-queue">
    <h1>Data DFRI tidak tersedia</h1>
    <p className="error" role="alert">{error}</p>
    <div className="actions">{retry && <button className="button primary" onClick={retry}>Coba Lagi</button>}{signout && <button className="button" onClick={signout}>Keluar</button>}</div>
  </section></main></SiteFrame>
}
function App({ api }) {
  const [user, setUser] = useState(undefined)
  useEffect(() => api?.subscribe(setUser), [api])
  if (!api) return <ConnectionStatus error="Atur VITE_SUPABASE_URL dan VITE_SUPABASE_PUBLISHABLE_KEY untuk membuka demo." />
  if (user === undefined) return <ConnectionStatus />
  if (!user) return <Login signin={api.signIn} />
  return <Workspace key={user.id} api={api} user={user} />
}
function Workspace({ api, user }) {
  const [path, setPath] = useState(() => normalizeGuidePath(location.pathname))
  const [state, setState] = useState(null)
  const [notificationSnapshot, setNotificationSnapshot] = useState({ generation: 0, transactions: [] })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const mutation = useRef(false)
  const revision = useRef(0)
  const notificationRevision = useRef(0)
  const role = state?.role
  const [theme, setTheme] = useState(() => localStorage.getItem('dfri-demo-theme') || 'system')
  useEffect(() => { const change = () => setPath(normalizeGuidePath(location.pathname)); addEventListener('popstate', change); return () => removeEventListener('popstate', change) }, [])
  const applyWorkspace = useCallback((next, generation) => {
    setNotificationSnapshot(current => selectNotificationSnapshot(current, generation, next.transactions))
    setState(next)
    setError('')
  }, [])
  const refresh = useCallback(async isActive => {
    if (mutation.current) return
    const version = ++revision.current
    const generation = ++notificationRevision.current
    const isCurrent = () => isActive() && revision.current === version
    try {
      const next = await api.load(user)
      if (isCurrent()) applyWorkspace(next, generation)
    } catch (err) {
      if (isCurrent()) setError(err.message)
    } finally {
      if (isCurrent()) setLoading(false)
    }
  }, [api, applyWorkspace, user])
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => void refresh(() => active), 0)
    return () => { active = false; clearTimeout(timer) }
  }, [refresh, path])
  useEffect(() => {
    if (!role) return
    let active = true
    let timer
    const refreshNotifications = async () => {
      const generation = ++notificationRevision.current
      try {
        const rows = await api.loadNotificationTransactions()
        if (active) setNotificationSnapshot(current => selectNotificationSnapshot(current, generation, rows))
      } catch {
        return
      }
    }
    const scheduleRefresh = () => {
      if (!active) return
      clearTimeout(timer)
      timer = setTimeout(() => void refreshNotifications(), 150)
    }
    const unsubscribe = api.subscribeToTransactions(scheduleRefresh)
    const interval = setInterval(scheduleRefresh, 60_000)
    window.addEventListener('focus', scheduleRefresh)
    return () => {
      active = false
      unsubscribe()
      clearInterval(interval)
      clearTimeout(timer)
      window.removeEventListener('focus', scheduleRefresh)
    }
  }, [api, role])
  async function reload() {
    const generation = ++notificationRevision.current
    try { applyWorkspace(await api.load(user), generation) }
    catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }
  async function write(action) {
    if (mutation.current) throw new Error('Perubahan lain sedang disimpan.')
    mutation.current = true
    revision.current += 1
    setSaving(true)
    try { await action(api); await reload() }
    finally { mutation.current = false; setSaving(false) }
  }
  useEffect(() => {
    localStorage.setItem('dfri-demo-theme', theme)
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    if (role && (path === '/' || path === '/login' || !canAccessRoute(role, path))) go('/dashboard', true)
  }, [role, path])
  const signout = async () => {
    try { await api.signOut() }
    catch (err) { setError(err.message) }
  }
  if (loading || error || !state) return <ConnectionStatus error={error} signout={signout} retry={error ? reload : undefined} />
  if (!canAccessRoute(role, path)) return null
  const match = path.match(/^\/proposals\/(\d+)(?:\/transactions(?:\/(create|\d+)(?:\/(edit))?)?)?$/)
  const proposal = state.proposals.find(p => p.id === Number(match?.[1]))
  const trx = state.transactions.find(x => x.id === Number(match?.[2]) && x.proposal_id === proposal?.id)
  const cashMatch = path.match(/^\/transactions(?:\/(\d+)(\/edit)?)?$/)
  const cash = cashMatch?.[1] && state.transactions.find(t => t.id === Number(cashMatch[1]) && t.proposal_id === null)
  let heading = titles[path] || 'Halaman tidak ditemukan'
  let page
  const props = { state, write, saving, theme, setTheme, signout, role }
  const reviewId = path.match(/^\/verifikasi\/(\d+)$/)?.[1]
  if (path === '/dashboard' && role === 'ketua') {
    heading = 'Dashboard Ketua Divisi'
    page = <ReviewDashboard state={state} />
  } else if (reviewId) {
    const submission = state.transactions.find(t => t.id === Number(reviewId) && t.status !== 'DRAFT')
    const research = state.proposals.find(p => p.id === submission?.proposal_id)
    if (submission) {
      heading = 'Detail Pengajuan'
      page = <ReviewDetail key={path} proposal={research} trx={submission} {...props} />
    }
  } else if (path === '/dashboard') page = <Dashboard state={state} />
  else if (path === '/periset') page = <Researchers {...props} />
  else if (path === '/transactions/create') page = <TransactionForm key={path} {...props} />
  else if (cashMatch && (!cashMatch[1] || cash)) {
    heading = cash ? (cashMatch[2] ? 'Edit Transaksi' : 'Detail Transaksi') : 'Transaksi Kas Umum'
    page = cashMatch[2] ? <TransactionForm key={path} trx={cash} {...props} />
      : cash ? <TransactionDetail trx={cash} /> : <Transactions {...props} />
  }
  else if (path === '/proposals') page = <ProposalList {...props} />
  else if (path === '/reports/budget-card') page = <BudgetReport state={state} />
  else if (path === chartsReportPath) page = <Suspense fallback={<RocketLoader />}><ChartsReport state={state} /></Suspense>
  else if (path === '/transactions/approvals') page = <Approvals state={state} />
  else if (path === '/user-guide') page = <Guide />
  else if (path === '/kwitanku') page = <Suspense fallback={<RocketLoader />}><Kwitanku /></Suspense>
  else if (path.startsWith('/settings/') && titles[path]) page = <Settings key={path} path={path} changePassword={api.changePassword} {...props} />
  else if (proposal) {
    if (match[2] === 'create' || match[3] === 'edit' && trx) {
      heading = trx ? 'Edit Transaksi' : 'Input SPBY'
      page = <TransactionForm key={path} proposal={proposal} trx={trx} {...props} />
    } else if (path === proposalLink(proposal)) {
      heading = proposal.title
      page = <ProposalDetails proposal={proposal} state={state} />
    } else if (!match[2] || trx) {
      heading = trx ? 'Detail Transaksi' : 'Transaksi'
      page = trx ? <TransactionDetail proposal={proposal} trx={trx} /> : <Transactions proposal={proposal} {...props} />
    }
  }
  document.title = heading + ' — ' + portalName
  return <Shell path={path} heading={heading} notificationTransactions={notificationSnapshot.transactions} {...props}>{page || <><h1>{heading}</h1><Link to="/dashboard">Kembali ke Dashboard</Link></>}</Shell>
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
        <Link to={brandPath} className="site-brand" aria-label={portalName}><img src="/kwitanku/brin_logo_official.svg" alt="" /><span>Pendanaan Riset <strong>{organizationName}</strong></span></Link>
        {navigation}
        {account && <div className="site-account">{account}</div>}
      </header>
    </div>
    {children}
    <footer className="site-footer">
      <h2>{portalName}</h2>
      <p>Badan Riset dan Inovasi Nasional</p>
      <p className="site-footer-credit" lang="en">Created by Gilang Aditya</p>
    </footer>
  </div>
}
class BackgroundBoundary extends React.Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? null : this.props.children }
}
function Login({ signin }) {
  const reduceMotion = useSyncExternalStore(subscribeToMotionPreference, prefersReducedMotion)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  useEffect(() => {
    document.title = portalName
    if (location.pathname !== '/login') go('/login', true)
  }, [])
  return <SiteFrame brandPath="/login">
    <main className="login-page">
    <section className="login-intro">
      {!reduceMotion && <div className="login-intro-lightfall" aria-hidden="true">
        <BackgroundBoundary>
          <Suspense fallback={null}>
            <Lightfall colors={['#ffffff', '#ec2425']} backgroundColor="#742041" speed={0.3} streakCount={2}
              streakWidth={0.8} twinkle={0.3} backgroundGlow={0.1} headGlow={0.6} bloom={0.35}
              opacity={0.38} dpr={1} mouseInteraction holdToWarp intro />
          </Suspense>
        </BackgroundBoundary>
      </div>}
      <div>
        <p className="eyebrow">Badan Riset dan Inovasi Nasional</p>
        <h2>Pendanaan Riset <span>{organizationName}</span></h2>
        <p>Kelola proposal, pantau anggaran, dan siapkan kwitansi dalam satu ruang kerja yang terintegrasi.</p>
      </div>
      <div className="login-intro-footer">
        <ul className="login-capabilities" aria-label="Fitur portal">
          <li><ClipboardList size={14} aria-hidden="true" /> Proposal</li>
          <li><Wallet size={14} aria-hidden="true" /> Anggaran</li>
          <li><CheckCircle2 size={14} aria-hidden="true" /> Verifikasi</li>
        </ul>
        <p>Sistem Informasi Tata Kelola Anggaran &amp; Pelaporan Riset</p>
      </div>
    </section>
    <section className="login-card">
    <p className="eyebrow">Akses ruang kerja</p><h1>Masuk ke akun</h1><p>Masukkan email dan kata sandi Anda untuk melanjutkan.</p>
    <form onSubmit={async e => {
      e.preventDefault()
      const data = new FormData(e.currentTarget)
      if (pending) return
      setPending(true)
      setError('')
      try { await signin(data.get('email'), data.get('password')) }
      catch (err) { setError(err.message) }
      finally { setPending(false) }
    }}>
      <div className="field">
        <label htmlFor="login-email">Alamat email</label>
        <div className="login-input"><Mail size={16} aria-hidden="true" /><input id="login-email" name="email" type="email" placeholder="email@example.com" autoComplete="username" required /></div>
      </div>
      <div className="field">
        <div className="login-field-heading"><label htmlFor="login-password">Kata sandi</label><button className="login-help" type="button" onClick={() => toast('Hubungi administrator untuk bantuan masuk.')}>Lupa kata sandi?</button></div>
        <div className="login-input"><LockKeyhole size={16} aria-hidden="true" /><input id="login-password" name="password" type={showPassword ? 'text' : 'password'} placeholder="Masukkan kata sandi" autoComplete="current-password" required />
          <button className="login-password-toggle" type="button" aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => setShowPassword(visible => !visible)}>{showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}</button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary login-submit" type="submit" disabled={pending}>{pending ? <RocketLoader compact label="Sedang masuk…" /> : <>Masuk ke Portal <LogIn size={16} aria-hidden="true" /></>}</button>
    </form>
  </section></main></SiteFrame>
}
const navGroups = [
  ['Manajemen Riset', ClipboardList, [['Daftar Proposal', '/proposals'], ['Data Periset', '/periset']]],
  ['Transaksi & Keuangan', Wallet, [['Verifikasi Pembayaran', '/transactions/approvals'], ['Kwitanku', '/kwitanku']]],
  ['Laporan & Monitoring', ChartNoAxesCombined, [['Kartu Kendali Anggaran', '/reports/budget-card'], ['Laporan Diagram', chartsReportPath]]],
]
function navLink(label, href, path) {
  return { label, href, current: path === href, onClick: navigateLink(href) }
}
function NotificationBell({ transactions, role, userId }) {
  const storageKey = 'dfri-notifications-read:' + userId
  const [read, setRead] = useState(() => readNotificationIds(window.localStorage, storageKey))
  const notices = transactionNotifications(transactions, role, userId)
  const unread = notices.filter(notice => !read.has(notice.id))
  const menu = useRef(null)
  useEffect(() => {
    const syncRead = event => {
      if (event.storageArea === window.localStorage && event.key === storageKey) {
        const stored = readNotificationIds(window.localStorage, storageKey)
        setRead(current => new Set([...current, ...stored]))
      }
    }
    window.addEventListener('storage', syncRead)
    return () => window.removeEventListener('storage', syncRead)
  }, [storageKey])
  function markRead(items) {
    setRead(markNotificationsRead(read, items, window.localStorage, storageKey))
  }
  return <details ref={menu} className="notifications" name="site-menu">
    <summary aria-label={unread.length ? 'Notifikasi: ' + unread.length + ' belum dibaca' : 'Notifikasi'}>
      <Bell size={18} aria-hidden="true" />
      {unread.length > 0 && <span className="notice-count" aria-hidden="true">{unread.length}</span>}
    </summary>
    <div className="popover">
      <strong className="notice-heading">Notifikasi</strong>
      {unread.length > 0 && <button type="button" onClick={() => markRead(unread)}>Tandai semua sudah dibaca</button>}
      {notices.length ? <ul className="notice-list">{notices.map(notice => (
        <li key={notice.id}>
          <a href={notice.to} onClick={event => {
            markRead([notice])
            menu.current.open = false
            navigateLink(notice.to)(event)
          }}>
            <strong>{notice.title}</strong>
            <span>{notice.description}</span>
            {!read.has(notice.id) && <small>Belum dibaca</small>}
          </a>
        </li>
      ))}</ul> : <p>Belum ada notifikasi.</p>}
    </div>
  </details>
}
function Shell({ path, heading, state, signout, role, notificationTransactions, children }) {
  const isKetua = role === 'ketua'
  const user = state.auth.user
  const groups = navGroups.flatMap(([label, Icon, entries]) => {
    const links = isKetua ? entries.filter(([, href]) => href === chartsReportPath) : entries
    return links.length ? [{
      label: <>{label}<ChevronDown size={14} aria-hidden="true" /></>,
      route: path,
      routes: links.map(([, href]) => href),
      submenu: <div className="popover">{links.map(([name, href]) => <Link key={href} to={href} className={isNavRoute(path, href) ? 'selected' : ''} aria-current={path === href ? 'page' : undefined}><Icon size={15} aria-hidden="true" />{name}</Link>)}</div>,
    }] : []
  })
  const items = [navLink('Dashboard', '/dashboard', path), ...(isKetua ? [navLink('Daftar Proposal', '/proposals', path)] : []), ...groups]
  const navigation = <GooeyNav items={items} activeIndex={activeNavIndex(path, items)} label="Navigasi utama" className="site-nav" theme="light"
    color="#1e3a7b" activeTextColor="#fff" colors={['#1e3a7b', '#a7202b', '#c64152']} size="sm" spread={21} />
  const account = <>
    <NotificationBell transactions={notificationTransactions} role={role} userId={user.id} />
    <details key={path} className="user-menu" name="site-menu">
      <summary className="avatar" aria-label={user.name}><CircleUserRound size={27} aria-hidden="true" /></summary>
      <div className="popover">
        <div className="account-info"><strong>{user.name}</strong><small>{isKetua ? 'Ketua Divisi' : 'Operator • ' + user.organization.name}</small></div>
        <Link to="/user-guide">User Guide</Link>{!isKetua && <Link to="/settings/profile">Settings</Link>}<button onClick={signout}>Log out</button>
      </div>
    </details>
  </>
  return <SiteFrame brandPath="/dashboard" navigation={navigation} account={account}>
    <main className={path === '/dashboard' ? 'dashboard-page' : path === '/user-guide' ? 'guide-page' : path === '/kwitanku' ? 'kwitanku-page' : path.startsWith('/settings/') ? 'settings-page' : ''} aria-label={heading}>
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
function TransactionNumbers({ trx }) {
  return <><small>No Transaksi: <code>{trx.transaction_number ?? '—'}</code></small><small>No BKU: <code>{trx.bku_number ?? '—'}</code></small><small>Untuk Periset: {trx.researcherName ?? '—'}</small></>
}
function TransactionMetadata({ trx }) {
  return <div><TransactionNumbers trx={trx} /><small>Jenis: {transactionKinds[trx.transaction_kind] ?? 'Kredit'}</small><small>Metode Pengadaan: {trx.procurement_method ?? '—'}</small><small>Pengusul: {trx.proposed_by ?? '—'}</small></div>
}
function TransactionRows({ rows, proposal, manage, readOnly }) {
  return <Table headers={['Tanggal', 'No. Dokumen', 'Keterangan', 'Jumlah', 'Status', ...(manage ? ['Aksi'] : [])]}>
    {rows.length ? rows.map(trx => <tr key={trx.id}><td>{dateLabel(trx.transaction_date)}</td><td className="doc-numbers">{[trx.receipt_number,trx.spby_number].filter(Boolean).map(code => <code key={code}>{code}</code>)}{!trx.receipt_number && !trx.spby_number && '—'}</td><td>{readOnly ? trx.description : <Link to={transactionLink(proposal) + '/' + trx.id}>{trx.description}</Link>}<TransactionNumbers trx={trx} /></td><td>{rupiah(trx.amount)}<small>{transactionKinds[trx.transaction_kind] ?? 'Kredit'}</small></td><td><Status value={trx.status} /><ReviewNote review={trx.review} /></td>
      {manage && <td>{manage(trx)}</td>}</tr>) : <tr><td colSpan={manage ? 6 : 5} className="empty">Belum ada transaksi.</td></tr>}
  </Table>
}
function DashboardIntro({ eyebrow, title, description, children }) {
  const reduceMotion = useSyncExternalStore(subscribeToMotionPreference, prefersReducedMotion)
  const [failed, setFailed] = useState(false)
  return <section className="dashboard-intro">
    {!reduceMotion && navigator.gpu && !failed && <div className="dashboard-intro-waves" aria-hidden="true">
      <BackgroundBoundary>
        <Suspense fallback={null}>
          <ShapeWaves text="BRIN" fontFamily='Geist, "Geist Sans", system-ui, sans-serif' fontWeight={500}
            textSize={0.6} shapes="mixed" cellSize={10} dotSize={0.75} color="#8b1a1a" hoverColor="#1e3a7b"
            backgroundColor="#000000" speed={1} scale={1} contrast={1} brightness={0.4} flow={0} direction={0}
            fade={0.25} interactive={true} splashRadius={40} splashStrength={0.4} glow={0.35} intro={true}
            introDuration={1.6} paused={false} onError={() => setFailed(true)} />
        </Suspense>
      </BackgroundBoundary>
    </div>}
    <div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{description}</p></div>
    {children}
  </section>
}
function ReviewDashboard({ state }) {
  const [status, setStatus] = useState('PENDING')
  const statuses = ['PENDING', 'APPROVED', 'REJECTED']
  const rows = state.transactions.filter(t => t.status === status)
  return <>
    <DashboardIntro eyebrow="Verifikasi pengajuan" title="Dashboard Ketua Divisi" description="Tinjau transaksi yang diajukan operator sebelum dicatat sebagai realisasi." />
    <div className="review-stats" aria-label="Filter status pengajuan">{statuses.map(value => <button type="button" className="card stat-card" key={value} aria-pressed={value === status} onClick={() => setStatus(value)}><Status value={value} /><strong>{state.transactions.filter(t => t.status === value).length}</strong></button>)}</div>
    <section className="card review-queue">
      <h2>Antrian Verifikasi</h2>
      <Table headers={['Pengajuan', 'Tanggal', 'Nominal', 'Status', 'Aksi']}>
        {rows.length ? rows.map(trx => {
          const proposal = state.proposals.find(p => p.id === trx.proposal_id)
          return <tr key={trx.id}><td><strong>{trx.description}</strong><small>{proposal ? proposal.researcher_name + ' · ' + proposal.title : '—'}</small><TransactionNumbers trx={trx} /></td><td>{dateLabel(trx.transaction_date)}</td><td>{rupiah(trx.amount)}<small>{transactionKinds[trx.transaction_kind] ?? 'Kredit'}</small></td><td><Status value={trx.status} /></td><td><Link className="button" to={'/verifikasi/' + trx.id} aria-label={'Tinjau ' + trx.description}>Lihat Detail</Link></td></tr>
        }) : <tr><td colSpan="5" className="empty">Tidak ada pengajuan dengan status ini.</td></tr>}
      </Table>
    </section>
    <ResearchBudget state={state} />
  </>
}
function ReviewDetail({ proposal, trx, state, write, saving }) {
  const confirmAction = useActionConfirmation()
  const rejectionNote = useRef('')
  async function decide(status) {
    const rejecting = status === 'REJECTED'
    const confirmed = await confirmAction(rejecting
      ? { title: 'Tolak pengajuan ini?', detail: 'Catatan ini akan ditampilkan kepada operator agar pengajuan dapat diperbaiki.', label: 'Tolak Pengajuan', destructive: true, noteLabel: 'Catatan penolakan', initialNote: rejectionNote.current }
      : { title: 'Setujui pengajuan ini?', detail: trx.description, label: 'Setujui Pengajuan' })
    if (!confirmed) return
    if (rejecting) rejectionNote.current = confirmed.note
    try {
      await write(api => api.reviewTransaction(state, trx.id, status, confirmed.note))
      if (rejecting) rejectionNote.current = ''
      toast.success(rejecting ? 'Pengajuan ditolak.' : 'Pengajuan disetujui.')
    } catch (err) { toast.error(err.message) }
  }
  const proofUrl = /^https?:\/\//i.test(trx.spj_link) ? trx.spj_link : null
  return <>
    <PageHeading title="Detail Pengajuan" subtitle={proposal ? proposal.researcher_name + ' · ' + proposal.title : 'Kas Umum · Proposal: —'}><Link className="button" to="/dashboard">Kembali ke Antrian</Link></PageHeading>
    <section className="card review-queue">
      <div className="card-title"><h2>{trx.description}</h2><Status value={trx.status} /></div>
      <dl className="proposal-summary"><div><dt>Tanggal Transaksi</dt><dd>{dateLabel(trx.transaction_date)}</dd></div><div><dt>Nominal</dt><dd>{rupiah(trx.amount)}</dd></div><div><dt>Pos Anggaran</dt><dd>{proposal ? proposalBudgetItems(proposal).find(b => b.id === trx.budget_item_id)?.name ?? '—' : '—'}</dd></div><div><dt>Penerima</dt><dd>{trx.recipient_name}</dd></div><div><dt>Bukti SPJ</dt><dd>{proofUrl ? <a className="text-link" href={proofUrl} target="_blank" rel="noreferrer">Buka bukti SPJ</a> : 'Tidak ada tautan'}</dd></div></dl>
      <TransactionMetadata trx={trx} />
      <ReviewNote review={trx.review} />
      {canReviewTransaction(trx.status, 'REJECTED') && <div className="form-actions">
        <button type="button" className="button danger-text" disabled={saving} onClick={() => decide('REJECTED')}>Tolak Pengajuan</button>
        {canReviewTransaction(trx.status, 'APPROVED') && <button type="button" className="button primary" disabled={saving} onClick={() => decide('APPROVED')}><CheckCircle2 size={16} /> Setujui Pengajuan</button>}
      </div>}
    </section>
  </>
}
function ResearchBudget({ state }) {
  const [search, setSearch] = useState('')
  const [proposalId, setProposalId] = useState('')
  const { rows: proposalRows, totals, pendingSubmissions, researcherCount } = dashboardBudget(state)
  const rows = researcherBudgetRows(state)
  const filtered = filterBudgetRows(rows, search, proposalId)
  const researcherCountLabel = rows.length && rows.every(({ proposal }) => proposal.proposal_status === 'ACTIVE') ? 'periset aktif' : 'periset'
  const stats = [
    ['Total Pagu Anggaran', 'ceiling', Wallet, proposalRows.length + ' Proposal', totals.ceiling],
    ['Total Terealisasi', 'realized', ChartNoAxesCombined, budgetPercent(totals.realized, totals.ceiling) + ' Serapan', totals.realized],
    ['Total Sisa Anggaran', 'remaining', ClipboardList, budgetPercent(totals.remaining, totals.ceiling) + ' Tersedia', totals.remaining],
    [labels.PENDING, 'pending', History, pendingSubmissions.count + ' Pengajuan', pendingSubmissions.credit + pendingSubmissions.debit],
    ['Total Periset', 'researchers', Users, null, researcherCount],
  ]
  return <>
    <section className="dashboard-stats dashboard-stats--with-researchers" aria-label="Ringkasan anggaran dan periset">
      {stats.map(([label, key, Icon, badge, amount]) => <div className="card stat-card" key={key}>
        <div className="stat-card-top"><span className="stat-icon"><Icon size={19} aria-hidden="true" /></span>{badge && <span className={'budget-pill budget-pill--' + key}>{badge}</span>}</div>
        <span>{label}</span><strong>{key === 'researchers' ? amount.toLocaleString('id-ID') : rupiah(amount)}</strong>
        {key === 'pending' && <small>Kredit {rupiah(pendingSubmissions.credit)} · Debet {rupiah(pendingSubmissions.debit)}</small>}
      </div>)}
    </section>
    <section className="card stat-card"><h2>Saldo Kas</h2><strong>{rupiah(cashBalance(state.transactions))}</strong><small>Debet disetujui dikurangi kredit disetujui.</small></section>
    <section className="card research-budget" aria-labelledby="research-budget-heading">
      <div className="research-budget-heading">
        <div><h2 id="research-budget-heading">Anggaran per Periset</h2><p>Sisa anggaran periset dihitung dari pagu periset dikurangi transaksi periset yang disetujui. Pengajuan yang menunggu verifikasi ditampilkan terpisah.</p></div>
        <div className="research-budget-filters">
          <label className="search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Cari periset atau proposal" placeholder="Cari periset atau proposal…" value={search} onChange={e => setSearch(e.target.value)} /></label>
          <select aria-label="Filter proposal" value={proposalId} onChange={e => setProposalId(e.target.value)}>
            <option value="">Semua Proposal</option>
            {budgetProposalOptions(proposalRows).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
      </div>
      <Table headers={['Periset / Proposal', 'Pagu Periset', 'Total Pagu Proposal', 'Realisasi', labels.PENDING, 'Sisa Anggaran', 'Progres']}>
        {filtered.length ? filtered.map(({ researcher, researcherLabel, proposal, ceiling, realized, pending, remaining }) => <tr key={researcher.id}>
          <td><div className="budget-researcher"><span className="budget-initials" aria-hidden="true">{researcher.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('id-ID')}</span><div><strong>{researcherLabel}</strong><small>{proposal.title}{proposal.contract_number && <> · {proposal.contract_number}</>}</small></div></div></td>
          <td><code>{rupiah(ceiling)}</code></td><td><code>{rupiah(proposal.total_fund)}</code></td><td><code>{rupiah(realized)}</code></td>
          <td>{pending ? <code className="budget-pill budget-pill--pending">{rupiah(pending)}</code> : '—'}</td>
          <td><code>{rupiah(remaining)}</code></td>
          <td><div className="budget-progress"><progress aria-label={'Realisasi ' + researcherLabel + ' · ' + proposal.title} value={realized} max={ceiling > 0 ? ceiling : 1} /><span>{budgetPercent(realized, ceiling)}</span></div></td>
        </tr>) : <tr><td colSpan="7" className="empty">{rows.length ? 'Tidak ada periset yang cocok.' : 'Belum ada data periset.'}</td></tr>}
      </Table>
      <div className="research-budget-footer"><span role="status">Menampilkan {filtered.length} dari {rows.length} {researcherCountLabel}</span><span>Tahun Anggaran 2026</span></div>
    </section>
  </>
}
function Researchers({ state, write, saving }) {
  const confirmAction = useActionConfirmation()
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const selected = state.researchers.find(p => p.id === editing)
  const [proposalId, setProposalId] = useState('')
  const [pagu, setPagu] = useState('')
  const proposal = state.proposals.find(p => p.id === Number(proposalId))
  const allowance = proposal && researcherAllowance(proposal, state.researchers, editing)
  function edit(researcher) {
    setEditing(researcher?.id ?? null)
    setProposalId(researcher?.proposal_id ?? '')
    setPagu(researcher?.pagu ?? '')
    setError('')
  }
  const centers = new Map(state.centers.map(center => [center.id, center.name]))
  const proposalOptions = budgetProposalOptions(state.proposals.map(proposal => ({ proposal })))
  const proposals = new Map(proposalOptions.map(({ id, label }) => [id, label]))
  const researcherNames = researcherNamesById(state.researchers)
  async function change(action, success, form = false) {
    setError('')
    try { await write(action); toast.success(success); return true }
    catch (err) { if (form) setError(err.message); toast.error(err.message); return false }
  }
  return <>
    <PageHeading title="Data Periset" subtitle="Hubungkan setiap periset dengan proposal dan pusat riset yang sudah tersedia." />
    {error && <p className="error" role="alert">{error}</p>}
    <div className="researchers-layout">
      <section className="card review-queue">
        <h2>{selected ? 'Edit Periset' : 'Tambah Periset'}</h2>
        {(!state.centers.length || !state.proposals.length) && <p><Link className="text-link" to="/proposals">Tambahkan proposal dan pusat riset di Daftar Proposal</Link>.</p>}
        <form key={selected?.id ?? 'new'} onSubmit={async event => {
          event.preventDefault()
          const form = event.currentTarget
          const input = Object.fromEntries(new FormData(form))
          if (await change(api => api.saveResearcher(state, input, editing), 'Data periset disimpan.', true)) {
            form.reset()
            edit(null)
          }
        }}>
          <Field label="Nama Periset"><input name="name" defaultValue={selected?.name} required /></Field>
          <Field label="Proposal"><select name="proposal_id" value={proposalId} onChange={event => setProposalId(event.target.value)} required>
            <option value="">Pilih Proposal</option>
            {proposalOptions.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select></Field>
          <Field label="Pusat Riset"><select name="pusat_riset_id" defaultValue={selected?.pusat_riset_id ?? ''} required>
            <option value="">Pilih Pusat Riset</option>
            {state.centers.map(center => <option key={center.id} value={center.id}>{center.name}</option>)}
          </select></Field>
          <Field label="Pagu Anggaran (Rp)" help={proposal && <>Sisa pagu proposal: {rupiah(allowance)}<br />Sisa setelah alokasi ini: {rupiah(allowance - Number(pagu))}</>}><input name="pagu" type="number" min="0" value={pagu} onChange={event => setPagu(event.target.value)} required /></Field>
          <div className="form-actions">{selected && <button type="button" className="button" onClick={() => edit(null)}>Batal</button>}<button className="button primary" disabled={saving}><Save size={16} /> Simpan Periset</button></div>
        </form>
      </section>
      <section className="card review-queue">
        <h2>Daftar Periset</h2>
        <Table headers={['Nama Periset', 'Proposal', 'Pusat Riset', 'Pagu Anggaran', 'Sisa Pagu', 'Aksi']}>
          {state.researchers.length ? state.researchers.map(p => <tr key={p.id}><td><strong>{researcherNames.get(p.id)}</strong></td><td>{proposals.get(p.proposal_id) ?? '—'}</td><td>{centers.get(p.pusat_riset_id) ?? '—'}</td><td>{rupiah(p.pagu)}</td><td>{rupiah(researcherBudget(p, state.transactions).remaining)}</td><td><div className="actions"><button className="button" disabled={saving} onClick={() => edit(p)}>Edit</button><button className="button danger-text" disabled={saving} onClick={async () => {
            if (await confirmAction({ title: 'Hapus data periset ini?', detail: p.name, label: 'Hapus', destructive: true }) && await change(api => api.deleteResearcher(state, p.id), 'Data periset dihapus.') && editing === p.id) edit(null)
          }}>Hapus</button></div></td></tr>) : <tr><td colSpan="6" className="empty">Belum ada data periset.</td></tr>}
        </Table>
      </section>
    </div>
  </>
}
function Dashboard({ state }) {
  const auditNoted = state.transactions.filter(t => t.audit_status === 'NOTED')
  const auditProposal = state.proposals.find(p => p.id === auditNoted[0]?.proposal_id)
  return <><DashboardIntro eyebrow="Dashboard operator" title="Selamat Datang, Operator" description="Kelola transaksi dan pantau anggaran proposal Anda.">
    <Link className="button" to="/transactions/create"><Plus size={16} /> Tambah Transaksi</Link>
  </DashboardIntro>
    <ResearchBudget state={state} />
    <section className="card"><h2>Kas Umum</h2><TransactionRows rows={state.transactions.filter(t => t.proposal_id === null).slice(0, 5)} /><Link className="text-link" to="/transactions">Lihat Semua Transaksi Kas Umum →</Link></section>
    {auditNoted.length > 0 && <div className="audit-banner"><Shield size={17} /><div><strong>Catatan Audit</strong><div>Terdapat <b>{auditNoted.length}</b> transaksi dengan catatan dari auditor yang perlu diperhatikan. <Link className="button audit-button" to={transactionLink(auditProposal)}>{auditProposal ? 'Lihat Transaksi' : 'Lihat Kas Umum'} →</Link></div></div></div>}
    {state.proposals.map(p => {
      const rows = state.transactions.filter(trx => trx.proposal_id === p.id)
      const total = approvedTotal(rows)
      return <section className="card dashboard-card" key={p.id}>
        <div className="card-title"><div><h2>{p.title}</h2><code className="code-pill">{p.contract_number || '—'}</code></div><Link className="button primary" to={transactionLink(p) + '/create'}><Plus size={16} /> Tambah Transaksi</Link></div>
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
function ProposalEditor({ proposal, onSave, onCancel, saving }) {
  return <section className="card proposal-editor">
    <h2>{proposal ? 'Edit Proposal' : 'Tambah Proposal'}</h2>
    <form onSubmit={e => { e.preventDefault(); onSave(Object.fromEntries(new FormData(e.currentTarget))) }}>
      <div className="proposal-fields">
        <Field label="Judul Proposal"><input name="title" required defaultValue={proposal?.title} /></Field>
        <Field label="Pelaksana"><input name="researcher_name" required defaultValue={proposal?.researcher_name} /></Field>
        <Field label="Pagu Anggaran (Rp)"><input name="total_fund" type="number" required min="1" step="1" defaultValue={proposal?.total_fund} /></Field>
        <Field label="Jenis"><select name="type" defaultValue={proposal?.type ?? 'UNCLASSIFIED'}>{Object.entries(types).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field label="Status Proposal"><select name="proposal_status" defaultValue={proposal?.proposal_status ?? 'ACTIVE'}>{Object.entries(proposalStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field label="Periode"><input name="period" maxLength={80} defaultValue={proposal?.period ?? ''} /></Field>
      </div>
      <div className="form-actions"><button type="button" className="button" onClick={onCancel}>Batal</button><button className="button primary" disabled={saving}><Save size={16} /> Simpan Proposal</button></div>
    </form>
  </section>
}
function ProposalList({ state, write, saving, role }) {
  const confirmAction = useActionConfirmation()
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [centerFilter, setCenterFilter] = useState('')
  const [editing, setEditing] = useState(null)
  const [centerEditor, setCenterEditor] = useState(null)
  const [error, setError] = useState('')
  const operator = role === 'operator'
  const centers = new Map(state.centers.map(c => [c.id, c.name]))
  const centerNames = p => p.centerIds.map(id => centers.get(id)).filter(Boolean).join(', ')
  const rows = state.proposals.filter(p => [p.title,p.researcher_name,p.contract_number,centerNames(p)].join(' ').toLowerCase().includes(search.toLowerCase()) && (!type || type === p.type) && (!centerFilter || p.centerIds.includes(Number(centerFilter))))
  async function change(action, message, form = false) {
    setError('')
    try {
      let result
      await write(async api => { result = await action(api) })
      toast.success(message)
      return { result }
    } catch (err) { if (form) setError(err.message); toast.error(err.message); return null }
  }
  function edit(proposal) {
    setEditing(proposal?.id ?? 'new')
    setError('')
  }
  function exportList() {
    const csvCell = value => '"' + String(value ?? '').replace(/^[\s]*[=+@-]/, match => "'" + match).replaceAll('"', '""') + '"'
    const csv = [['Proposal','Nomor kontrak','Pelaksana','Jenis','Total pendanaan','Pusat riset','Skema','Periode','Status'], ...rows.map(p => [p.title,p.contract_number,p.researcher_name,types[p.type],p.total_fund,centerNames(p),p.scheme ?? '',p.period ?? '',proposalStatuses[p.proposal_status]])].map(row => row.map(csvCell).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}))
    Object.assign(document.createElement('a'), {href:url,download:'proposal-demo.csv'}).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <><PageHeading title="Daftar Proposal Riset" subtitle={'Total ' + rows.length + ' proposal ditemukan.'}><div className="actions">{operator && <button className="button primary" onClick={() => edit()}><Plus size={16} /> Tambah Proposal</button>}<button className="button" onClick={exportList}><FileSpreadsheet size={15} /> Export CSV</button></div></PageHeading>
    {error && <p className="error" role="alert">{error}</p>}
    {operator && editing !== null && <div className="proposal-management">
      <ProposalEditor key={editing} proposal={state.proposals.find(p => p.id === editing)} saving={saving} onCancel={() => setEditing(null)} onSave={async input => {
        if (await change(api => api.saveProposal(state, input, editing === 'new' ? null : editing), 'Proposal disimpan.', true)) setEditing(null)
      }} />
    </div>}
    <section className="card proposal-directory" aria-label="Daftar proposal"><div className="filters proposal-filters"><label className="search"><Search size={16} /><input aria-label="Cari proposal" placeholder="Cari judul, nomor kontrak, atau peneliti..." value={search} onChange={e => setSearch(e.target.value)} /></label>
      <select aria-label="Jenis" value={type} onChange={e => setType(e.target.value)}><option value="">Semua Jenis</option>{Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select aria-label="Filter Pusat Riset" value={centerFilter} onChange={e => setCenterFilter(e.target.value)}><option value="">Semua Pusat Riset</option>{state.centers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      {(search || type || centerFilter) && <button className="button" onClick={() => { setSearch(''); setType(''); setCenterFilter('') }}>Reset Filter</button>}
    </div>
    <Table headers={['Proposal', 'Pelaksana / Pusat Riset', 'Jenis / Status', 'Total Pendanaan', 'Progres', 'Verifikasi Transaksi', 'Aksi']}>{rows.length ? rows.map(p => {
      const submissions = state.transactions.filter(t => t.proposal_id === p.id && t.status !== 'DRAFT')
      const total = approvedTotal(submissions)
      return <tr key={p.id}><td><Link to={proposalLink(p)}><strong>{p.title}</strong></Link><small><code>{p.contract_number || '—'}</code></small><small>{[p.scheme, p.period].filter(Boolean).join(' · ') || '—'}</small></td><td>{p.researcher_name}<small>{centerNames(p) || '—'}</small></td><td><span className="status">{types[p.type]}</span><small>{proposalStatuses[p.proposal_status]}</small></td><td><code>{rupiah(p.total_fund)}</code></td><td className="list-progress">{Math.round(total * 100 / p.total_fund)}% <progress value={total} max={p.total_fund} /><small><code>{rupiah(total)}</code></small></td><td>{submissions.length ? <ul className="review-list">{submissions.map(trx => <li key={trx.id}><Link to={operator ? transactionLink(p) + '/' + trx.id : '/verifikasi/' + trx.id}>{trx.description}</Link> <Status value={trx.status} /><TransactionNumbers trx={trx} /><ReviewNote review={trx.review} /></li>)}</ul> : '—'}</td><td><div className="actions"><Link className="icon details-link" to={proposalLink(p)} aria-label="Lihat Detail Proposal"><FileText size={16} /></Link>{operator && <><button className="button" onClick={() => edit(p)}>Edit Proposal</button><button className="button danger-text" disabled={saving} onClick={async () => {
        if (await confirmAction({ title: 'Hapus proposal ini?', detail: p.title, label: 'Hapus', destructive: true }) && await change(api => api.deleteProposal(state, p.id), 'Proposal dihapus.') && editing === p.id) setEditing(null)
      }}>Hapus Proposal</button></>}</div></td></tr>
    }) : <tr><td colSpan="7" className="empty">Tidak ada data proposal yang cocok.</td></tr>}</Table>
    <div className="pagination"><button className="button" disabled aria-label="Halaman sebelumnya"><ChevronLeft size={15} /></button><span className="button primary" aria-current="page">1</span><button className="button" disabled aria-label="Halaman berikutnya"><ChevronRight size={15} /></button></div></section>
    {operator && <section className="card proposal-management"><h2>Kelola Pusat Riset</h2>
      <button className="button" type="button" onClick={() => setCenterEditor('new')}><Plus size={16} /> Tambah Pusat Riset</button>
      <Table headers={['Pusat Riset', 'Aksi']}>{state.centers.map(c => <tr key={c.id}><td>{c.name}</td><td><div className="actions"><button className="button" onClick={() => setCenterEditor(c.id)}>Edit Pusat Riset</button><button className="button danger-text" disabled={saving} onClick={async () => {
        if (await confirmAction({ title: 'Hapus pusat riset ini?', detail: c.name, label: 'Hapus', destructive: true }) && await change(api => api.deleteCenter(state, c.id), 'Pusat riset dihapus.')) {
          if (centerFilter === String(c.id)) setCenterFilter('')
          if (centerEditor === c.id) setCenterEditor(null)
        }
      }}>Hapus Pusat Riset</button></div></td></tr>)}</Table>
      {centerEditor !== null && <form key={centerEditor} onSubmit={async e => {
        e.preventDefault()
        const name = new FormData(e.currentTarget).get('center_name')
        if (await change(api => api.saveCenter(state, name, centerEditor === 'new' ? null : centerEditor), 'Pusat riset disimpan.', true)) setCenterEditor(null)
      }}><Field label="Nama Pusat Riset"><input name="center_name" required maxLength={120} defaultValue={centers.get(centerEditor)} /></Field><div className="form-actions"><button type="button" className="button" onClick={() => setCenterEditor(null)}>Batal</button><button className="button primary" disabled={saving}>Simpan Pusat Riset</button></div></form>}
    </section>}
  </>
}
function ProposalDetails({ proposal: p, state }) {
  const [tab, setTab] = useState('Informasi Umum')
  const rows = state.transactions.filter(t => t.proposal_id === p.id)
  const budget = proposalBudgetItems(p).reduce((sum,b) => sum + Number(b.amount),0)
  return <><div className="page-heading"><div className="back-heading"><Link to="/proposals" className="icon" aria-label="Kembali"><ArrowLeft size={16} /></Link><div><h1>{p.title}</h1><div className="heading-meta"><code className="code-pill">{p.contract_number || '—'}</code><span>• {p.researcher_name}</span><span className="termin-pill">Termin 1 ✓</span><span className="termin-pill purple">Termin 2 ✓</span></div></div></div><button className="button" onClick={() => window.print()}><Printer size={16} /> Cetak PDF</button></div>
    <div className="segmented" aria-label="Bagian proposal">{['Informasi Umum','Dokumen Legalitas','RAB / Anggaran','Transaksi / SPBY','CFP'].map(label => <button key={label} className="button" aria-pressed={tab === label} onClick={() => setTab(label)}>{label}</button>)}</div>
    {tab === 'Informasi Umum' && <div className="card"><h2>Informasi Proposal</h2><div className="proposal-summary">
      <div><small>Judul Riset</small><strong>{p.title}</strong></div><div><small>Jenis Pendanaan</small><strong>{types[p.type]}</strong></div>
      <div><small>Pusat Riset</small><strong>{state.centers.filter(c => p.centerIds.includes(c.id)).map(c => c.name).join(', ') || '—'}</strong></div><div><small>Ketua Tim Riset</small><strong>{p.researcher_name}</strong></div>
      <div><small>Status Proposal</small><strong>{proposalStatuses[p.proposal_status]}</strong></div><div><small>Skema / Periode</small><strong>{[p.scheme, p.period].filter(Boolean).join(' · ') || '—'}</strong></div>
      <div><small>Total Pagu Dana</small><code className="amount-green">{rupiah(p.total_fund)}</code></div><div><small>Total RAB Terplot</small><code className="amount-blue">{rupiah(budget)}</code></div>
      <div><small>Nomor Kontrak</small><code>{p.contract_number || '—'}</code></div><div className="disbursement"><small>Status Pencairan</small>{[70,30].map((n,i)=><div key={n}><span>Termin {i+1} ({n}%)</span><b>Sudah Cair</b><progress value="1" max="1" /></div>)}</div></div></div>}
    {tab === 'Dokumen Legalitas' && <div className="card"><h2>Dokumen Legalitas</h2><p>Tidak ada dokumen asli yang disalin ke demo.</p></div>}
    {tab === 'RAB / Anggaran' && <BudgetTable proposal={p} state={state} />}
    {tab === 'Transaksi / SPBY' && <><TransactionRows proposal={p} rows={rows.filter(t => state.role === 'operator' || t.status !== 'DRAFT')} readOnly={state.role !== 'operator'} />{state.role === 'operator' && <Link className="text-link" to={transactionLink(p)}>Lihat Semua Transaksi →</Link>}</>}
    {tab === 'CFP' && <div className="card"><h2>Call For Proposal</h2><p>Belum ada CFP untuk proposal ini.</p></div>}
  </>
}
function Transactions({ proposal, state, write, saving }) {
  const confirmAction = useActionConfirmation()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const rows = state.transactions.filter(t => t.proposal_id === (proposal?.id ?? null) && (!status || t.status === status) && t.description.toLowerCase().includes(search.toLowerCase()))
  return <><PageHeading title={proposal ? 'Transaksi' : 'Transaksi Kas Umum'} subtitle={proposal ? proposal.researcher_name + ' · ' + proposal.title : 'Proposal: —'}><Link className="button primary" to={transactionLink(proposal) + '/create'}><Plus size={16} /> Tambah Transaksi</Link></PageHeading>
    <div className="filters"><input aria-label="Cari transaksi" placeholder="Cari transaksi..." value={search} onChange={e => setSearch(e.target.value)} /><select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}><option value="">Semua Status</option>{Object.entries(labels).map(([k,v]) => <option value={k} key={k}>{v}</option>)}</select></div>
    <TransactionRows rows={rows} proposal={proposal} manage={t => t.status !== 'APPROVED' && <div className="actions"><Link className="button" to={transactionLink(proposal) + '/' + t.id + '/edit'}>Edit</Link><button className="button danger-text" disabled={saving} onClick={async () => {
      if (!await confirmAction({ title: 'Hapus transaksi ini?', detail: t.description, label: 'Hapus', destructive: true })) return
      try { await write(api => api.deleteTransaction(t.id)); toast.success('Transaksi dihapus.') }
      catch (err) { toast.error(err.message) }
    }}>Hapus</button></div>} />
  </>
}
function TransactionDetail({ proposal, trx }) {
  return <><PageHeading title="Detail Transaksi" subtitle={proposal?.title ?? 'Kas Umum · Proposal: —'}><Link className="button" to={transactionLink(proposal)}>Kembali</Link></PageHeading>
    <div className="card"><h2>{trx.description}</h2><p>{dateLabel(trx.transaction_date)}</p><p>{rupiah(trx.amount)}</p><p>{trx.recipient_name}</p><TransactionMetadata trx={trx} /><Status value={trx.status} /><ReviewNote review={trx.review} />{trx.status === 'REJECTED' && <div className="form-actions"><Link className="button primary" to={transactionLink(proposal) + '/' + trx.id + '/edit'}>Perbaiki Pengajuan</Link></div>}</div>
  </>
}
function TransactionForm({ proposal: initialProposal, trx, state, write, saving }) {
  const [data, setData] = useState(() => ({ researcher_id: '', transaction_date: new Date().toLocaleDateString('en-CA'), budget_item_id: '', description: '', amount: '', recipient_name: '', spj_link: '', transaction_number: '', transaction_kind: 'KREDIT', proposed_by: '', ...trx, procurement_method: trx?.procurement_method ?? '' }))
  const [error, setError] = useState('')
  const researcherOptions = trx?.proposal_id != null ? state.researchers.filter(p => p.proposal_id === trx.proposal_id) : state.researchers
  const researcherNames = researcherNamesById(researcherOptions)
  const researcher = researcherOptions.find(p => p.id === Number(data.researcher_id))
  const debit = isDebit(data)
  const proposal = debit ? undefined : state.proposals.find(p => p.id === (trx?.proposal_id ?? researcher?.proposal_id)) ?? initialProposal
  const proposalLabels = new Map(budgetProposalOptions(state.proposals.map(proposal => ({ proposal }))).map(({ id, label }) => [id, label]))
  const pagu = researcher && researcherBudget(researcher, state.transactions)
  const items = proposal ? proposalBudgetItems(proposal) : []
  const balance = !debit && proposal && budgetSummary(proposal, state.transactions, trx?.id)
  const bku = trx && trx.transaction_date.slice(0, 7) === data.transaction_date.slice(0, 7) ? trx.bku_number : null
  const back = trx || initialProposal ? transactionLink(initialProposal) : '/dashboard'
  const update = e => setData({ ...data, [e.target.name]: e.target.value })
  const submit = async e => {
    e.preventDefault()
    const status = e.nativeEvent.submitter?.value || (trx?.status === 'REJECTED' ? 'PENDING' : trx?.status || 'DRAFT')
    setError('')
    try {
      await write(api => api.saveTransaction(state, data, trx?.id, status))
      toast.success(status === 'PENDING' ? 'Transaksi diajukan.' : 'Draf transaksi disimpan.')
      go(transactionLink(proposal))
    } catch (err) { setError(err.message); toast.error(err.message) }
  }
  return <><div className="back-heading"><Link className="icon" to={back} aria-label="Kembali"><ArrowLeft size={16} /></Link><div><h1>{trx ? 'Edit Transaksi' : 'Input Transaksi'}</h1>{proposal && <div className="heading-meta"><code className="code-pill">{proposal.contract_number || '—'}</code><strong>{proposal.title}</strong></div>}</div></div>
    <section className="card expense-card"><h2>{debit ? 'Formulir Dana Masuk' : 'Formulir Pengeluaran'}</h2><p>{debit ? 'Dana masuk dari negara menambah saldo kas setelah disetujui.' : 'Pastikan nominal tidak melebihi sisa anggaran per item.'}</p>
      {trx?.status === 'REJECTED' && <div className="notice"><strong>Catatan penolakan</strong><ReviewNote review={trx.review} /></div>}
      <form onSubmit={submit}>
        <Field label="No Transaksi"><input name="transaction_number" value={data.transaction_number} onChange={update} required /></Field>
        <Field label="No BKU"><input value={bku ?? 'Otomatis saat disimpan'} readOnly /></Field>
        <Field label="Jenis Transaksi"><select name="transaction_kind" value={data.transaction_kind} onChange={e => setData({ ...data, transaction_kind: e.target.value, ...(e.target.value === 'DEBET' && { researcher_id: '', budget_item_id: '' }) })}>{Object.entries(transactionKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field label="Pengusul"><input name="proposed_by" value={data.proposed_by} onChange={update} required /></Field>
        {!debit && <Field label="Metode Pengadaan"><select name="procurement_method" value={data.procurement_method} onChange={update} required><option value="">Pilih metode pengadaan</option>{procurementMethods.map(method => <option key={method}>{method}</option>)}</select></Field>}
        {!debit && <Field label="Untuk Periset" help={pagu && <>Pagu Periset: {rupiah(researcher.pagu)}<br />Sisa Pagu: {rupiah(pagu.remaining)}<br />Menunggu Verifikasi: {rupiah(pagu.pending)}</>}><select name="researcher_id" value={data.researcher_id ?? ''} required={!trx || isDebit(trx) || trx.researcher_id !== null} onChange={e => setData({ ...data, researcher_id: e.target.value, budget_item_id: trx?.proposal_id != null ? data.budget_item_id : '' })}>
          <option value="">{trx?.researcher_id === null ? '—' : 'Pilih periset dan proposal'}</option>
          {researcherOptions.map(p => <option key={p.id} value={p.id}>{researcherNames.get(p.id)} · {proposalLabels.get(p.proposal_id)}</option>)}
        </select></Field>}
        {!debit && !researcherOptions.length && <p>Belum ada periset. <Link className="text-link" to="/periset">Buka Data Periset</Link></p>}
        <Field label="Tanggal Transaksi"><input name="transaction_date" type="date" value={data.transaction_date} onChange={update} required /></Field>
        {!debit && <Field label="Pos Anggaran Proposal (RAB)" help={balance ? 'Sisa anggaran proposal setelah dikurangi pengajuan yang menunggu verifikasi: ' + rupiah(balance.remaining - balance.pending) : undefined}><select name="budget_item_id" value={data.budget_item_id ?? ''} onChange={update} required><option value="">Pilih Item Anggaran</option>{items.map(b => <option value={b.id} key={b.id}>{b.name} — Sisa {rupiah(available(b, state.transactions, trx?.id))}</option>)}</select></Field>}
        <Field label="Uraian Pengeluaran"><input name="description" value={data.description} onChange={update} placeholder="Contoh: Pembelian bahan kimia X untuk penelitian" required /></Field>
        <Field label="Nominal (Rp)"><input name="amount" type="number" min="1" value={data.amount} onChange={update} placeholder="0" required /></Field>
        <Field label="Link Bukti SPJ (Opsional)" help="URL ke Google Drive atau penyimpanan cloud lainnya."><input type="url" name="spj_link" value={data.spj_link} onChange={update} placeholder="https://" /></Field>
        <Field label="Nama Penerima Uang" help={debit ? 'Jika dikosongkan, akan menggunakan nama pengusul.' : 'Jika dikosongkan, akan menggunakan nama Ketua Riset.'}><input name="recipient_name" value={data.recipient_name} onChange={update} placeholder="Opsional" /></Field>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="form-actions"><Link className="button" to={back}>Batal</Link>{trx?.status !== 'REJECTED' && <button className="button" value="DRAFT" disabled={saving}><Save size={16} /> Simpan Draft</button>}<button className="button primary" value="PENDING" disabled={saving}><Send size={16} /> {trx?.status === 'REJECTED' ? 'Ajukan Ulang' : 'Ajukan Persetujuan'}</button></div>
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
  const [proposalId, setProposalId] = useState('')
  const options = budgetProposalOptions(state.proposals.map(proposal => ({ proposal })))
  return <><PageHeading title="Kartu Kendali Anggaran" subtitle="Detail realisasi anggaran per mata anggaran (RAB)." />
    <div className="filters"><Field label="Proposal"><select value={proposalId} onChange={e => setProposalId(e.target.value)}>
      <option value="">Semua Proposal</option>
      {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
    </select></Field></div>
    <BudgetReportResults proposals={state.proposals} proposalId={proposalId} renderProposal={p => {
      const total = approvedTotal(state.transactions.filter(t=>t.proposal_id===p.id))
      return <section className="card" key={p.id}><div className="card-title"><div><h2>{p.title}</h2><p><code>{p.contract_number || '—'}</code> · Termin 1 OK · Termin 2 OK</p></div><Link className="button" to={transactionLink(p)}>Lihat Transaksi</Link></div><div className="proposal-summary"><div><small>Realisasi Dana (SP2D Terbit)</small><strong>{rupiah(total)}</strong></div><div><small>Sisa Dana (70%)</small><strong>{rupiah(Math.max(0,p.total_fund*.7-total))}</strong></div></div><BudgetTable proposal={p} state={state} /></section>
    }} />
  </>
}
function Approvals({ state }) {
  const [status, setStatus] = useState('')
  const rows = state.transactions.filter(t => t.status !== 'DRAFT' && (!status || t.status === status))
  return <><PageHeading title="Verifikasi Pembayaran" subtitle="Pantau transaksi yang diajukan untuk verifikasi." />
    <div className="filters"><Field label="Status"><select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Semua Status</option>{['PENDING','APPROVED','REJECTED'].map(s=><option key={s} value={s}>{labels[s]}</option>)}</select></Field></div>
    <section className="card"><h2>Kas Umum · Proposal: —</h2><TransactionRows rows={rows.filter(t => t.proposal_id === null)} /></section>
    {state.proposals.map(p => <section className="card" key={p.id}><h2>{p.title}</h2><TransactionRows proposal={p} rows={rows.filter(t => t.proposal_id === p.id)} /></section>)}
  </>
}
function Guide() {
  useEffect(() => {
    let frame
    function scrollToSection() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const id = guideSectionId(location.hash)
        if (id) document.getElementById(id)?.scrollIntoView()
      })
    }
    scrollToSection()
    addEventListener('hashchange', scrollToSection)
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('hashchange', scrollToSection)
    }
  }, [])

  const sections = [
    { title: 'Peran & Hak Akses', Icon: Users, content: <div className="role-cards">
      <div className="card"><CircleUserRound size={24} aria-hidden="true" /><h3>Operator</h3><p>Buka <strong>Manajemen Riset</strong> untuk mengelola proposal, pusat riset, dan periset. Buat transaksi dari <strong>Dashboard</strong>, lalu pantau hasilnya di <strong>Transaksi &amp; Keuangan → Verifikasi Pembayaran</strong>. Menu yang sama memuat Kwitanku. Buka <strong>Laporan &amp; Monitoring</strong> untuk melihat laporan anggaran.</p></div>
      <div className="card"><CheckCircle2 size={24} aria-hidden="true" /><h3>Ketua Divisi</h3><p>Periksa dan putuskan pengajuan dari <strong>Dashboard</strong>. <strong>Daftar Proposal</strong> dan <strong>Laporan &amp; Monitoring → Laporan Diagram</strong> dapat dibuka untuk pemantauan, tanpa mengubah data proposal atau membuat transaksi.</p></div>
    </div> },
    { title: 'Proposal & Pusat Riset', Icon: ClipboardList, content: <div className="card"><ol>
      <li>Masuk ke <strong>Manajemen Riset → Daftar Proposal</strong> dan pilih <strong>Tambah Proposal</strong>. Isi <strong>Judul Proposal</strong>, <strong>Pelaksana</strong> sebagai teks bebas, dan <strong>Pagu Anggaran (Rp)</strong>. Atur jenis, status, dan periode sesuai kebutuhan, lalu pilih <strong>Simpan Proposal</strong>.</li>
      <li>Di halaman yang sama, buka <strong>Kelola Pusat Riset → Tambah Pusat Riset</strong>. Isi nama lalu pilih <strong>Simpan Pusat Riset</strong>. Jika pusat riset sudah tersedia, tidak perlu menambahkannya lagi. Siapkan proposal dan pusat riset sebelum menambah periset.</li>
    </ol></div> },
    { title: 'Data Periset & Pagu', Icon: CircleUserRound, content: <div className="card">
      <p>Buka <strong>Manajemen Riset → Data Periset</strong>. Di <strong>Tambah Periset</strong>, isi nama, pilih <strong>Proposal</strong> dan <strong>Pusat Riset</strong> yang sudah tersedia, lalu isi <strong>Pagu Anggaran (Rp)</strong> dan pilih <strong>Simpan Periset</strong>. Menyimpan proposal tidak otomatis membuat periset.</p>
      <p>Total pagu seluruh periset dalam satu proposal tidak boleh melebihi pagu proposal. Saat mengisi atau mengedit pagu periset, gunakan informasi <strong>Sisa pagu proposal</strong> untuk melihat batas yang masih dapat dialokasikan. <strong>Sisa Pagu</strong> di daftar periset adalah alokasi periset dikurangi Kredit periset yang sudah disetujui.</p>
    </div> },
    { title: 'Tambah Transaksi', Icon: Wallet, content: <div className="card">
      <p>Dari <strong>Dashboard</strong>, pilih <strong>Tambah Transaksi</strong> dan tentukan <strong>Jenis Transaksi</strong>:</p>
      <ul>
        <li><strong>Kredit</strong> untuk pengeluaran. Pilih <strong>Metode Pengadaan</strong>, <strong>Untuk Periset</strong>, dan <strong>Pos Anggaran Proposal (RAB)</strong>. Proposal mengikuti pilihan periset. Periksa pagu periset dan sisa anggaran yang tersedia; pengajuan Kredit yang menunggu verifikasi ikut membatasi nominal yang dapat diajukan pada proposal dan pos terkait.</li>
        <li><strong>Debet</strong> untuk dana masuk. Transaksi dicatat di <strong>Kas Umum</strong> tanpa proposal, periset, pos RAB, atau metode pengadaan.</li>
      </ul>
      <p>Isi <strong>No Transaksi</strong>, <strong>Pengusul</strong>, <strong>Tanggal Transaksi</strong>, uraian, dan nominal. Nama penerima dan <strong>Link Bukti SPJ</strong> bersifat opsional. Sistem membuat <strong>No BKU</strong> saat transaksi disimpan, dengan nomor urut per bulan berdasarkan tanggal transaksi, misalnya <code>001/KAS-BKU/02/2026</code>.</p>
      <p>Pilih <strong>Simpan Draft</strong> untuk melanjutkan nanti atau <strong>Ajukan Persetujuan</strong> untuk mengirimkannya ke Ketua Divisi.</p>
    </div> },
    { title: 'Verifikasi & Pengajuan Ulang', Icon: CheckCircle2, content: <div className="card"><ol>
      <li><strong>Ketua Divisi:</strong> Di <strong>Dashboard → Antrian Verifikasi</strong>, buka <strong>Lihat Detail</strong> pada transaksi <strong>Menunggu Verifikasi</strong>. Periksa jenis transaksi, uraian, nominal, dan bukti SPJ jika tersedia.</li>
      <li>Pilih <strong>Setujui Pengajuan</strong> dan konfirmasi, atau pilih <strong>Tolak Pengajuan</strong> dan isi <strong>Catatan penolakan</strong> yang wajib diisi.</li>
      <li>Untuk menolak pengajuan yang telah disetujui, pilih filter <strong>Disetujui</strong>, buka <strong>Lihat Detail</strong>, lalu pilih <strong>Tolak Pengajuan</strong> dan isi catatan penolakan.</li>
      <li><strong>Operator:</strong> Pantau hasilnya di <strong>Transaksi &amp; Keuangan → Verifikasi Pembayaran</strong>. Buka detail transaksi yang ditolak, baca catatannya, pilih <strong>Perbaiki Pengajuan</strong>, lalu <strong>Ajukan Ulang</strong>. Status kembali ke <strong>Menunggu Verifikasi</strong>.</li>
    </ol></div> },
    { title: 'Saldo Kas & Sisa Anggaran', Icon: ChartNoAxesCombined, content: <div className="card"><ul>
      <li><strong>Menunggu Verifikasi</strong> di Dashboard merangkum jumlah dan total nominal pengajuan Kredit dan Debet, dengan nominal masing-masing ditampilkan terpisah. Draf tidak termasuk.</li>
      <li><strong>Sisa Anggaran</strong> proposal dan <strong>Sisa Pagu</strong> periset berkurang hanya setelah Kredit terkait disetujui. Kredit yang masih menunggu ditampilkan terpisah, bukan sebagai realisasi.</li>
      <li><strong>Saldo Kas</strong> adalah total Debet disetujui dikurangi Kredit disetujui. Hanya transaksi yang dapat dilihat oleh akun yang sedang masuk yang dihitung. Debet yang masih menunggu atau ditolak tidak menambah saldo, dan Debet tidak mengubah pagu proposal atau periset.</li>
    </ul></div> },
    { title: 'Laporan & Monitoring', Icon: FileText, content: <div className="card"><ul>
      <li><strong>Kartu Kendali Anggaran</strong> menampilkan pagu, realisasi, dan sisa per mata anggaran (RAB). Pilih <strong>Semua Proposal</strong> atau satu proposal untuk melihat rinciannya.</li>
      <li><strong>Laporan Diagram</strong> menampilkan pagu dan realisasi, status transaksi, serta tren realisasi bulanan. Pilih <strong>Pusat Riset</strong> untuk mempersempit pilihan <strong>Proposal</strong>. Untuk menyertakan transaksi Kas Umum dalam diagram status, gunakan <strong>Semua Pusat Riset</strong> dan <strong>Semua Proposal</strong>.</li>
    </ul></div> },
    { title: 'Kwitanku', Icon: FileSpreadsheet, content: <div className="card">
      <p>Buka <strong>Transaksi &amp; Keuangan → Kwitanku</strong>. Di <strong>Buat Kwitansi</strong>, unggah invoice, periksa dan validasi data, proses, lalu unduh kwitansi Excel (.xlsx). Gunakan tab <strong>Cek PPN &amp; DPP</strong> untuk menghitung pajak secara terpisah.</p>
      <p>Membuat kwitansi di Kwitanku tidak mengajukan transaksi. Gunakan <strong>Tambah Transaksi</strong> untuk mencatatnya di portal, dan sertakan tautan bukti SPJ jika ada.</p>
    </div> },
  ]

  return <div className="guide">
    <nav aria-label="Daftar isi panduan"><h2>Daftar Isi</h2>
      <a href="#panduan-0"><BookOpen size={15} aria-hidden="true" />Pengenalan</a>
      {sections.map(({ title, Icon }, i) => <a key={title} href={'#panduan-' + (i + 1)}><Icon size={15} aria-hidden="true" />{title}</a>)}
      <div className="guide-version"><small>Panduan Pengguna</small><strong>Pendanaan Riset · SBKU</strong></div>
    </nav>
    <div className="guide-content">
      <section id="panduan-0"><span className="guide-badge">Pendanaan Riset</span><h1>Panduan Pengguna <span>SBKU</span></h1>
        <p>Pelajari cara menyiapkan data riset, mengajukan dan memverifikasi transaksi, serta membaca laporan anggaran. Panduan ini dapat dibuka dari menu profil → <strong>User Guide</strong>.</p>
        <div className="guide-goal"><CircleAlert size={16} aria-hidden="true" /><div><strong>Alur singkat</strong><p>Siapkan proposal dan pusat riset, tambahkan periset, lalu ajukan transaksi. Ketua Divisi memverifikasi pengajuan sebelum dana masuk atau pengeluaran mengubah saldo kas.</p></div></div>
      </section>
      {sections.map(({ title, Icon, content }, i) => <section id={'panduan-' + (i + 1)} key={title}>
        <h2><Icon size={22} aria-hidden="true" />{title}</h2>{content}
      </section>)}
    </div></div>
}
const settingsNav = [['profile', 'Profile'], ['password', 'Password'], ['appearance', 'Appearance']]
function Settings({ path, state, theme, setTheme, changePassword }) {
  const user = state.auth.user
  return <><PageHeading title="Settings" subtitle="Manage your profile and account settings" />
    <div className="settings"><nav>{settingsNav.map(([slug, label]) => <Link key={slug} to={'/settings/' + slug} className={path.endsWith('/' + slug) ? 'selected' : ''}>{label}</Link>)}</nav>
      <section>
        {path.endsWith('/profile') && <><h2>Profile information</h2><p>Hubungi administrator untuk mengubah profil.</p>
          <dl className="proposal-summary"><div><dt>Nama</dt><dd>{user.name}</dd></div><div><dt>Alamat email</dt><dd>{user.email}</dd></div></dl></>}
        {path.endsWith('/password') && <PasswordSettings changePassword={changePassword} />}
        {path.endsWith('/appearance') && <><h2>Appearance settings</h2><p>Update your account's appearance settings</p>
          <div className="theme segmented">{[['light',Sun],['dark',Moon],['system',Monitor]].map(([option,Icon]) => <button key={option} className="button" aria-pressed={theme === option} onClick={() => setTheme(option)}><Icon size={16} /> {option}</button>)}</div></>}
      </section>
    </div>
  </>
}

function PasswordSettings({ changePassword }) {
  const [pending, setPending] = useState(false)
  async function submit(e) {
    e.preventDefault()
    if (pending) return
    const form = e.currentTarget
    const values = new FormData(form)
    setPending(true)
    try {
      await changePassword(values.get('password'), values.get('confirmation'))
      form.reset()
      toast.success('Kata sandi berhasil diubah.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  return <><h2>Password settings</h2><p>Ubah kata sandi akun Anda. Gunakan minimal {minPasswordLength} karakter.</p>
    <form onSubmit={submit} noValidate aria-busy={pending}>
      <Field label="Kata sandi baru"><input type="password" name="password" autoComplete="new-password" minLength={minPasswordLength} required disabled={pending} /></Field>
      <Field label="Konfirmasi kata sandi baru"><input type="password" name="confirmation" autoComplete="new-password" required disabled={pending} /></Field>
      <button className="button primary" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Ubah kata sandi'}</button>
    </form>
  </>
}

createRoot(document.getElementById('root')).render(<><App api={dfri} /><ActionToaster /></>)
