import React, { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import toast from 'react-hot-toast'
import KapusProfile from './KapusProfile.jsx'
import { ArrowLeft, Bell, BookOpen, Building2, ChartNoAxesCombined, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleUserRound, ClipboardList, Eye, EyeOff, FileSpreadsheet, FileText, History, LockKeyhole, LogIn, Mail, Monitor, Moon, Plus, Printer, RefreshCcw, Save, Search, Send, Shield, Sun, Users, Wallet } from 'lucide-react'
import { approvedTotal, available, budgetSummary, canAccessRoute, canManageResearchData, canManageResearchers, canManageTransactions, canReviewTransaction, canVerifyTransaction, dateLabel, hasFullAccess, isCenterRole, isKapus, isPic, managesResearcher, proposalBudgetItems, reviewsResearcher, rupiah, types } from './demo.mjs'
import { dfri } from './supabase.mjs'
import { minPasswordLength, proposalStatuses, researcherAllowance, researcherBudget, researcherNamesById } from './dfri-data.mjs'
import { STANDARD_RAB_ITEMS, budgetItemForJenis, defaultRabItems, nextStandardRabName, rabNameOptions, standardJenis, standardRabIndex } from './rab-items.mjs'
import GooeyNav from './gooey-nav/GooeyNav.jsx'
import { activeNavIndex, isNavRoute } from './nav-route.mjs'
import { ActionToaster, useActionConfirmation } from './action-toast.jsx'
import { budgetPercent, budgetProposalOptions, dashboardBudget, filterBudgetRows, fundedCenters, researchCenterBudgets, proposalBudgetBreakdown, researcherBudgetRows, stateForOwnResearch, stateForResearchBudget, stateForResearchScope } from './dashboard-budget.mjs'
import { BudgetReportResults } from './budget-report.mjs'
import { fiscalYearOptions, stateForFiscalYear } from './fiscal-year.mjs'
import { fundingLabel, fundingOptions, fundingTypesForYear } from './funding-types.mjs'
import { chartsReportPath } from './report-charts.mjs'
import { realizationRecapPath } from './realization-recap.mjs'
import { cashBalanceThrough, isDebit, largeDebit, procurementMethods, transactionKinds } from './transaction-ledger.mjs'
import { markNotificationsRead, readNotificationIds, rpdNotifications, selectNotificationSnapshot, transactionNotifications } from './transaction-notifications.mjs'
import { RocketLoader } from './rocket-loader.mjs'
import RupiahInput from './RupiahInput.jsx'
import { filterResearchers, researcherCenterOptions, researcherOptionLabels, researcherWithKode, researchersInCenter } from './researcher-filter.mjs'
import { linkedResearcherFields, sortedTimProgramPeople, timProgramPersonLabel, timProgramStatus, timProgramSummaryLines } from './tim-program.mjs'
import { guideSectionId, normalizeGuidePath } from './user-guide.mjs'
import { roleLabel } from './accounts.mjs'
import { handoffToken, timProgramHandoffPath, timProgramLoginUrl, timProgramWebUrl } from './tim-program-login.mjs'
import { isChunkLoadError, reloadOnceForStaleChunk } from './stale-chunk.mjs'
import KwitansiSettings from './KwitansiSettings.jsx'
import '@fontsource-variable/roboto-condensed'
import '@fontsource-variable/source-serif-4'
import '@fontsource-variable/source-code-pro'
import './style.css'

const Kwitanku = lazy(() => import('./kwitanku/Workspace.jsx'))
const PurchaseRekap = lazy(() => import('./PurchaseRekap.jsx'))
const RpdSignatureStatus = lazy(() => import('./RpdSignatureStatus.jsx'))
const ChartsReport = lazy(() => import('./ChartsReport.jsx'))
const BudgetTrendChart = lazy(() => import('./BudgetTrendChart.jsx'))
const RpdRequests = lazy(() => import('./RpdRequests.jsx'))
const SppdRequests = lazy(() => import('./SppdRequests.jsx'))
const SppdRekap = lazy(() => import('./SppdRekap.jsx'))
const RealizationRecap = lazy(() => import('./RealizationRecap.jsx'))
const AccountManagement = lazy(() => import('./AccountManagement.jsx'))
const FundingTypes = lazy(() => import('./FundingTypes.jsx'))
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
// Tombol ke Web Program (Tim Program) muncul hanya jika VITE_TIM_PROGRAM_WEB_URL diisi.
const timProgramWeb = timProgramWebUrl(import.meta.env.VITE_TIM_PROGRAM_WEB_URL)
// Token dari Web Program dibaca sekali saat halaman dimuat, lalu langsung dihapus dari address bar.
const initialHandoff = location.pathname === timProgramHandoffPath ? { token: handoffToken(location.hash) } : null
if (initialHandoff) history.replaceState(null, '', timProgramHandoffPath)

const proposalLink = p => '/proposals/' + p.id
const transactionLink = p => p ? proposalLink(p) + '/transactions' : '/transactions'
const sppdRekapLink = trx => '/transactions/sppd?sppd=' + trx.sppd_request_id
const titles = {
  '/dashboard': 'Dashboard', '/proposals': 'Daftar Proposal Riset', '/transactions/approvals': 'Verifikasi Pembayaran',
  '/rpd': 'Data RPD Periset', '/purchases': 'Rekap Pembelian', '/transactions/rpd': 'Pengajuan RPD', '/sppd': 'Pengajuan SPPD', '/transactions/sppd': 'Rekap SPPD',
  '/reports/budget-card': 'Kartu Kendali Anggaran', [chartsReportPath]: 'Laporan Diagram', [realizationRecapPath]: 'Rekap Realisasi', '/user-guide': 'Panduan Pengguna',
  '/settings/profile': 'Profile settings', '/settings/password': 'Password settings', '/settings/appearance': 'Appearance settings',
  '/kwitanku': 'Kwitanku',
  '/periset': 'Data Periset', '/transactions/create': 'Tambah Transaksi', '/accounts': 'Kelola Akun', '/jenis-anggaran': 'Jenis Anggaran', '/pengaturan-kwitansi': 'Pengaturan Kwitansi',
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
  const [handoff, setHandoff] = useState(initialHandoff)
  useEffect(() => api?.subscribe(setUser), [api])
  if (!api) return <ConnectionStatus error="Atur VITE_SUPABASE_URL dan VITE_SUPABASE_PUBLISHABLE_KEY untuk membuka demo." />
  if (handoff) return <TimProgramHandoff api={api} token={handoff.token} done={() => setHandoff(null)} />
  if (user === undefined) return <ConnectionStatus />
  if (!user) return <Login signin={api.signIn} />
  return <Workspace key={user.id} api={api} user={user} />
}
function TimProgramHandoff({ api, token, done }) {
  const [error, setError] = useState('')
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    api.signInWithTimProgram(token)
      .then(() => { go('/', true); done() })
      .catch(err => setError(err.message))
  }, [api, token, done])
  if (!error) return <ConnectionStatus />
  return <SiteFrame brandPath="/login"><main><section className="card review-queue">
    <h1>Masuk dengan akun Tim Program</h1>
    <p className="error" role="alert">{error}</p>
    <div className="actions">
      {timProgramWeb && <a className="button primary" href={timProgramWeb}>Kembali ke Web Program</a>}
      <button type="button" className="button" onClick={() => { go('/login', true); done() }}>Masuk dengan email</button>
    </div>
  </section></main></SiteFrame>
}
function Workspace({ api, user }) {
  const [path, setPath] = useState(() => normalizeGuidePath(location.pathname))
  const [state, setState] = useState(null)
  const [notificationSnapshot, setNotificationSnapshot] = useState({ generation: 0, transactions: [], rpdRequests: [] })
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
    setNotificationSnapshot(current => selectNotificationSnapshot(current, generation, next.transactions, next.rpdRequests))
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
        const [transactions, rpdRequests] = await Promise.all([
          api.loadNotificationTransactions(), api.loadNotificationRpdRequests(),
        ])
        if (active) setNotificationSnapshot(current => selectNotificationSnapshot(current, generation, transactions, rpdRequests))
      } catch {
        return
      }
    }
    const scheduleRefresh = () => {
      if (!active) return
      clearTimeout(timer)
      timer = setTimeout(() => void refreshNotifications(), 150)
    }
    const unsubscribeTransactions = api.subscribeToTransactions(scheduleRefresh)
    const unsubscribeRpdRequests = api.subscribeToRpdRequests(scheduleRefresh)
    const unsubscribePurchaseItems = api.subscribeToPurchaseItems ? api.subscribeToPurchaseItems(() => { void refresh(() => active) }) : undefined
    const unsubscribeRpdSignatures = api.subscribeToRpdSignatureStatus ? api.subscribeToRpdSignatureStatus(() => { void refresh(() => active) }) : undefined
    const unsubscribeSppd = api.subscribeToSppdRequests ? api.subscribeToSppdRequests(() => { void refresh(() => active) }) : undefined
    const unsubscribeSppdRekap = api.subscribeToSppdRekap ? api.subscribeToSppdRekap(() => { void refresh(() => active) }) : undefined
    const interval = setInterval(scheduleRefresh, 60_000)
    window.addEventListener('focus', scheduleRefresh)
    return () => {
      active = false
      unsubscribeTransactions()
      unsubscribeRpdRequests()
      unsubscribePurchaseItems?.()
      unsubscribeRpdSignatures?.()
      unsubscribeSppd?.()
      unsubscribeSppdRekap?.()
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
    try { const value = await action(api); await reload(); return value }
    finally { mutation.current = false; setSaving(false) }
  }
  useEffect(() => {
    localStorage.setItem('dfri-demo-theme', theme)
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    const home = role === 'program' ? '/proposals' : '/dashboard'
    if (role && (path === '/' || path === '/login' || !canAccessRoute(role, path))) go(home, true)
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
  if (reviewId) {
    const submission = state.transactions.find(t => t.id === Number(reviewId) && t.status !== 'DRAFT')
    const research = state.proposals.find(p => p.id === submission?.proposal_id)
    if (submission) {
      heading = 'Detail Pengajuan'
      page = <ReviewDetail key={path} proposal={research} trx={submission} {...props} />
    }
  } else if (path === '/dashboard') page = role === 'researcher' ? <ResearcherDashboard state={state} /> : <Dashboard state={state} />
  else if (path === '/periset') page = <Researchers {...props} />
  else if (path === '/jenis-anggaran') page = <Suspense fallback={<RocketLoader />}><FundingTypes state={state} write={write} saving={saving} /></Suspense>
  else if (path === '/pengaturan-kwitansi') page = <KwitansiSettings state={state} api={api} write={write} saving={saving} />
  else if (path === '/accounts') page = <Suspense fallback={<RocketLoader />}><AccountManagement state={state} api={api} write={write} saving={saving} /></Suspense>
  else if (path === '/rpd') page = <Suspense fallback={<RocketLoader />}><RpdRequests state={state} api={api} write={write} saving={saving} /></Suspense>
  else if (path === '/sppd') page = <Suspense fallback={<RocketLoader />}><SppdRequests state={state} write={write} saving={saving} /></Suspense>
  else if (path === '/transactions/rpd') page = <Suspense fallback={<RocketLoader />}><RpdSignatureStatus state={state} api={api} write={write} saving={saving} /></Suspense>
  else if (path === '/transactions/sppd') page = <Suspense fallback={<RocketLoader />}><SppdRekap state={state} api={api} write={write} saving={saving} /></Suspense>
  else if (path === '/purchases') page = <Suspense fallback={<RocketLoader />}><PurchaseRekap state={state} api={api} write={write} saving={saving} /></Suspense>
  else if (path === '/transactions/create') page = <TransactionForm key={path} {...props} />
  else if (cashMatch && (!cashMatch[1] || cash)) {
    heading = cash ? (cashMatch[2] ? 'Edit Transaksi' : 'Detail Transaksi') : 'Transaksi Kas Umum'
    page = cashMatch[2] ? <TransactionForm key={path} trx={cash} {...props} />
      : cash ? <TransactionDetail trx={cash} state={state} /> : <Transactions {...props} />
  }
  else if (path === '/proposals') page = <ProposalList {...props} />
  else if (path === '/reports/budget-card') page = <BudgetReport state={state} />
  else if (path === realizationRecapPath) page = <Suspense fallback={<RocketLoader />}><RealizationRecap state={state} /></Suspense>
  else if (path === chartsReportPath) page = <Suspense fallback={<RocketLoader />}><ChartsReport state={state} /></Suspense>
  else if (path === '/transactions/approvals') page = <Approvals state={state} role={role} />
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
      page = trx ? <TransactionDetail proposal={proposal} trx={trx} state={state} /> : <Transactions proposal={proposal} {...props} />
    }
  }
  document.title = heading + ' — ' + portalName
  return <Shell path={path} heading={heading} notificationTransactions={notificationSnapshot.transactions}
    notificationRpdRequests={notificationSnapshot.rpdRequests} {...props}><PageBoundary key={path}>{page || <><h1>{heading}</h1><Link to="/dashboard">Kembali ke Dashboard</Link></>}</PageBoundary></Shell>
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
const reloadForStaleChunk = () => reloadOnceForStaleChunk(window.sessionStorage, Date.now(), () => window.location.reload())
// File halaman dari deploy lama gagal dimuat: muat ulang sekali agar browser mengambil versi terbaru.
window.addEventListener('vite:preloadError', event => { if (reloadForStaleChunk()) event.preventDefault() })
// Kesalahan saat menampilkan halaman diganti pesan dan tombol muat ulang, bukan layar putih.
class PageBoundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) { if (isChunkLoadError(error)) reloadForStaleChunk() }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return <section className="card page-error" role="alert">
      <h2>Halaman tidak dapat ditampilkan</h2>
      <p>{isChunkLoadError(error) ? 'Aplikasi baru saja diperbarui. Muat ulang halaman untuk memakai versi terbaru.' : 'Terjadi kesalahan saat menampilkan halaman ini. Muat ulang halaman; jika masih terjadi, hubungi admin.'}</p>
      <button className="button primary" type="button" onClick={() => window.location.reload()}><RefreshCcw size={16} aria-hidden="true" />Muat ulang halaman</button>
    </section>
  }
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
    {timProgramWeb && <>
      <p className="login-divider"><span>atau</span></p>
      <a className="button login-tim-program" href={timProgramLoginUrl(timProgramWeb)}>Masuk dengan akun Tim Program</a>
    </>}
  </section></main></SiteFrame>
}
const navGroups = [
  ['Manajemen Riset', ClipboardList, [['Daftar Proposal', '/proposals'], ['Jenis Anggaran', '/jenis-anggaran'], ['Data Periset', '/periset'], ['Data RPD', '/rpd'], ['Pengajuan SPPD', '/sppd'], ['Kelola Akun', '/accounts']]],
  ['Transaksi & Keuangan', Wallet, [['Verifikasi Pembayaran', '/transactions/approvals'], ['Pengajuan RPD', '/transactions/rpd'], ['Rekap Pembelian', '/purchases'], ['Pengaturan Kwitansi', '/pengaturan-kwitansi'], ['Rekap SPPD', '/transactions/sppd'], ['Kwitanku', '/kwitanku']]],
  ['Laporan & Monitoring', ChartNoAxesCombined, [['Kartu Kendali Anggaran', '/reports/budget-card'], ['Laporan Diagram', chartsReportPath], ['Rekap Realisasi', realizationRecapPath]]],
]
function navLink(label, href, path) {
  return { label, href, current: path === href, onClick: navigateLink(href) }
}
function NotificationBell({ transactions, rpdRequests, role, userId, researcherId, picState }) {
  const storageKey = 'dfri-notifications-read:' + userId
  const [read, setRead] = useState(() => readNotificationIds(window.localStorage, storageKey))
  const notices = [...transactionNotifications(transactions, role, userId, picState), ...rpdNotifications(rpdRequests, role, userId, researcherId)]
    .sort((a, b) => b.order - a.order || b.transactionId - a.transactionId)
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
function Shell({ path, heading, state, signout, role, notificationTransactions, notificationRpdRequests, children }) {
  const isProgram = role === 'program'
  const isResearcher = role === 'researcher'
  const centerRole = isCenterRole(role)
  const user = state.auth.user
  const researcherId = state.researchers.find(row => row.profile_id === user.id)?.id
  const groups = navGroups.flatMap(([label, Icon, entries]) => {
    const links = hasFullAccess(role) ? entries : entries.filter(([, href]) => canAccessRoute(role, href) && (centerRole || href !== '/proposals'))
    return links.length ? [{
      label: <>{label}<ChevronDown size={14} aria-hidden="true" /></>,
      route: path,
      routes: links.map(([, href]) => href),
      submenu: <div className="popover">{links.map(([name, href]) => <Link key={href} to={href} className={isNavRoute(path, href) ? 'selected' : ''} aria-current={path === href ? 'page' : undefined}><Icon size={15} aria-hidden="true" />{name}</Link>)}</div>,
    }] : []
  })
  const items = isProgram ? [navLink('Daftar Proposal', '/proposals', path), ...groups]
    : isResearcher ? [navLink('Dashboard', '/dashboard', path), navLink('Daftar Proposal', '/proposals', path), ...groups]
    : [navLink('Dashboard', '/dashboard', path), ...groups]
  const navigation = <GooeyNav items={items} activeIndex={activeNavIndex(path, items)} label="Navigasi utama" className="site-nav" theme="light"
    color="#1e3a7b" activeTextColor="#fff" colors={['#1e3a7b', '#a7202b', '#c64152']} size="sm" spread={21} />
  const picCenter = centerRole ? state.centers.find(center => center.id === state.picCenterId)?.name : null
  const roleName = picCenter ? roleLabel(role) + ' • ' + picCenter : roleLabel(role)
  const account = <>
    {timProgramWeb && <a className="button site-switch" href={timProgramWeb}>Web Program</a>}
    <NotificationBell transactions={notificationTransactions} rpdRequests={notificationRpdRequests}
      role={role} userId={user.id} researcherId={researcherId} picState={centerRole ? state : null} />
    <details key={path} className="user-menu" name="site-menu">
      <summary className="avatar" aria-label={user.name}><CircleUserRound size={27} aria-hidden="true" /></summary>
      <div className="popover">
        <div className="account-info"><strong>{user.name}</strong><small>{role === 'operator' ? roleName + ' • ' + user.organization.name : roleName}</small></div>
        <Link to="/user-guide">User Guide</Link>{(hasFullAccess(role) || isResearcher || centerRole) && <Link to="/settings/profile">Settings</Link>}<button onClick={signout}>Log out</button>
      </div>
    </details>
  </>
  return <SiteFrame brandPath={isProgram ? '/proposals' : '/dashboard'} navigation={navigation} account={account}>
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
  return <div><TransactionNumbers trx={trx} /><small>Jenis: {transactionKinds[trx.transaction_kind] ?? 'Kredit'}</small><small>Metode Pengadaan: {trx.procurement_method ?? '—'}</small>{!isDebit(trx) && <small>Jenis Belanja: {trx.jenis_belanja ?? '—'}</small>}<small>Pengusul: {trx.proposed_by ?? '—'}</small></div>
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
    <div className="dashboard-intro-text"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{description}</p></div>
    {children}
  </section>
}
// Transactions created from Rekap SPPD are changed there; this points verifiers to its documents.
function SppdOrigin({ trx }) {
  if (trx.sppd_request_id == null) return null
  return <p className="notice">Transaksi ini adalah realisasi SPPD #{trx.sppd_request_id}. Kwitansi dan dokumen pendukungnya ada di <Link className="text-link" to={sppdRekapLink(trx)}>Rekap SPPD</Link>; perubahan nominal dilakukan dari sana.</p>
}
// Debet has no pagu limit; a very large one is usually a typo (extra zeros).
function largeDebitMessage(large) {
  if (!large) return ''
  return 'Nominal Debet ' + rupiah(large.amount) + (large.overPagu ? ' lebih besar dari total pagu semua proposal (' + rupiah(large.totalPagu) + ').' : ' sangat besar.') + ' Debet langsung menambah Saldo Kas setelah disetujui; pastikan jumlah nolnya benar.'
}
function ReviewDetail({ proposal, trx, state, write, saving }) {
  const confirmAction = useActionConfirmation()
  const rejectionNote = useRef('')
  async function decide(status) {
    const rejecting = status === 'REJECTED'
    const confirmed = await confirmAction(rejecting
      ? { title: 'Tolak pengajuan ini?', detail: 'Catatan ini akan ditampilkan kepada operator agar pengajuan dapat diperbaiki.', label: 'Tolak Pengajuan', destructive: true, noteLabel: 'Catatan penolakan', initialNote: rejectionNote.current }
      : { title: 'Setujui pengajuan ini?', detail: [trx.description, largeDebitMessage(largeDebit(trx, state.proposals))].filter(Boolean).join(' — '), label: 'Setujui Pengajuan' })
    if (!confirmed) return
    if (rejecting) rejectionNote.current = confirmed.note
    try {
      await write(api => api.reviewTransaction(state, trx.id, status, confirmed.note))
      if (rejecting) rejectionNote.current = ''
      toast.success(rejecting ? 'Pengajuan ditolak.' : 'Pengajuan disetujui.')
    } catch (err) { toast.error(err.message) }
  }
  const proofUrl = /^https?:\/\//i.test(trx.spj_link) ? trx.spj_link : null
  const canReview = canVerifyTransaction(state, trx)
  const ownSubmission = trx.created_by === state.auth.user.id
  return <>
    <PageHeading title="Detail Pengajuan" subtitle={proposal ? proposal.researcher_name + ' · ' + proposal.title : 'Kas Umum · Proposal: —'}><Link className="button" to="/dashboard">Kembali ke Antrian</Link></PageHeading>
    <section className="card review-queue">
      <div className="card-title"><h2>{trx.description}</h2><Status value={trx.status} /></div>
      <dl className="proposal-summary"><div><dt>Tanggal Transaksi</dt><dd>{dateLabel(trx.transaction_date)}</dd></div><div><dt>Nominal</dt><dd>{rupiah(trx.amount)}</dd></div><div><dt>Pos Anggaran</dt><dd>{proposal ? proposalBudgetItems(proposal).find(b => b.id === trx.budget_item_id)?.name ?? '—' : '—'}</dd></div><div><dt>Penerima</dt><dd>{trx.recipient_name}</dd></div><div><dt>Bukti SPJ</dt><dd>{proofUrl ? <a className="text-link" href={proofUrl} target="_blank" rel="noreferrer">Buka bukti SPJ</a> : 'Tidak ada tautan'}</dd></div></dl>
      <TransactionMetadata trx={trx} />
      <ReviewNote review={trx.review} />
      <SppdOrigin trx={trx} />
      {!canReview && <p className="notice">{ownSubmission ? 'Akun yang mengajukan transaksi tidak dapat memverifikasi pengajuannya sendiri.' : 'PIC hanya dapat memverifikasi transaksi periset di pusat risetnya.'}</p>}
      {canReview && canReviewTransaction(trx.status, 'REJECTED') && <div className="form-actions">
        <button type="button" className="button danger-text" disabled={saving} onClick={() => decide('REJECTED')}>Tolak Pengajuan</button>
        {canReviewTransaction(trx.status, 'APPROVED') && <button type="button" className="button primary" disabled={saving} onClick={() => decide('APPROVED')}><CheckCircle2 size={16} /> Setujui Pengajuan</button>}
      </div>}
    </section>
  </>
}
function ProposalBudgetBreakdown({ state, scopeLabel }) {
  const breakdown = proposalBudgetBreakdown(state)
  return <section className="card research-budget proposal-breakdown" aria-labelledby="proposal-breakdown-heading">
    <div className="research-budget-heading"><div><h2 id="proposal-breakdown-heading">Pembagian Pagu Proposal (RAB)</h2><p>Pos RAB yang diinput operator pada proposal. Kolom digunakan dan menunggu hanya menghitung transaksi milik <strong>{scopeLabel}</strong>.</p></div></div>
    {breakdown.length ? breakdown.map(({ proposal, proposalCeiling, researcherFunds, items, unassigned }) => {
      const totalRealized = items.reduce((sum, item) => sum + item.realized, unassigned?.realized ?? 0)
      const totalPending = items.reduce((sum, item) => sum + item.pending, unassigned?.pending ?? 0)
      return <div className="proposal-breakdown-item" key={proposal.id}>
        <div className="proposal-breakdown-title">
          <div><strong>{proposal.title}</strong><small>{proposal.contract_number || '—'} · {proposal.researcher_name}</small></div>
          <div className="proposal-breakdown-pills"><span className="budget-pill">Pagu proposal {rupiah(proposalCeiling)}</span><span className="budget-pill budget-pill--ceiling">Dana periset {rupiah(researcherFunds)}</span></div>
        </div>
        <Table headers={['Pos Anggaran', 'Pagu Pos', 'Porsi Proposal', 'Digunakan', labels.PENDING, 'Progres']}>
          {items.map(item => <tr key={item.id}>
            <td>{item.name}</td><td><code>{rupiah(item.amount)}</code></td><td>{budgetPercent(item.amount, proposalCeiling)}</td>
            <td><code>{rupiah(item.realized)}</code></td><td>{item.pending ? <code className="budget-pill budget-pill--pending">{rupiah(item.pending)}</code> : '—'}</td>
            <td><div className="budget-progress"><progress aria-label={'Penggunaan pos ' + item.name} value={Math.min(item.realized, item.amount)} max={item.amount > 0 ? item.amount : 1} /><span>{budgetPercent(item.realized, item.amount)}</span></div></td>
          </tr>)}
          {unassigned && <tr><td><em>Tanpa pos RAB</em></td><td>—</td><td>—</td><td><code>{rupiah(unassigned.realized)}</code></td><td>{unassigned.pending ? <code className="budget-pill budget-pill--pending">{rupiah(unassigned.pending)}</code> : '—'}</td><td>—</td></tr>}
          <tr className="proposal-breakdown-total"><td>Total</td><td><code>{rupiah(proposalCeiling)}</code></td><td>100%</td><td><code>{rupiah(totalRealized)}</code></td><td>{totalPending ? <code>{rupiah(totalPending)}</code> : '—'}</td><td /></tr>
        </Table>
      </div>
    }) : <p className="empty">Belum ada proposal untuk pilihan ini.</p>}
  </section>
}
function ResearchBudget({ state, fiscalYear, trendYear, scopeLabel, cashAmount }) {
  const [search, setSearch] = useState('')
  const [proposalId, setProposalId] = useState('')
  const { rows: proposalRows, totals, pendingSubmissions, researcherCount } = dashboardBudget(state)
  const rows = researcherBudgetRows(state)
  const filtered = filterBudgetRows(rows, search, proposalId)
  const researcherCountLabel = rows.length && rows.every(({ proposal }) => proposal.proposal_status === 'ACTIVE') ? 'periset aktif' : 'periset'
  const proposalBudget = scopeLabel && state.proposalBudget
  const stats = [
    proposalBudget
      ? ['Total Pagu Anggaran', 'proposal', Wallet, proposalRows.length + ' Proposal', proposalBudget.ceiling, 'Sisa pagu proposal ' + rupiah(proposalBudget.remaining) + ' setelah realisasi disetujui.']
      : ['Total Pagu Anggaran', 'ceiling', Wallet, proposalRows.length + ' Proposal', totals.ceiling],
    ...proposalBudget ? [['Dana Didapat Periset', 'ceiling', Wallet, researcherCount + ' Periset', totals.ceiling, 'Sisa dana periset ' + rupiah(totals.remaining) + ' setelah realisasi disetujui.']] : [],
    ['Total Terealisasi', 'realized', ChartNoAxesCombined, budgetPercent(totals.realized, totals.ceiling) + ' Serapan', totals.realized, 'Hanya transaksi Kredit yang sudah diverifikasi dan disetujui.'],
    ['Total Sisa Anggaran', 'remaining', ClipboardList, budgetPercent(totals.remaining, totals.ceiling) + ' Tersedia', totals.remaining, proposalBudget && 'Dana didapat periset dikurangi total terealisasi.'],
    [labels.PENDING, 'pending', History, pendingSubmissions.count + ' Pengajuan', pendingSubmissions.credit + pendingSubmissions.debit, 'Belum masuk total terealisasi sampai disetujui.'],
    ['Total Periset', 'researchers', Users, null, researcherCount],
  ]
  return <>
    {scopeLabel && <p className="budget-scope" role="status"><Users size={15} aria-hidden="true" /> Ringkasan anggaran untuk <strong>{scopeLabel}</strong></p>}
    <section className={'dashboard-stats dashboard-stats--with-researchers' + (proposalBudget ? ' dashboard-stats--scoped' : '')} aria-label={'Ringkasan anggaran dan periset' + (scopeLabel ? ' · ' + scopeLabel : '')}>
      {stats.map(([label, key, Icon, badge, amount, note]) => <div className="card stat-card" key={key}>
        <div className="stat-card-top"><span className="stat-icon"><Icon size={19} aria-hidden="true" /></span>{badge && <span className={'budget-pill budget-pill--' + key}>{badge}</span>}</div>
        <span>{label}</span><strong>{key === 'researchers' ? amount.toLocaleString('id-ID') : rupiah(amount)}</strong>
        {key === 'pending' && <small>Kredit {rupiah(pendingSubmissions.credit)} · Debet {rupiah(pendingSubmissions.debit)}</small>}
        {note && <small>{note}</small>}
      </div>)}
    </section>
    {scopeLabel && <ProposalBudgetBreakdown state={state} scopeLabel={scopeLabel} />}
    <section className="card stat-card"><h2>Saldo Kas</h2><strong>{rupiah(cashAmount)}</strong><small>Debet disetujui dikurangi Kredit disetujui sampai akhir TA {fiscalYear}, termasuk Kas Umum dan semua jenis anggaran; bukan saldo rekening bank. Sama dengan Saldo Kas Akhir di Rekap Realisasi.{scopeLabel && ' Tidak dihitung per pusat riset.'}</small></section>
    {trendYear && <Suspense fallback={<section className="card report-empty" role="status">Memuat grafik anggaran…</section>}><BudgetTrendChart state={state} fiscalYear={trendYear} scopeLabel={scopeLabel} /></Suspense>}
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
          <td><code>{rupiah(ceiling)}</code></td><td><code>{rupiah(proposal.proposal_total_fund ?? proposal.total_fund)}</code></td><td><code>{rupiah(realized)}</code></td>
          <td>{pending ? <code className="budget-pill budget-pill--pending">{rupiah(pending)}</code> : '—'}</td>
          <td><code>{rupiah(remaining)}</code></td>
          <td><div className="budget-progress"><progress aria-label={'Realisasi ' + researcherLabel + ' · ' + proposal.title} value={realized} max={ceiling > 0 ? ceiling : 1} /><span>{budgetPercent(realized, ceiling)}</span></div></td>
        </tr>) : <tr><td colSpan="7" className="empty">{rows.length ? 'Tidak ada periset yang cocok.' : 'Belum ada data periset.'}</td></tr>}
      </Table>
      <div className="research-budget-footer"><span role="status">Menampilkan {filtered.length} dari {rows.length} {researcherCountLabel}</span><span>Tahun Anggaran {fiscalYear}</span></div>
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
  // PIC membuka daftar pada pusat risetnya; periset pusat lain tetap terlihat tanpa tombol ubah.
  const [filterCenterId, setFilterCenterId] = useState(() => isCenterRole(state.role) && state.researchers.some(row => row.pusat_riset_id === state.picCenterId) ? String(state.picCenterId) : '')
  const [filterResearcherId, setFilterResearcherId] = useState('')
  const [personId, setPersonId] = useState('')
  const [syncSummary, setSyncSummary] = useState(null)
  const nameInput = useRef(null)
  const proposal = state.proposals.find(p => p.id === Number(proposalId))
  const timProgram = state.timProgramAvailable ? timProgramStatus(state.timProgramPeople, state.researchers) : null
  const people = state.timProgramAvailable ? sortedTimProgramPeople(state.timProgramPeople) : []
  const person = people.find(row => row.id === personId)
  const linked = linkedResearcherFields(person, proposal)
  const allowance = proposal && researcherAllowance(proposal, state.researchers, editing)
  function edit(researcher) {
    setEditing(researcher?.id ?? null)
    setProposalId(researcher?.proposal_id ?? '')
    setPagu(researcher?.pagu ?? '')
    setPersonId(researcher?.tim_program_id ?? '')
    setError('')
  }
  const centers = new Map(state.centers.map(center => [center.id, center.name]))
  const proposalOptions = budgetProposalOptions(state.proposals.map(proposal => ({ proposal })))
  const proposals = new Map(proposalOptions.map(({ id, label }) => [id, label]))
  const researcherNames = researcherNamesById(state.researchers)
  const centerOptions = researcherCenterOptions(state.researchers, state.centers)
  const researcherLabels = researcherOptionLabels(state.researchers, state.centers)
  const centerResearchers = researchersInCenter(state.researchers, filterCenterId)
    .slice().sort((a, b) => researcherNames.get(a.id).localeCompare(researcherNames.get(b.id), 'id'))
  const listedResearchers = filterResearchers(state.researchers, { centerId: filterCenterId, researcherId: filterResearcherId })
  const listedTotals = listedResearchers.reduce((totals, researcher) => ({
    pagu: totals.pagu + Number(researcher.pagu || 0),
    remaining: totals.remaining + researcherBudget(researcher, state.transactions).remaining,
  }), { pagu: 0, remaining: 0 })
  const filtering = Boolean(filterCenterId || filterResearcherId)
  // Operator/admin mengelola semua periset; PIC hanya periset dan proposal yang mendanai pusat risetnya.
  const manage = canManageResearchers(state.role)
  const picRole = isPic(state.role)
  const formProposalOptions = picRole ? proposalOptions.filter(({ id }) => {
    const row = state.proposals.find(item => item.id === id)
    return !row?.pusat_riset_ids?.length || row.pusat_riset_ids.includes(state.picCenterId)
  }) : proposalOptions
  const formCenters = state.centers.filter(center => (!proposal?.pusat_riset_ids?.length || proposal.pusat_riset_ids.includes(center.id))
    && (!picRole || center.id === state.picCenterId))
  async function change(action, success, form = false) {
    setError('')
    try { await write(action); toast.success(success); return true }
    catch (err) { if (form) setError(err.message); toast.error(err.message); return false }
  }
  return <>
    <PageHeading title="Data Periset" subtitle={isKapus(state.role) ? 'Periset di pusat riset Anda (hanya dapat dilihat).' : picRole ? 'Kelola periset di pusat riset Anda. Periset pusat riset lain hanya dapat dilihat.' : 'Hubungkan setiap periset dengan proposal dan pusat riset yang sudah tersedia.'} />
    {error && <p className="error" role="alert">{error}</p>}
    {timProgram && <section className="card tim-program-sync" aria-labelledby="tim-program-heading">
      <div>
        <h2 id="tim-program-heading">Direktori Tim Program</h2>
        <p>{timProgram.people} periset dari database Tim Program · {timProgram.linked} periset DFRI tertaut · {timProgram.lastSync ? 'Terakhir disinkronkan ' + timProgram.lastSync.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : 'Belum pernah disinkronkan'}</p>
        <small>Periset tertaut mengikuti NIP dan pusat riset dari Tim Program. Nama tetap diatur di sini agar gelar sesuai di dokumen RPD.</small>
        {syncSummary && <ul className="tim-program-summary" role="status">{timProgramSummaryLines(syncSummary).map(line => <li key={line}>{line}</li>)}</ul>}
      </div>
      {canManageResearchData(state.role) && <button type="button" className="button" disabled={saving} onClick={async () => {
        setError('')
        try { const summary = await write(api => api.syncTimProgram(state)); setSyncSummary(summary); toast.success('Data Tim Program disinkronkan.') }
        catch (err) { setError(err.message); toast.error(err.message) }
      }}><RefreshCcw size={16} /> Sinkronkan dari Tim Program</button>}
    </section>}
    <div className={manage ? 'researchers-layout' : undefined}>
      {manage && <section className="card review-queue">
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
          {state.timProgramAvailable && <Field label="Data Tim Program" help={person ? 'NIP dan pusat riset mengikuti Tim Program.' : 'Pilih orangnya agar NIP dan pusat riset mengikuti database Tim Program.'}><select name="tim_program_id" value={personId} onChange={event => {
            const next = people.find(row => row.id === event.target.value)
            setPersonId(event.target.value)
            if (next && nameInput.current && !nameInput.current.value.trim()) nameInput.current.value = next.full_name
          }}>
            <option value="">Tidak ditautkan</option>
            {people.map(row => <option key={row.id} value={row.id}>{timProgramPersonLabel(row)}</option>)}
            {personId && !person && <option value={personId}>Data Tim Program sudah dihapus</option>}
          </select></Field>}
          <Field label="Nama Periset" help="Tulis beserta gelar agar sesuai di blok tanda tangan RPD."><input ref={nameInput} name="name" defaultValue={selected?.name} required /></Field>
          <Field label="Kode Periset" help={'Kosongkan agar diisi otomatis: kode pusat riset + nomor urut per tahun anggaran, misalnya CFC.2.1. Isi manual bila mengikuti draf kode dari tim keuangan.' + (selected && !selected.kode ? ' Pusat riset periset ini belum punya kode.' : '')}><input name="kode" maxLength={40} defaultValue={selected?.kode ?? ''} placeholder="Otomatis" style={{ textTransform: 'uppercase' }} /></Field>
          <Field label="NIP" help={linked.nip ? 'Mengikuti Tim Program.' : 'Ditampilkan di bawah nama Pengusul pada dokumen RPD.'}>{linked.nip
            ? <input key="tim-program-nip" name="nip" value={linked.nip} readOnly />
            : <input key="nip" name="nip" inputMode="numeric" pattern="[0-9 ]{8,40}" maxLength={40} defaultValue={selected?.nip ?? ''} />}</Field>
          <Field label="Proposal"><select name="proposal_id" value={proposalId} onChange={event => setProposalId(event.target.value)} required>
            <option value="">Pilih Proposal</option>
            {formProposalOptions.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select></Field>
          {linked.pusat_riset_id !== null ? <Field label="Pusat Riset" help="Mengikuti unit kerja di Tim Program."><input type="hidden" name="pusat_riset_id" value={linked.pusat_riset_id} /><select aria-label="Pusat Riset" value={linked.pusat_riset_id} disabled>
            {state.centers.filter(center => center.id === linked.pusat_riset_id).map(center => <option key={center.id} value={center.id}>{center.name}</option>)}
          </select></Field> : <Field label="Pusat Riset" help={person?.pusat_riset_id != null ? 'Pusat riset Tim Program tidak didanai proposal ini; pilih pusat riset proposal.' : proposal?.pusat_riset_ids?.length ? 'Hanya pusat riset yang didanai proposal ini.' : undefined}><select name="pusat_riset_id" defaultValue={selected?.pusat_riset_id ?? ''} required>
            <option value="">Pilih Pusat Riset</option>
            {formCenters.map(center => <option key={center.id} value={center.id}>{center.name}</option>)}
          </select></Field>}
          <Field label="Pagu Anggaran (Rp)" help={proposal && <>Sisa pagu proposal: {rupiah(allowance)}<br />Sisa setelah alokasi ini: {rupiah(allowance - Number(pagu))}</>}><RupiahInput name="pagu" min={0} value={pagu} onValueChange={setPagu} required /></Field>
          <div className="form-actions">{selected && <button type="button" className="button" onClick={() => edit(null)}>Batal</button>}<button className="button primary" disabled={saving}><Save size={16} /> Simpan Periset</button></div>
        </form>
      </section>}
      <section className="card review-queue">
        <h2>Daftar Periset</h2>
        {state.researchers.length > 0 && <div className="researcher-filters">
          <Field label="Pusat Riset"><select value={filterCenterId} onChange={event => { setFilterCenterId(event.target.value); setFilterResearcherId('') }}>
            <option value="">Semua pusat riset ({state.researchers.length} periset)</option>
            {centerOptions.map(option => <option key={option.key} value={option.key}>{option.name} ({option.count} periset)</option>)}
          </select></Field>
          <Field label="Periset"><select value={filterResearcherId} onChange={event => setFilterResearcherId(event.target.value)}>
            <option value="">{filterCenterId ? 'Semua periset di pusat ini' : 'Semua periset'}</option>
            {centerResearchers.map(researcher => <option key={researcher.id} value={researcher.id}>{researcherLabels.get(researcher.id)}</option>)}
          </select></Field>
          {filtering && <button type="button" className="button" onClick={() => { setFilterCenterId(''); setFilterResearcherId('') }}>Reset Filter</button>}
        </div>}
        {state.researchers.length > 0 && <p className="researcher-filter-summary" role="status">
          Menampilkan <strong>{listedResearchers.length}</strong> dari {state.researchers.length} periset · Total pagu <strong>{rupiah(listedTotals.pagu)}</strong> · Sisa pagu <strong>{rupiah(listedTotals.remaining)}</strong>
        </p>}
        <Table headers={['Kode', 'Nama Periset', 'Proposal', 'Pusat Riset', 'Pagu Anggaran', 'Sisa Pagu', ...(manage ? ['Aksi'] : [])]}>
          {listedResearchers.length ? listedResearchers.map(p => <tr key={p.id}><td>{p.kode ? <code>{p.kode}</code> : '—'}</td><td><strong>{p.name}</strong>{p.tim_program_id && <> <span className="tim-program-badge" title="Tertaut ke database Tim Program">Tim Program</span></>}</td><td>{proposals.get(p.proposal_id) ?? '—'}</td><td>{centers.get(p.pusat_riset_id) ?? '—'}</td><td>{rupiah(p.pagu)}</td><td>{rupiah(researcherBudget(p, state.transactions).remaining)}</td>{manage && <td>{managesResearcher(state, p) && <div className="actions"><button className="button" disabled={saving} onClick={() => edit(p)}>Edit</button><button className="button danger-text" disabled={saving} onClick={async () => {
            if (await confirmAction({ title: 'Hapus data periset ini?', detail: p.name, label: 'Hapus', destructive: true }) && await change(api => api.deleteResearcher(state, p.id), 'Data periset dihapus.') && editing === p.id) edit(null)
          }}>Hapus</button></div>}</td>}</tr>) : <tr><td colSpan={manage ? 7 : 6} className="empty">{state.researchers.length ? 'Tidak ada periset yang cocok dengan filter.' : 'Belum ada data periset.'}</td></tr>}
        </Table>
      </section>
    </div>
  </>
}
function CenterBudgetPicker({ centers, selected, researcherId, researcherLabels, onCenter, onResearcher, budgetSource }) {
  return <section className="card research-budget center-budget" aria-labelledby="center-budget-heading">
    <div className="research-budget-heading"><div><h2 id="center-budget-heading">Anggaran {budgetSource} per Pusat Riset</h2><p>Pilih pusat riset, lalu periset. Ringkasan anggaran, grafik, dan tabel di bawah otomatis mengikuti pilihan ini.</p></div></div>
    <div className="center-budget-picker" role="group" aria-label="Pilih pusat riset">
      {centers.length > 0 && <button type="button" className={'button' + (!selected ? ' primary' : '')} aria-pressed={!selected} onClick={() => onCenter('')}>Semua Pusat</button>}
      {centers.map(center => <button key={center.key} type="button" className={'button' + (center.key === selected?.key ? ' primary' : '')} aria-pressed={center.key === selected?.key} onClick={() => onCenter(center.key)}>{center.name} <small>· {center.rows.length} periset</small></button>)}
      {!centers.length && <p className="empty">Belum ada alokasi periset untuk anggaran {budgetSource} ini.</p>}
    </div>
    {selected && <div className="center-budget-controls">
      <Field label="Pilih Periset"><select aria-label="Pilih Periset" value={researcherId} onChange={event => onResearcher(event.target.value)}><option value="">Semua Periset di {selected.name}</option>{selected.rows.map(row => <option key={row.researcher.id} value={row.researcher.id}>{researcherLabels.get(row.researcher.id) ?? row.researcherLabel}</option>)}</select></Field>
      <small>Dana didapat periset = jumlah pagu periset yang dipilih, bukan total pagu proposal. Transaksi proposal tanpa periset tidak termasuk. Pusat mengikuti data periset saat ini.</small>
    </div>}
  </section>
}
// Dashboard akun periset: pagu, realisasi, sisa, grafik, dan aktivitas hanya dari data periset miliknya sendiri.
function ResearcherDashboard({ state }) {
  const own = stateForOwnResearch(state, state.auth.user.id)
  const [currentYear] = useState(() => new Date().getFullYear())
  const ownYears = own.proposals.map(proposal => Number(proposal.fiscal_year)).filter(Number.isSafeInteger)
  const years = fiscalYearOptions(ownYears, currentYear)
  const [fiscalYear, setFiscalYear] = useState(() => String(ownYears.includes(currentYear) || !ownYears.length ? currentYear : Math.max(...ownYears)))
  const year = years.includes(Number(fiscalYear)) ? Number(fiscalYear) : years[0]
  const yearState = stateForFiscalYear(own, year)
  const { totals, pendingSubmissions } = dashboardBudget(yearState)
  const name = own.researchers[0] ? researcherWithKode(own.researchers[0]) : state.auth.user.name
  const stats = [
    ['Pagu Saya', 'ceiling', Wallet, yearState.proposals.length + ' Proposal', totals.ceiling, 'Pagu yang dialokasikan untuk Anda di Data Periset.'],
    ['Total Terealisasi', 'realized', ChartNoAxesCombined, budgetPercent(totals.realized, totals.ceiling) + ' Serapan', totals.realized, 'Transaksi Kredit atas nama Anda yang sudah disetujui.'],
    ['Sisa Anggaran', 'remaining', ClipboardList, budgetPercent(totals.remaining, totals.ceiling) + ' Tersedia', totals.remaining, 'Pagu Anda dikurangi total terealisasi.'],
    [labels.PENDING, 'pending', History, pendingSubmissions.count + ' Pengajuan', pendingSubmissions.credit + pendingSubmissions.debit, 'Belum masuk total terealisasi sampai disetujui.'],
  ]
  return <><DashboardIntro eyebrow="Dashboard Periset" title={'Selamat Datang, ' + state.auth.user.name} description="Pantau pagu, realisasi, dan sisa anggaran Anda. Angka dan grafik di sini hanya dihitung dari transaksi atas nama Anda.">
    <div className="dashboard-intro-actions">
      <Field label="Tahun Anggaran"><select aria-label="Tahun Anggaran" value={year} onChange={event => setFiscalYear(event.target.value)}>{years.map(value => <option key={value} value={value}>{value}</option>)}</select></Field>
      <Link className="button" to="/rpd"><ClipboardList size={16} /> Ajuan RPD</Link>
    </div>
  </DashboardIntro>
    {!own.researchers.length ? <section className="card empty" role="status">Akun Anda belum ditautkan ke data periset, jadi anggaran Anda belum dapat ditampilkan. Hubungi admin agar akun Anda ditautkan di Kelola Akun.</section> : <>
      <p className="budget-scope" role="status"><Users size={15} aria-hidden="true" /> Ringkasan anggaran untuk <strong>{name}</strong></p>
      <section className="dashboard-stats" aria-label={'Ringkasan anggaran ' + name}>
        {stats.map(([label, key, Icon, badge, amount, note]) => <div className="card stat-card" key={key}>
          <div className="stat-card-top"><span className="stat-icon"><Icon size={19} aria-hidden="true" /></span>{badge && <span className={'budget-pill budget-pill--' + key}>{badge}</span>}</div>
          <span>{label}</span><strong>{rupiah(amount)}</strong>
          {key === 'pending' && <small>Kredit {rupiah(pendingSubmissions.credit)} · Debet {rupiah(pendingSubmissions.debit)}</small>}
          <small>{note}</small>
        </div>)}
      </section>
      <Suspense fallback={<section className="card report-empty" role="status">Memuat grafik anggaran…</section>}><BudgetTrendChart state={yearState} fiscalYear={year} scopeLabel={name} /></Suspense>
      {!yearState.proposals.length && <p className="card empty">Anda belum memiliki pagu pada Tahun Anggaran {year}.</p>}
      {yearState.proposals.map(p => {
        const rows = yearState.transactions.filter(trx => trx.proposal_id === p.id)
        const budget = budgetSummary(p, rows)
        return <section className="card dashboard-card" key={p.id}>
          <div className="card-title"><div><h2><Link to={'/proposals/' + p.id}>{p.title}</Link></h2><code className="code-pill">{p.contract_number || '—'}</code></div></div>
          <div className="budget-usage-grid"><div className="budget-usage-progress">
            <div className="metric">
              <div className="metric-line"><span>Transaksi disetujui</span><b>{budgetPercent(budget.realized, budget.ceiling)}</b></div>
              <div className="metric-line"><span><strong>{rupiah(budget.realized)}</strong> / pagu Anda {rupiah(budget.ceiling)}</span></div>
              <progress aria-label="Transaksi disetujui dibandingkan dengan pagu Anda" max={Math.max(budget.ceiling, 1)} value={Math.min(budget.realized, Math.max(budget.ceiling, 1))} />
            </div>
          </div>
          <div className="budget-usage-status">
            <div><span>Sisa pagu Anda</span><strong>{rupiah(budget.remaining)}</strong></div>
            <div><span>Pengajuan menunggu verifikasi</span><strong>{rupiah(budget.pending)}</strong></div>
          </div></div>
          <h3><History size={16} /> Aktivitas Terakhir</h3>
          <TransactionRows proposal={p} rows={rows.slice(0, 5)} readOnly />
          {rows.length > 5 && <details><summary>Transaksi lainnya ({rows.length - 5})</summary><TransactionRows proposal={p} rows={rows.slice(5)} readOnly /></details>}
        </section>
      })}
    </>}
  </>
}
function Dashboard({ state }) {
  const manage = canManageTransactions(state.role)
  const [currentYear] = useState(() => new Date().getFullYear())
  const years = fiscalYearOptions(state.proposals.map(proposal => proposal.fiscal_year), currentYear)
  const [fiscalYear, setFiscalYear] = useState(String(currentYear))
  const [budgetSource, setBudgetSource] = useState('BKU')
  const [perCenter, setPerCenter] = useState(false)
  const [centerKey, setCenterKey] = useState('')
  const [researcherId, setResearcherId] = useState('')
  const year = years.includes(Number(fiscalYear)) ? Number(fiscalYear) : years[0]
  const yearState = stateForFiscalYear(state, year)
  // Jenis anggaran mengikuti daftar TA yang dipilih; bila pilihan sebelumnya tidak ada di TA ini, pakai yang pertama.
  const sourceOptions = fundingOptions(state, year)
  const source = sourceOptions.some(option => option.kode === budgetSource) ? budgetSource : sourceOptions[0]?.kode ?? ''
  const annualState = stateForResearchBudget(yearState, source)
  const centers = perCenter ? researchCenterBudgets(annualState) : []
  const selectedCenter = centers.find(center => center.key === centerKey)
  const selectedResearcher = selectedCenter?.rows.find(row => String(row.researcher.id) === researcherId)
  const scopedState = stateForResearchScope(annualState, selectedCenter?.key, selectedResearcher?.researcher.id)
  const scopeLabel = selectedCenter && [selectedCenter.name, selectedResearcher?.researcherLabel].filter(Boolean).join(' · ')
  function selectCenter(key) { setCenterKey(key); setResearcherId('') }
  const auditNoted = annualState.transactions.filter(t => t.audit_status === 'NOTED')
  const auditProposal = annualState.proposals.find(p => p.id === auditNoted[0]?.proposal_id)
  return <><DashboardIntro eyebrow={'Dashboard ' + roleLabel(state.role)} title={'Selamat Datang, ' + state.auth.user.name} description={manage ? 'Kelola transaksi dan pantau anggaran proposal Anda.' : 'Pantau anggaran seluruh proposal dan pusat riset (hanya lihat).'}>
    <div className="dashboard-intro-actions">
      <Field label="Tahun Anggaran"><select aria-label="Tahun Anggaran" value={year} onChange={event => { setFiscalYear(event.target.value); selectCenter('') }}>{years.map(value => <option key={value} value={value}>{value}</option>)}</select></Field>
      <Field label="Anggaran Riset"><select aria-label="Anggaran Riset" value={source} onChange={event => { setBudgetSource(event.target.value); selectCenter('') }} disabled={!sourceOptions.length}>
        {sourceOptions.length ? sourceOptions.map(option => <option key={option.kode} value={option.kode}>{fundingLabel(option)}</option>) : <option value="">Belum ada jenis anggaran</option>}
      </select></Field>
      <button type="button" className={'button' + (perCenter ? ' primary' : '')} aria-pressed={perCenter} onClick={() => { setPerCenter(value => !value); selectCenter('') }}><Users size={16} /> Per Pusat Riset</button>
      {manage && <Link className="button" to="/transactions/create"><Plus size={16} /> Tambah Transaksi</Link>}
    </div>
  </DashboardIntro>
    {!sourceOptions.length ? <p className="card empty">Belum ada jenis anggaran untuk TA {year}.{manage && <> <Link className="text-link" to="/jenis-anggaran">Atur Jenis Anggaran</Link></>}</p>
      : !annualState.proposals.length && <p className="card empty">Belum ada proposal anggaran {source} untuk TA {year}.</p>}
    {perCenter && <CenterBudgetPicker centers={centers} selected={selectedCenter} researcherId={selectedResearcher ? researcherId : ''} researcherLabels={researcherOptionLabels(state.researchers, state.centers ?? [])} onCenter={selectCenter} onResearcher={setResearcherId} budgetSource={source} />}
    <ResearchBudget key={source + '-' + (selectedCenter?.key ?? '') + '-' + (selectedResearcher ? researcherId : '')} state={scopedState} fiscalYear={year} trendYear={year} scopeLabel={scopeLabel} cashAmount={cashBalanceThrough(state.transactions, year)} />
    <section className="card"><h2>Kas Umum</h2><p>Kas umum ditampilkan terpisah dan belum dikelompokkan berdasarkan anggaran riset.</p><TransactionRows rows={yearState.transactions.filter(t => t.proposal_id === null).slice(0, 5)} readOnly={!manage} />{manage && <Link className="text-link" to="/transactions">Lihat Semua Transaksi Kas Umum →</Link>}</section>
    {auditNoted.length > 0 && <div className="audit-banner"><Shield size={17} /><div><strong>Catatan Audit</strong><div>Terdapat <b>{auditNoted.length}</b> transaksi dengan catatan dari auditor yang perlu diperhatikan.{manage && <> <Link className="button audit-button" to={transactionLink(auditProposal)}>{auditProposal ? 'Lihat Transaksi' : 'Lihat Kas Umum'} →</Link></>}</div></div></div>}
    {annualState.proposals.map(p => {
      const rows = annualState.transactions.filter(trx => trx.proposal_id === p.id)
      const budget = budgetSummary(p, rows)
      const percent = budget.ceiling > 0 ? Math.round(budget.realized * 100 / budget.ceiling) : 0
      return <section className="card dashboard-card" key={p.id}>
        <div className="card-title"><div><h2>{p.title}</h2><code className="code-pill">{p.contract_number || '—'}</code></div>{manage && <Link className="button primary" to={transactionLink(p) + '/create'}><Plus size={16} /> Tambah Transaksi</Link>}</div>
        <div className="budget-usage-grid"><div className="budget-usage-progress">
          <div className="metric">
            <div className="metric-line"><span>Transaksi disetujui</span><b>{percent}%</b></div>
            <div className="metric-line"><span><strong>{rupiah(budget.realized)}</strong> / pagu {rupiah(budget.ceiling)}</span></div>
            <progress aria-label="Transaksi disetujui dibandingkan dengan total pagu" max={Math.max(budget.ceiling, 1)} value={Math.min(budget.realized, Math.max(budget.ceiling, 1))} />
          </div>
        </div>
        <div className="budget-usage-status">
          <div><span>Sisa pagu setelah transaksi disetujui</span><strong>{rupiah(budget.remaining)}</strong></div>
          <div><span>Pengajuan menunggu verifikasi</span><strong>{rupiah(budget.pending)}</strong></div>
          <p>Status pencairan/SP2D belum dicatat dalam sistem.</p>
        </div></div>
        <h3><History size={16} /> Aktivitas Terakhir</h3>
        <TransactionRows proposal={p} rows={rows.slice(0, 5)} readOnly={!manage} />
        {rows.slice(5).some(t => t.review) && <details><summary>Hasil verifikasi lainnya</summary><TransactionRows proposal={p} rows={rows.slice(5).filter(t => t.review)} readOnly={!manage} /></details>}
        {manage && <Link className="text-link" to={transactionLink(p)}>Lihat Semua Transaksi →</Link>}
      </section>
    })}
  </>
}
function ProposalEditor({ proposal, centers, researchers, fiscalYears, defaultFiscalYear, fundingTypesFor, transactions, onSave, onCancel, saving }) {
  const [fiscalYear, setFiscalYear] = useState(() => String(proposal?.fiscal_year ?? defaultFiscalYear))
  const fundingChoices = fundingTypesFor(fiscalYear)
  const [fundingSource, setFundingSource] = useState(() => proposal?.funding_source
    ?? (fundingChoices.some(type => type.kode === 'BKU') ? 'BKU' : fundingChoices[0]?.kode ?? ''))
  const fundingValue = fundingChoices.some(type => type.kode === fundingSource) ? fundingSource : ''
  const [budgetItems, setBudgetItems] = useState(() => proposal
    ? proposalBudgetItems(proposal).map(({ id, name, amount }) => ({ id, name, amount }))
    : defaultRabItems())
  const [centerIds, setCenterIds] = useState(() => proposal?.pusat_riset_ids?.length ? proposal.pusat_riset_ids : proposal?.centerIds ?? [])
  const centerNames = new Map(centers.map(center => [center.id, center.name]))
  const strayResearchers = proposal ? researchers.filter(researcher => researcher.proposal_id === proposal.id && !centerIds.includes(researcher.pusat_riset_id)) : []
  function toggleCenter(id) {
    setCenterIds(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id])
  }
  const totalFund = budgetItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
  function updateBudgetItem(id, field, value) {
    setBudgetItems(items => items.map(item => item.id === id ? { ...item, [field]: value } : item))
  }
  function addBudgetItem() {
    setBudgetItems(items => [...items, { id: Math.max(0, ...items.map(item => item.id)) + 1, name: nextStandardRabName(items) ?? '', amount: '' }])
  }
  function removeBudgetItem(id) {
    setBudgetItems(items => items.length > 1 ? items.filter(item => item.id !== id) : items)
  }
  return <section className="card proposal-editor">
    <h2>{proposal ? 'Edit Proposal' : 'Tambah Proposal'}</h2>
    <form onSubmit={e => { e.preventDefault(); onSave({ ...Object.fromEntries(new FormData(e.currentTarget)), pusat_riset_ids: centerIds, budget_items: budgetItems }) }}>
      <div className="proposal-fields">
        <Field label="Judul Proposal"><input name="title" required defaultValue={proposal?.title} /></Field>
        <Field label="Pelaksana"><input name="researcher_name" required defaultValue={proposal?.researcher_name} /></Field>
        <Field label="Tahun Anggaran"><select name="fiscal_year" required value={fiscalYear} onChange={event => setFiscalYear(event.target.value)}>{fiscalYears.map(year => <option key={year} value={year}>{year}</option>)}</select></Field>
        <Field label="Jenis Anggaran" help={!fundingChoices.length ? 'Belum ada jenis anggaran untuk TA ini. Tambahkan di Manajemen Riset → Jenis Anggaran.' : fundingSource && !fundingValue ? 'Jenis ' + fundingSource + ' tidak ada di TA ' + fiscalYear + '. Pilih jenis lain.' : undefined}>
          <select name="funding_source" required value={fundingValue} onChange={event => setFundingSource(event.target.value)}>
            <option value="">Pilih jenis anggaran</option>
            {fundingChoices.map(type => <option key={type.kode} value={type.kode}>{fundingLabel(type)}</option>)}
          </select></Field>
        <Field label="ID Proyek Tim Program"><input name="program_project_id" maxLength={120} defaultValue={proposal?.program_project_id ?? ''} /></Field>
        <Field label="Total Pagu RAB (Rp)" help="Dihitung otomatis dari seluruh pos RAB."><RupiahInput name="total_fund" value={totalFund} readOnly /></Field>
        <Field label="Jenis"><select name="type" defaultValue={proposal?.type ?? 'UNCLASSIFIED'}>{Object.entries(types).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field label="Status Proposal"><select name="proposal_status" defaultValue={proposal?.proposal_status ?? 'ACTIVE'}>{Object.entries(proposalStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field label="Periode"><input name="period" maxLength={80} defaultValue={proposal?.period ?? ''} /></Field>
      </div>
      <fieldset className="center-checklist">
        <legend>Pusat Riset yang Didanai</legend>
        <small>{centers.length ? 'Pilih satu atau lebih pusat riset, misalnya bila tiap pusat mengerjakan purwarupa yang berbeda.' : 'Belum ada pusat riset. Tambahkan pusat riset terlebih dahulu.'}</small>
        <div className="center-checklist-options">
          {centers.map(center => <label key={center.id} className={'check center-chip' + (centerIds.includes(center.id) ? ' selected' : '')}>
            <input type="checkbox" checked={centerIds.includes(center.id)} onChange={() => toggleCenter(center.id)} /> {center.name}
          </label>)}
        </div>
        {centers.length > 0 && !centerIds.length && <small className="center-checklist-error" role="status">Pilih minimal satu pusat riset.</small>}
        {strayResearchers.length > 0 && <p className="purchase-warning" role="status">Periset berikut masih terdaftar di pusat riset yang tidak dipilih: {strayResearchers.map(researcher => researcher.name + ' (' + (centerNames.get(researcher.pusat_riset_id) ?? 'tanpa pusat') + ')').join(', ')}. Ubah pusatnya di Data Periset agar pembagian anggaran per pusat sesuai.</p>}
      </fieldset>
      <section className="rab-editor" aria-label="Rincian RAB">
        <div className="card-title"><div><h3>Rincian Pos RAB</h3><p>Jenis belanja baku: Belanja Bahan Riset, Belanja Jasa Lainnya, Jasa Profesi, dan Perjalanan Dinas. Pilih <strong>Semua Jenis Belanja</strong> bila pagu tidak dirinci per jenis: transaksi jenis belanja apa pun yang tidak punya pos sendiri dicatat di pos itu. Jumlah pagu seluruh pos menjadi total RAB, lalu dibagi lagi ke periset di Data Periset.</p></div><button type="button" className="button" onClick={addBudgetItem} disabled={!nextStandardRabName(budgetItems)} title={nextStandardRabName(budgetItems) ? undefined : 'Semua jenis belanja sudah ada.'}><Plus size={15} /> Tambah Pos</button></div>
        {budgetItems.map(item => {
          const used = proposal && transactions.some(transaction => transaction.proposal_id === proposal.id && transaction.budget_item_id === item.id)
          return <div className="rab-item-fields" key={item.id}>
            <Field label="Jenis Belanja"><select value={item.name} required onChange={event => updateBudgetItem(item.id, 'name', event.target.value)}><option value="">Pilih jenis belanja</option>{rabNameOptions(budgetItems, item.name).map(name => <option key={name} value={name}>{name}</option>)}</select></Field>
            <Field label="Pagu Pos (Rp)"><RupiahInput min={0} value={item.amount} required onValueChange={value => updateBudgetItem(item.id, 'amount', value)} /></Field>
            <button type="button" className="button danger-text" aria-label={'Hapus pos ' + (item.name || 'RAB')} title={used ? 'Pos ini sudah memiliki transaksi dan tidak dapat dihapus.' : undefined} disabled={used || budgetItems.length === 1} onClick={() => removeBudgetItem(item.id)}>Hapus</button>
          </div>
        })}
      </section>
      <div className="form-actions"><button type="button" className="button" onClick={onCancel}>Batal</button><button className="button primary" disabled={saving}><Save size={16} /> Simpan Proposal</button></div>
    </form>
  </section>
}
function ProposalList({ state, write, saving, role }) {
  const confirmAction = useActionConfirmation()
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [centerFilter, setCenterFilter] = useState('')
  const [fiscalYearFilter, setFiscalYearFilter] = useState('')
  const [editing, setEditing] = useState(null)
  const [centerEditor, setCenterEditor] = useState(null)
  const editedCenter = state.centers.find(center => center.id === centerEditor)
  const [error, setError] = useState('')
  const operator = canManageResearchData(role)
  const [currentYear] = useState(() => new Date().getFullYear())
  const centers = new Map(state.centers.map(c => [c.id, c.name]))
  const fiscalYears = fiscalYearOptions(state.proposals.map(proposal => proposal.fiscal_year), currentYear)
  const defaultFiscalYear = currentYear + 1
  const centerNames = p => p.centerIds.map(id => centers.get(id)).filter(Boolean).join(', ')
  const unfilteredByCenter = state.proposals.filter(p => [p.title,p.researcher_name,p.contract_number,p.program_project_id,centerNames(p)].join(' ').toLowerCase().includes(search.toLowerCase()) && (!type || type === p.type) && (!fiscalYearFilter || Number(p.fiscal_year) === Number(fiscalYearFilter)))
  const rows = unfilteredByCenter.filter(p => !centerFilter || p.centerIds.includes(Number(centerFilter)))
  const funded = fundedCenters(unfilteredByCenter, state.centers)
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
    const csv = [['Proposal','ID Proyek Tim Program','Tahun Anggaran','Nomor kontrak','Pelaksana','Jenis','Total pendanaan','Pusat riset','Skema','Periode','Status'], ...rows.map(p => [p.title,p.program_project_id,p.fiscal_year,p.contract_number,p.researcher_name,types[p.type],p.total_fund,centerNames(p),p.scheme ?? '',p.period ?? '',proposalStatuses[p.proposal_status]])].map(row => row.map(csvCell).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}))
    Object.assign(document.createElement('a'), {href:url,download:'proposal-demo.csv'}).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <><PageHeading title="Daftar Proposal Riset" subtitle={'Total ' + rows.length + ' proposal ditemukan.'}><div className="actions">{operator && <button className="button primary" onClick={() => edit()}><Plus size={16} /> Tambah Proposal</button>}<button className="button" onClick={exportList}><FileSpreadsheet size={15} /> Export CSV</button></div></PageHeading>
    {error && <p className="error" role="alert">{error}</p>}
    {operator && editing !== null && <div className="proposal-management">
      <ProposalEditor key={editing} proposal={state.proposals.find(p => p.id === editing)} centers={state.centers} researchers={state.researchers} fiscalYears={fiscalYears} defaultFiscalYear={defaultFiscalYear} fundingTypesFor={year => fundingTypesForYear(state, year)} transactions={state.transactions} saving={saving} onCancel={() => setEditing(null)} onSave={async input => {
        if (await change(api => api.saveProposal(state, input, editing === 'new' ? null : editing), 'Proposal disimpan.', true)) setEditing(null)
      }} />
    </div>}
    <section className="card proposal-directory" aria-label="Daftar proposal"><div className="filters proposal-filters"><label className="search"><Search size={16} /><input aria-label="Cari proposal" placeholder="Cari judul, nomor kontrak, atau peneliti..." value={search} onChange={e => setSearch(e.target.value)} /></label>
      <select aria-label="Jenis" value={type} onChange={e => setType(e.target.value)}><option value="">Semua Jenis</option>{Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select aria-label="Filter Pusat Riset" value={centerFilter} onChange={e => setCenterFilter(e.target.value)}><option value="">Semua Pusat Riset</option>{state.centers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select aria-label="Filter Tahun Anggaran" value={fiscalYearFilter} onChange={e => setFiscalYearFilter(e.target.value)}><option value="">Semua Tahun Anggaran</option>{fiscalYears.map(year => <option key={year} value={year}>{year}</option>)}</select>
      {(search || type || centerFilter || fiscalYearFilter) && <button className="button" onClick={() => { setSearch(''); setType(''); setCenterFilter(''); setFiscalYearFilter('') }}>Reset Filter</button>}
    </div>
    <div className="funded-centers" role="group" aria-label="Pusat riset yang didanai">
      <span className="funded-centers-label"><Building2 size={15} aria-hidden="true" /> Pusat Riset yang Didanai</span>
      <button type="button" className={'button' + (!centerFilter ? ' primary' : '')} aria-pressed={!centerFilter} onClick={() => setCenterFilter('')}>Semua <small>· {unfilteredByCenter.length} proposal</small></button>
      {funded.map(center => {
        const active = String(center.id) === centerFilter
        return <button key={center.id} type="button" className={'button' + (active ? ' primary' : '')} aria-pressed={active} title={'Total pendanaan ' + rupiah(center.totalFund)} onClick={() => setCenterFilter(active ? '' : String(center.id))}>
          {center.name} <small>· {center.proposalCount} proposal · {rupiah(center.totalFund)}</small>
        </button>
      })}
      {!funded.length && <small className="funded-centers-empty">Belum ada pusat riset yang didanai untuk filter ini.</small>}
    </div>
    <Table headers={['Proposal', 'Pelaksana / Pusat Riset', 'Jenis / Status', 'Total Pendanaan', 'Progres', 'Verifikasi Transaksi', 'Aksi']}>{rows.length ? rows.map(p => {
      const submissions = state.transactions.filter(t => t.proposal_id === p.id && t.status !== 'DRAFT')
      const total = approvedTotal(submissions)
      return <tr key={p.id}><td><Link to={proposalLink(p)}><strong>{p.title}</strong></Link><small>Tahun anggaran {p.fiscal_year}</small><small>ID Program: <code>{p.program_project_id || '—'}</code></small><small><code>{p.contract_number || '—'}</code></small><small>{[p.scheme, p.period].filter(Boolean).join(' · ') || '—'}</small></td><td>{p.researcher_name}<small>{centerNames(p) || '—'}</small></td><td><span className="status">{types[p.type]}</span><small>{proposalStatuses[p.proposal_status]}</small></td><td><code>{rupiah(p.total_fund)}</code></td><td className="list-progress">{Math.round(total * 100 / p.total_fund)}% <progress value={total} max={p.total_fund} /><small><code>{rupiah(total)}</code></small></td><td>{submissions.length ? <ul className="review-list">{submissions.map(trx => <li key={trx.id}>{canVerifyTransaction(state, trx) ? <Link to={'/verifikasi/' + trx.id}>{trx.description}</Link> : canManageTransactions(role) ? <Link to={transactionLink(p) + '/' + trx.id}>{trx.description}</Link> : trx.description} <Status value={trx.status} /><TransactionNumbers trx={trx} /><ReviewNote review={trx.review} /></li>)}</ul> : '—'}</td><td><div className="actions"><Link className="icon details-link" to={proposalLink(p)} aria-label="Lihat Detail Proposal"><FileText size={16} /></Link>{operator && <><button className="button" onClick={() => edit(p)}>Edit Proposal</button><button className="button danger-text" disabled={saving} onClick={async () => {
        if (await confirmAction({ title: 'Hapus proposal ini?', detail: p.title, label: 'Hapus', destructive: true }) && await change(api => api.deleteProposal(state, p.id), 'Proposal dihapus.') && editing === p.id) setEditing(null)
      }}>Hapus Proposal</button></>}</div></td></tr>
    }) : <tr><td colSpan="7" className="empty">Tidak ada data proposal yang cocok.</td></tr>}</Table>
    <div className="pagination"><button className="button" disabled aria-label="Halaman sebelumnya"><ChevronLeft size={15} /></button><span className="button primary" aria-current="page">1</span><button className="button" disabled aria-label="Halaman berikutnya"><ChevronRight size={15} /></button></div></section>
    {operator && <section className="card proposal-management"><h2>Kelola Pusat Riset</h2>
      <button className="button" type="button" onClick={() => setCenterEditor('new')}><Plus size={16} /> Tambah Pusat Riset</button>
      <Table headers={['Kode', 'Pusat Riset', 'Kepala Pusat Riset (TTD RPD)', 'Aksi']}>{state.centers.map(c => <tr key={c.id}><td>{c.kode ? <code>{c.kode}</code> : '—'}</td><td>{c.name}</td><td>{c.head_name || '—'}<small>{c.head_nip ? 'NIP. ' + c.head_nip : 'NIP belum diisi'}{c.signature_city && ' · ' + c.signature_city}</small><small>{c.head_profile_id ? 'Akun: ' + (c.head_account_name || 'Kepala Pusat Riset') : 'Belum ditautkan ke akun Kepala Pusat Riset'}</small></td><td><div className="actions"><button className="button" onClick={() => setCenterEditor(c.id)}>Edit Pusat Riset</button><button className="button danger-text" disabled={saving} onClick={async () => {
        if (await confirmAction({ title: 'Hapus pusat riset ini?', detail: c.name, label: 'Hapus', destructive: true }) && await change(api => api.deleteCenter(state, c.id), 'Pusat riset dihapus.')) {
          if (centerFilter === String(c.id)) setCenterFilter('')
          if (centerEditor === c.id) setCenterEditor(null)
        }
      }}>Hapus Pusat Riset</button></div></td></tr>)}</Table>
      {centerEditor !== null && <form key={centerEditor} onSubmit={async e => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const input = { name: data.get('center_name'), kode: data.get('center_kode'), head_name: data.get('head_name'), head_nip: data.get('head_nip'), signature_city: data.get('signature_city'),
          ...(data.has('head_profile_id') && { head_profile_id: data.get('head_profile_id'), head_title: data.get('head_title'), head_rank: data.get('head_rank') }) }
        if (await change(api => api.saveCenter(state, input, centerEditor === 'new' ? null : centerEditor), 'Pusat riset disimpan.', true)) setCenterEditor(null)
      }}><Field label="Nama Pusat Riset"><input name="center_name" required maxLength={120} defaultValue={centers.get(centerEditor)} /></Field>
        <Field label="Kode Pusat Riset" help="Dari tim keuangan, misalnya CFC.1 sampai CFC.4, atau ORPA untuk pegawai di luar periset yang juga berbelanja atau melakukan perjalanan dinas. Periset di pusat ini otomatis diberi kode ini + nomor urut (CFC.2.1, CFC.2.2, ...). Mengganti kode menomori ulang kode otomatis periset di pusat ini."><input name="center_kode" maxLength={30} defaultValue={editedCenter?.kode ?? ''} placeholder="CFC.1" style={{ textTransform: 'uppercase' }} /></Field>
        <div className="proposal-fields">
          <Field label="Nama Kepala Pusat Riset" help="Beserta gelar, untuk blok 'Menyetujui' di dokumen RPD."><input name="head_name" maxLength={150} defaultValue={editedCenter?.head_name ?? ''} placeholder="Dr. Nama Kepala, M.Sc" /></Field>
          <Field label="NIP Kepala Pusat Riset"><input name="head_nip" inputMode="numeric" pattern="[0-9 ]{8,40}" maxLength={40} defaultValue={editedCenter?.head_nip ?? ''} /></Field>
          <Field label="Kota Tanda Tangan" help="Contoh: Rumpin"><input name="signature_city" maxLength={80} defaultValue={editedCenter?.signature_city ?? ''} /></Field>
          {state.kapusAccounts && <>
            <Field label="Jabatan lengkap (opsional)" help="Kosongkan untuk memakai &quot;Kepala &lt;nama pusat riset&gt;&quot;."><input name="head_title" maxLength={200} defaultValue={editedCenter?.head_title ?? ''} /></Field>
            <Field label="Pangkat / golongan (opsional)"><input name="head_rank" maxLength={100} defaultValue={editedCenter?.head_rank ?? ''} /></Field>
            <Field label="Akun Kepala Pusat Riset" help="Akun berperan Kepala Pusat Riset. Akun ini hanya melihat data pusat riset ini dan dapat memperbarui data penanda tangan dari Settings → Profile. Bisa juga diatur dari Kelola Akun.">
              <select name="head_profile_id" defaultValue={editedCenter?.head_profile_id ?? ''}>
                <option value="">Belum ditautkan</option>
                {state.kapusAccounts.map(account => {
                  const other = state.centers.find(row => row.head_profile_id === account.id && row.id !== editedCenter?.id)
                  return <option key={account.id} value={account.id} disabled={Boolean(other)}>{account.name || 'Tanpa nama'}{other ? ' — Kepala ' + other.name : ''}</option>
                })}
              </select>
            </Field>
          </>}
        </div>
        <div className="form-actions"><button type="button" className="button" onClick={() => setCenterEditor(null)}>Batal</button><button className="button primary" disabled={saving}>Simpan Pusat Riset</button></div></form>}
    </section>}
  </>
}
function ProposalDetails({ proposal: p, state }) {
  const [tab, setTab] = useState('Informasi Umum')
  const rows = state.transactions.filter(t => t.proposal_id === p.id)
  const budget = proposalBudgetItems(p).reduce((sum,b) => sum + Number(b.amount),0)
  return <><div className="page-heading"><div className="back-heading"><Link to="/proposals" className="icon" aria-label="Kembali"><ArrowLeft size={16} /></Link><div><h1>{p.title}</h1><div className="heading-meta"><code className="code-pill">{p.contract_number || '—'}</code><span>• {p.researcher_name}</span></div></div></div><button className="button" onClick={() => window.print()}><Printer size={16} /> Cetak PDF</button></div>
    <div className="segmented" aria-label="Bagian proposal">{['Informasi Umum','Dokumen Legalitas','RAB / Anggaran','Transaksi / SPBY','CFP'].map(label => <button key={label} className="button" aria-pressed={tab === label} onClick={() => setTab(label)}>{label}</button>)}</div>
    {tab === 'Informasi Umum' && <div className="card"><h2>Informasi Proposal</h2><div className="proposal-summary">
      <div><small>Judul Riset</small><strong>{p.title}</strong></div><div><small>Tahun Anggaran</small><strong>{p.fiscal_year}</strong></div>
      <div><small>ID Proyek Tim Program</small><strong>{p.program_project_id || 'Belum terhubung'}</strong></div><div><small>Jenis Pendanaan</small><strong>{types[p.type]}</strong></div>
      <div><small>Pusat Riset</small><strong>{state.centers.filter(c => p.centerIds.includes(c.id)).map(c => c.name).join(', ') || '—'}</strong></div><div><small>Ketua Tim Riset</small><strong>{p.researcher_name}</strong></div>
      <div><small>Status Proposal</small><strong>{proposalStatuses[p.proposal_status]}</strong></div><div><small>Skema / Periode</small><strong>{[p.scheme, p.period].filter(Boolean).join(' · ') || '—'}</strong></div>
      <div><small>Total Pagu Dana</small><code className="amount-green">{rupiah(p.total_fund)}</code></div><div><small>Total RAB Terplot</small><code className="amount-blue">{rupiah(budget)}</code></div>
      <div><small>Nomor Kontrak</small><code>{p.contract_number || '—'}</code></div><div><small>Status Pencairan / SP2D</small><strong>Belum tercatat</strong></div></div></div>}
    {tab === 'Dokumen Legalitas' && <div className="card"><h2>Dokumen Legalitas</h2><p>Tidak ada dokumen asli yang disalin ke demo.</p></div>}
    {tab === 'RAB / Anggaran' && <BudgetTable proposal={p} state={state} />}
    {tab === 'Transaksi / SPBY' && <><TransactionRows proposal={p} rows={rows.filter(t => canManageTransactions(state.role) || t.status !== 'DRAFT')} readOnly={!canManageTransactions(state.role)} />{canManageTransactions(state.role) && <Link className="text-link" to={transactionLink(p)}>Lihat Semua Transaksi →</Link>}</>}
    {tab === 'CFP' && <div className="card"><h2>Call For Proposal</h2><p>Belum ada CFP untuk proposal ini.</p></div>}
  </>
}
function Transactions({ proposal, state, write, saving }) {
  const confirmAction = useActionConfirmation()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const rows = state.transactions.filter(t => t.proposal_id === (proposal?.id ?? null) && (!status || t.status === status) && t.description.toLowerCase().includes(search.toLowerCase()))
  const manage = canManageTransactions(state.role)
    ? t => t.sppd_request_id != null ? <div className="actions"><Link className="button" to={sppdRekapLink(t)}>Rekap SPPD</Link></div>
      : t.created_by === state.auth.user.id && t.status !== 'APPROVED' && <div className="actions"><Link className="button" to={transactionLink(proposal) + '/' + t.id + '/edit'}>Edit</Link><button className="button danger-text" disabled={saving} onClick={async () => {
      if (!await confirmAction({ title: 'Hapus transaksi ini?', detail: t.description, label: 'Hapus', destructive: true })) return
      try { await write(api => api.deleteTransaction(t.id)); toast.success('Transaksi dihapus.') }
      catch (err) { toast.error(err.message) }
    }}>Hapus</button></div>
    : undefined
  return <><PageHeading title={proposal ? 'Transaksi' : 'Transaksi Kas Umum'} subtitle={proposal ? proposal.researcher_name + ' · ' + proposal.title : 'Proposal: —'}>{manage && <Link className="button primary" to={transactionLink(proposal) + '/create'}><Plus size={16} /> Tambah Transaksi</Link>}</PageHeading>
    <div className="filters"><input aria-label="Cari transaksi" placeholder="Cari transaksi..." value={search} onChange={e => setSearch(e.target.value)} /><select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}><option value="">Semua Status</option>{Object.entries(labels).map(([k,v]) => <option value={k} key={k}>{v}</option>)}</select></div>
    <TransactionRows rows={rows} proposal={proposal} manage={manage} />
  </>
}
function TransactionDetail({ proposal, trx, state }) {
  return <><PageHeading title="Detail Transaksi" subtitle={proposal?.title ?? 'Kas Umum · Proposal: —'}><Link className="button" to={transactionLink(proposal)}>Kembali</Link></PageHeading>
    <div className="card"><h2>{trx.description}</h2><p>{dateLabel(trx.transaction_date)}</p><p>{rupiah(trx.amount)}</p><p>{trx.recipient_name}</p><TransactionMetadata trx={trx} /><Status value={trx.status} /><ReviewNote review={trx.review} /><SppdOrigin trx={trx} />{trx.sppd_request_id == null && trx.status === 'REJECTED' && trx.created_by === state.auth.user.id && <div className="form-actions"><Link className="button primary" to={transactionLink(proposal) + '/' + trx.id + '/edit'}>Perbaiki Pengajuan</Link></div>}</div>
  </>
}
function TransactionForm({ proposal: initialProposal, trx, state, write, saving }) {
  const [data, setData] = useState(() => ({ researcher_id: '', transaction_date: new Date().toLocaleDateString('en-CA'), budget_item_id: '', description: '', amount: '', recipient_name: '', spj_link: '', transaction_number: '', transaction_kind: 'KREDIT', proposed_by: '', ...trx, procurement_method: trx?.procurement_method ?? '',
    jenis_belanja: trx?.jenis_belanja ?? standardJenis(proposalBudgetItems(state.proposals.find(p => p.id === trx?.proposal_id) ?? { budget_items: [] }).find(item => item.id === trx?.budget_item_id)?.name) ?? '' }))
  const [error, setError] = useState('')
  const confirmAction = useActionConfirmation()
  const researcherOptions = trx?.proposal_id != null ? state.researchers.filter(p => p.proposal_id === trx.proposal_id) : state.researchers
  const researcherLabels = researcherOptionLabels(state.researchers, state.centers ?? [])
  const researcher = researcherOptions.find(p => p.id === Number(data.researcher_id))
  const debit = isDebit(data)
  const proposal = debit ? undefined : state.proposals.find(p => p.id === (trx?.proposal_id ?? researcher?.proposal_id)) ?? initialProposal
  const proposalLabels = new Map(budgetProposalOptions(state.proposals.map(proposal => ({ proposal }))).map(({ id, label }) => [id, label]))
  const pagu = researcher && researcherBudget(researcher, state.transactions)
  const items = proposal ? proposalBudgetItems(proposal) : []
  const sortedItems = items.slice().sort((a, b) => standardRabIndex(a.name) - standardRabIndex(b.name))
  // The jenis belanja is always one of the four; the proposal pos it is booked on follows from it (the pos
  // with that name, or the proposal's only pos). The money always comes from the researcher's pagu.
  const autoItem = proposal ? budgetItemForJenis(items, data.jenis_belanja) : null
  const effective = debit ? data : { ...data, budget_item_id: autoItem ? String(autoItem.id) : data.budget_item_id }
  const namedItem = name => budgetItemForJenis(items, name)
  const bookedItem = autoItem ?? items.find(item => String(item.id) === String(data.budget_item_id))
  const bku = trx && trx.transaction_date.slice(0, 7) === data.transaction_date.slice(0, 7) ? trx.bku_number : null
  const large = largeDebit(data, state.proposals)
  const back = trx || initialProposal ? transactionLink(initialProposal) : '/dashboard'
  const update = e => setData({ ...data, [e.target.name]: e.target.value })
  const submit = async e => {
    e.preventDefault()
    const status = e.nativeEvent.submitter?.value || (trx?.status === 'REJECTED' ? 'PENDING' : trx?.status || 'DRAFT')
    setError('')
    if (large && !await confirmAction({ title: 'Nominal Debet sangat besar', detail: largeDebitMessage(large), label: 'Nominal Sudah Benar' })) return
    try {
      await write(api => api.saveTransaction(state, effective, trx?.id, status))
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
        {!debit && <Field label="Untuk Periset" help={pagu && <>Proposal: {proposalLabels.get(researcher.proposal_id) ?? '—'}<br />Pagu Periset: {rupiah(researcher.pagu)}<br />Sisa Pagu: {rupiah(pagu.remaining)}<br />Menunggu Verifikasi: {rupiah(pagu.pending)}</>}><select name="researcher_id" value={data.researcher_id ?? ''} required={!trx || isDebit(trx) || trx.researcher_id !== null} onChange={e => setData({ ...data, researcher_id: e.target.value, budget_item_id: trx?.proposal_id != null ? data.budget_item_id : '' })}>
          <option value="">{trx?.researcher_id === null ? '—' : 'Pilih periset dan proposal'}</option>
          {researcherOptions.map(p => <option key={p.id} value={p.id}>{researcherLabels.get(p.id)}</option>)}
        </select></Field>}
        {!debit && !researcherOptions.length && <p>Belum ada periset. <Link className="text-link" to="/periset">Buka Data Periset</Link></p>}
        <Field label="Tanggal Transaksi"><input name="transaction_date" type="date" value={data.transaction_date} onChange={update} required /></Field>
        {!debit && <Field label="Pos Anggaran (Jenis Belanja)" help={<>Dana tetap diambil dari pagu periset{pagu ? <> (sisa {rupiah(pagu.remaining - pagu.pending)} setelah dikurangi pengajuan yang menunggu verifikasi)</> : researcher ? null : <>; pilih periset untuk melihat sisanya</>}.{bookedItem && <><br />Dicatat pada pos RAB proposal "{bookedItem.name}" (sisa pos {rupiah(available(bookedItem, state.transactions, trx?.id))}).</>}</>}>
          <select name="jenis_belanja" value={data.jenis_belanja ?? ''} onChange={update} required>
            <option value="">Pilih Item Anggaran</option>
            {STANDARD_RAB_ITEMS.map(name => <option key={name} value={name}>{name}{namedItem(name) ? ' (Sisa: ' + rupiah(available(namedItem(name), state.transactions, trx?.id)) + ')' : ''}</option>)}
          </select></Field>}
        {!debit && proposal && data.jenis_belanja && !autoItem && <Field label="Pos RAB Proposal" help="RAB proposal ini tidak punya pos dengan nama jenis belanja tersebut. Pilih pos RAB yang dipakai."><select name="budget_item_id" value={data.budget_item_id ?? ''} onChange={update} required>
          <option value="">Pilih pos RAB</option>
          {sortedItems.map(b => <option value={b.id} key={b.id}>{b.name} (Sisa: {rupiah(available(b, state.transactions, trx?.id))})</option>)}
        </select></Field>}
        <Field label="Uraian Pengeluaran"><input name="description" value={data.description} onChange={update} placeholder="Contoh: Pembelian bahan kimia X untuk penelitian" required /></Field>
        <Field label="Nominal (Rp)" help={large && <span className="debit-warning" role="status">{largeDebitMessage(large)}</span>}><RupiahInput name="amount" min={1} value={data.amount} onValueChange={amount => setData(current => ({ ...current, amount }))} required /></Field>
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
      return <section className="card" key={p.id}><div className="card-title"><div><h2>{p.title}</h2><p><code>{p.contract_number || '—'}</code> · Status pencairan/SP2D belum tercatat</p></div><Link className="button" to={transactionLink(p)}>Lihat Transaksi</Link></div><div className="proposal-summary"><div><small>Transaksi disetujui</small><strong>{rupiah(total)}</strong></div><div><small>Sisa pagu setelah transaksi disetujui</small><strong>{rupiah(Number(p.total_fund) - total)}</strong></div></div><BudgetTable proposal={p} state={state} /></section>
    }} />
  </>
}
function Approvals({ state, role }) {
  const [status, setStatus] = useState('')
  const picRole = isCenterRole(role)
  const rows = state.transactions.filter(t => t.status !== 'DRAFT' && (!status || t.status === status)
    && (!picRole || reviewsResearcher(state, t.researcher_id)))
  const review = trx => canVerifyTransaction(state, trx) && <Link className="button" to={'/verifikasi/' + trx.id}>Lihat Detail</Link>
  const proposals = picRole ? state.proposals.filter(p => rows.some(t => t.proposal_id === p.id)) : state.proposals
  return <><PageHeading title="Verifikasi Pembayaran" subtitle={picRole ? 'Verifikasi transaksi periset di pusat riset Anda.' : 'Pantau transaksi yang diajukan untuk verifikasi.'} />
    <div className="filters"><Field label="Status"><select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Semua Status</option>{['PENDING','APPROVED','REJECTED'].map(s=><option key={s} value={s}>{labels[s]}</option>)}</select></Field></div>
    {!picRole && <section className="card"><h2>Kas Umum · Proposal: —</h2><TransactionRows rows={rows.filter(t => t.proposal_id === null)} manage={review} readOnly /></section>}
    {picRole && !proposals.length && <p className="card empty">Belum ada transaksi periset pusat riset Anda{status ? ' dengan status ini' : ''}.</p>}
    {proposals.map(p => <section className="card" key={p.id}><h2>{p.title}</h2><TransactionRows proposal={p} rows={rows.filter(t => t.proposal_id === p.id)} manage={review} readOnly /></section>)}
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
      <div className="card"><Shield size={24} aria-hidden="true" /><h3>Administrator, Operator, Ketua Divisi, Tim Keuangan</h3><p>Keempat peran ini (pengelola) memiliki akses penuh yang sama: menyiapkan jenis anggaran, proposal, pusat riset, dan periset, mencatat transaksi, mengelola RPD, SPPD, dan pembelian, memverifikasi pengajuan, membuka semua laporan, serta membuat dan mengatur akun di <strong>Manajemen Riset → Kelola Akun</strong>. Akun tidak dapat memverifikasi transaksi yang diajukannya sendiri dan tidak dapat mengubah role-nya sendiri.</p></div>
      <div className="card"><Building2 size={24} aria-hidden="true" /><h3>PIC Pusat Riset</h3><p>Memegang periset di satu pusat riset (satu pusat dapat memiliki lebih dari satu PIC). Untuk periset di pusatnya, PIC dapat mengelola <strong>Data Periset</strong>, memverifikasi transaksi di <strong>Verifikasi Pembayaran</strong>, membuat dan memverifikasi ajuan RPD, memverifikasi ajuan SPPD, serta mencatat pembelian di <strong>Rekap Pembelian</strong>. Persetujuan cukup dari PIC atau pengelola. Dashboard dan daftar proposal seluruh pusat riset dapat dilihat tanpa diubah. Pusat riset PIC diatur di <strong>Kelola Akun</strong>.</p></div>
      <div className="card"><Building2 size={24} aria-hidden="true" /><h3>Kepala Pusat Riset</h3><p>Satu akun memimpin satu pusat riset dan hanya melihat data pusat riset itu: dashboard, proposal, periset, transaksi, Data RPD, Pengajuan RPD, Rekap Pembelian, dan SPPD. Kepala Pusat Riset dapat memverifikasi transaksi di <strong>Verifikasi Pembayaran</strong>, ajuan RPD (termasuk tanda dapat dibeli dan modal/bahan), serta ajuan SPPD periset di pusatnya, dan mengisi data penanda tangan RPD di <strong>Settings → Profile</strong>. Ia tidak mengubah data periset, tidak membuat ajuan, dan tidak mencatat pembelian. Pusat risetnya diatur di <strong>Kelola Akun</strong>.</p></div>
      <div className="card"><CircleUserRound size={24} aria-hidden="true" /><h3>Periset</h3><p>Dapat melihat proposal yang ditautkan ke akunnya serta membuat ajuan Rencana Penarikan Dana (RPD) dan ajuan SPPD. Setelah RPD disetujui dan ditandatangani, periset mengunggah dokumennya di <strong>Pengajuan RPD</strong>. Dashboard periset hanya menampilkan pagu, realisasi, sisa anggaran, grafik, dan transaksi atas namanya sendiri. Akun periset harus ditautkan ke data periset di <strong>Kelola Akun</strong>.</p></div>
      <div className="card"><ClipboardList size={24} aria-hidden="true" /><h3>Tim Program</h3><p>Dapat melihat daftar dan detail proposal serta <strong>Laporan Diagram</strong>, tanpa mengubah data.</p></div>
    </div> },
    { title: 'Akun & Kata Sandi', Icon: LockKeyhole, content: <div className="card"><ul>
      <li>Akun dibuat oleh administrator. Masuk dengan alamat email dan kata sandi awal yang diberikan, lalu segera ganti kata sandinya. Jika halaman masuk menampilkan tombol <strong>Masuk dengan akun Tim Program</strong>, akun Web Program dengan email yang sama juga dapat dipakai.</li>
      <li>Ganti kata sandi di menu akun → <strong>Settings → Password</strong>: isi <strong>Kata sandi baru</strong> (minimal 6 karakter) dan konfirmasinya, lalu pilih <strong>Ubah kata sandi</strong>.</li>
      <li>Lupa kata sandi? Hubungi administrator. Administrator membuatkan kata sandi baru di <strong>Kelola Akun</strong>; kata sandi lama langsung tidak berlaku.</li>
      <li>Pesan <em>Akun ini belum diberi role DFRI</em> berarti akun belum diatur. Minta administrator memberi role di <strong>Kelola Akun</strong>.</li>
      <li>Selalu pilih <strong>Log out</strong> di menu akun bila memakai komputer bersama.</li>
    </ul></div> },
    { title: 'Kelola Akun', Icon: Users, content: <div className="card">
      <p>Pengelola membuka <strong>Manajemen Riset → Kelola Akun</strong>. Di <strong>Tambah Akun</strong>, isi <strong>Email</strong>, <strong>Kata Sandi Awal</strong> (minimal 6 karakter, atau pilih <strong>Buat Acak</strong>), <strong>Nama Tampilan</strong>, dan <strong>Role</strong>. Untuk periset, pilih data periset yang ditautkan; untuk PIC, pilih pusat riset yang dipegang; untuk Kepala Pusat Riset, pilih pusat riset yang dipimpin (satu pusat riset hanya punya satu akun Kepala Pusat Riset). Setelah <strong>Tambah Akun</strong>, salin email dan kata sandi dari kotak yang muncul dan berikan kepada pemilik akun; kata sandi tidak dapat dilihat lagi setelah kotak ditutup.</p>
      <p>Di <strong>Daftar Akun</strong>, cari per nama atau email dan saring per role, termasuk <em>Belum ada role</em> dan <em>Nonaktif</em>. Pilih <strong>Atur</strong> untuk mengubah nama, role, atau tautan; <strong>Atur Ulang Kata Sandi</strong> untuk pemilik akun yang lupa kata sandinya; atau <strong>Nonaktifkan Akun</strong> untuk akun yang tidak dipakai lagi. Akun nonaktif tidak dapat masuk, tetapi role, tautan, dan riwayatnya tetap disimpan; pilih <strong>Aktifkan</strong> untuk memakainya lagi.</p>
    </div> },
    { title: 'Jenis Anggaran, Proposal & Pusat Riset', Icon: ClipboardList, content: <div className="card"><ol>
      <li>Di <strong>Manajemen Riset → Jenis Anggaran</strong>, pastikan jenis anggaran Tahun Anggaran itu sudah ada. Setiap tahun punya daftarnya sendiri: tambahkan kode (misalnya BKU, RIIM), ubah nama, hapus yang belum dipakai proposal, atau pilih <strong>Salin dari TA sebelumnya</strong>.</li>
      <li>Di <strong>Manajemen Riset → Daftar Proposal → Kelola Pusat Riset</strong>, tambah atau edit pusat riset. Isi nama, <strong>Kode Pusat Riset</strong> dari tim keuangan (misalnya CFC.1 sampai CFC.4, atau ORPA untuk pegawai di luar periset), serta nama, NIP, dan kota tanda tangan Kepala Pusat Riset untuk blok "Menyetujui" pada dokumen RPD. Jabatan lengkap (misalnya Plt.) dan pangkat/golongan bersifat opsional; pilih juga <strong>Akun Kepala Pusat Riset</strong> bila Kapus sudah punya akun berperan Kepala Pusat Riset.</li>
      <li>Akun <strong>Kepala Pusat Riset</strong> dapat mengisi datanya sendiri di <strong>Settings → Profile → Profil Kepala Pusat Riset</strong>: isi nama beserta gelar, NIP, jabatan, pangkat/golongan, kota tanda tangan, serta No. HP dan surel. Satu akun memimpin satu pusat riset. No. HP dan surel tidak tercetak dan tidak terlihat oleh periset.</li>
      <li>Pilih <strong>Tambah Proposal</strong>. Isi <strong>Judul Proposal</strong>, <strong>Pelaksana</strong>, tahun anggaran, <strong>Jenis Anggaran</strong> tahun itu, <strong>ID Proyek Tim Program</strong> bila ada, jenis, status, dan periode. Centang minimal satu <strong>Pusat Riset yang Didanai</strong>.</li>
      <li>Di <strong>Rincian Pos RAB</strong>, pilih jenis belanja setiap pos dan isi pagunya; pilih <strong>Tambah Pos</strong> untuk menambah baris. Pilih <strong>Semua Jenis Belanja</strong> bila pagu tidak dirinci per jenis: transaksi dengan jenis belanja yang tidak punya pos sendiri dicatat di pos itu. <strong>Total Pagu RAB</strong> dihitung otomatis. Pos yang sudah dipakai transaksi tidak dapat dihapus atau diturunkan di bawah realisasi dan pengajuan yang menunggu.</li>
      <li>Pilih <strong>Simpan Proposal</strong>. Proposal yang masih punya periset atau transaksi tidak dapat dihapus.</li>
    </ol></div> },
    { title: 'Data Periset & Pagu', Icon: CircleUserRound, content: <div className="card">
      <p>Buka <strong>Manajemen Riset → Data Periset</strong>. Menyimpan proposal tidak otomatis membuat periset. Di <strong>Tambah Periset</strong>, pilih orangnya di <strong>Data Tim Program</strong> bila tersedia (NIP dan pusat riset mengikuti Tim Program), isi nama beserta gelar, pilih <strong>Proposal</strong> dan <strong>Pusat Riset</strong> yang didanai proposal itu, isi <strong>Pagu Anggaran (Rp)</strong>, lalu pilih <strong>Simpan Periset</strong>. PIC hanya dapat mengubah periset di pusat risetnya.</p>
      <p><strong>Kode periset</strong> diisi otomatis dari kode pusat riset ditambah nomor urut per tahun anggaran, misalnya <code>CFC.2.1</code>, dan tampil di samping nama periset. Kode dapat dikoreksi di form periset; kosongkan untuk diisi otomatis lagi. Satu kode tidak dapat dipakai dua kali dalam satu tahun anggaran.</p>
      <p>Total pagu seluruh periset dalam satu proposal tidak boleh melebihi pagu proposal; perhatikan <strong>Sisa pagu proposal</strong> saat mengisi pagu. <strong>Sisa Pagu</strong> di daftar periset adalah pagu periset dikurangi Kredit periset yang sudah disetujui. Kartu <strong>Direktori Tim Program</strong> menampilkan waktu sinkron terakhir; pilih <strong>Sinkronkan dari Tim Program</strong> untuk mengambil data terbaru (hanya membaca data Tim Program).</p>
    </div> },
    { title: 'Data RPD', Icon: ClipboardList, content: <div className="card">
      <p>Periset membuka <strong>Manajemen Riset → Data RPD</strong>. Pusat riset, nomor proposal, dan nama periset diambil dari data yang ditautkan ke akun. Isi kontak dan NIP Ketua Tim lalu pilih <strong>Simpan Kontak &amp; NIP</strong>, kemudian pilih <strong>Buat Ajuan RPD</strong>. Pilih lokasi penerimaan satu kali di awal formulir (atau isi per barang). Untuk setiap barang, pilih asal <strong>Dalam negeri/e-commerce (×1,25)</strong> atau <strong>Luar negeri (×1,7)</strong> untuk perhitungan HPS, lalu isi nama barang, gambar opsional, spesifikasi, merek/tipe, urgensi, jumlah, satuan, perkiraan harga, dan link referensi.</p>
      <p>Untuk mengisi banyak barang sekaligus, pilih <strong>Unduh Template Import</strong>, isi sheet <strong>Data Barang</strong>, lalu pilih <strong>Import dari Excel</strong>. Gambar ikut terbawa bila disisipkan pada kolom <strong>Gambar Barang</strong> di baris yang sama. Impor mengganti daftar barang yang sedang diedit. Foto besar diperkecil otomatis sebelum diunggah dan disimpan privat.</p>
      <p><strong>Simpan Draf</strong> menyimpan pekerjaan tanpa mengirimkannya. <strong>Ajukan untuk Verifikasi</strong> mengirim ajuan ke PIC pusat riset atau pengelola. Ajuan yang sudah diajukan atau disetujui tetap dapat diedit, tetapi kembali ke status <strong>Menunggu Verifikasi</strong>. Jika berstatus <strong>Perlu Perbaikan</strong>, baca catatan verifikasi, perbaiki, lalu ajukan ulang.</p>
      <p>PIC dan pengelola mencari lalu memilih periset di <strong>Pilih periset</strong> agar daftar hanya menampilkan ajuan periset itu. Pada ajuan berstatus <strong>Menunggu Verifikasi</strong>, pilih <strong>Setujui Ajuan</strong>, atau isi <strong>Catatan verifikasi</strong> lalu pilih <strong>Kembalikan untuk Perbaikan</strong>. Untuk membuat ajuan atas nama periset, pilih periset terlebih dahulu. Untuk PDF atau HPS, centang ajuan (atau <strong>Pilih semua yang tampil</strong>) lalu pilih tombol ekspor; harga RPD asli tidak berubah oleh ekspor HPS.</p>
    </div> },
    { title: 'Pengajuan SPPD', Icon: Send, content: <div className="card">
      <p>Buka <strong>Manajemen Riset → Pengajuan SPPD</strong> lalu pilih <strong>Buat Ajuan SPPD</strong>. Isi peserta (baris pertama adalah pengaju; pilih <strong>Tambah Anggota</strong> untuk peserta lain, maksimal 30 orang), lokasi tujuan, maksud perjalanan, tanggal berangkat dan pulang, transportasi, penginapan, serta tarif uang harian, transport, dan penginapan. Estimasi biaya dihitung otomatis dari tarif × jumlah orang × lama perjalanan.</p>
      <p>Setiap barang dapat diberi <strong>Keluaran / Peruntukan Barang</strong>: tuliskan untuk apa barang itu dipakai dalam hasil akhir penelitian, misalnya dipasang di bagian tertentu roket atau purwarupa. Bila ada, lampirkan juga <strong>Foto Sketsa Peruntukan</strong>. Keduanya opsional dan tampil di kolom Keluaran / Peruntukan pada tabel ajuan. Pada impor Excel, kolom berjudul Keluaran atau Peruntukan ikut terbaca. Keluaran dan sketsanya juga tercetak di Ekspor PDF serta Ekspor Excel RPD/HPS, pada kolom setelah Justifikasi.</p>
      <p>Pilih <strong>Simpan Draf</strong> atau <strong>Ajukan untuk Verifikasi</strong>. PIC pusat riset atau pengelola memverifikasi dengan <strong>Setujui Ajuan</strong>, atau mengisi catatan lalu <strong>Kembalikan untuk Perbaikan</strong>. Pengelola juga dapat membuat ajuan atas nama periset dengan memilih <strong>Periset pengaju</strong>.</p>
      <p>Saat memverifikasi, kolom <strong>Verifikasi</strong> pada tabel barang berisi centang <strong>Dapat dibeli</strong> dan pilihan jenis <strong>Modal</strong> atau <strong>Bahan</strong>. Hapus centang untuk barang yang tidak dapat dibeli: barang tetap tercatat dan dicoret, tidak dihitung di <strong>Total dapat dibeli</strong>, dan tidak masuk Rekap Pembelian. Ajuan hanya dapat disetujui bila minimal satu barang dapat dibeli. Tanda tersimpan saat ajuan disetujui atau dikembalikan, atau dengan <strong>Simpan Tanda</strong>. Periset melihat hasil tanda ini tetapi tidak dapat mengubahnya; barang yang ditolak diberi label <strong>Ditolak</strong> dan otomatis tidak ikut tercetak di PDF maupun ekspor Excel RPD/HPS (nomor urut dan total menyesuaikan).</p>
    </div> },
    { title: 'Tambah Transaksi', Icon: Wallet, content: <div className="card">
      <p>Dari <strong>Dashboard</strong>, pilih <strong>Tambah Transaksi</strong> dan tentukan <strong>Jenis Transaksi</strong>:</p>
      <ul>
        <li><strong>Kredit</strong> untuk pengeluaran. Pilih <strong>Metode Pengadaan</strong>, <strong>Untuk Periset</strong>, dan <strong>Pos Anggaran (Jenis Belanja)</strong>. Proposal mengikuti pilihan periset. Nominal tidak boleh melebihi sisa pagu periset; pengajuan Kredit yang menunggu verifikasi ikut membatasi nominal ini.</li>
        <li><strong>Debet</strong> untuk dana masuk. Transaksi dicatat di <strong>Kas Umum</strong> tanpa proposal, periset, pos RAB, atau metode pengadaan. Untuk Debet yang sangat besar, aplikasi meminta konfirmasi agar jumlah nolnya dipastikan benar.</li>
      </ul>
      <p>Isi <strong>No Transaksi</strong>, <strong>Pengusul</strong>, <strong>Tanggal Transaksi</strong>, uraian, dan nominal. Nama penerima dan <strong>Link Bukti SPJ</strong> bersifat opsional. Sistem membuat <strong>No BKU</strong> saat transaksi disimpan, dengan nomor urut per bulan berdasarkan tanggal transaksi, misalnya <code>001/KAS-BKU/02/2026</code>.</p>
      <p>Pilih <strong>Simpan Draft</strong> untuk melanjutkan nanti atau <strong>Ajukan Persetujuan</strong> untuk mengirimkannya ke pemeriksa.</p>
    </div> },
    { title: 'Verifikasi & Pengajuan Ulang', Icon: CheckCircle2, content: <div className="card"><ol>
      <li><strong>Pemeriksa</strong> (pengelola lain, atau PIC untuk periset di pusat risetnya): buka <strong>Transaksi &amp; Keuangan → Verifikasi Pembayaran</strong>, lalu pilih <strong>Lihat Detail</strong> pada transaksi <strong>Menunggu Verifikasi</strong>. Periksa tanggal, nominal, pos anggaran, penerima, dan bukti SPJ.</li>
      <li>Pilih <strong>Setujui Pengajuan</strong> dan konfirmasi, atau pilih <strong>Tolak Pengajuan</strong> dan isi <strong>Catatan penolakan</strong> yang wajib diisi.</li>
      <li>Untuk menolak pengajuan yang telah disetujui, pilih status <strong>Disetujui</strong>, buka <strong>Lihat Detail</strong>, lalu pilih <strong>Tolak Pengajuan</strong> dan isi catatan penolakan.</li>
      <li><strong>Pengaju:</strong> buka transaksi yang ditolak, baca catatannya, pilih <strong>Perbaiki Pengajuan</strong>, lalu <strong>Ajukan Ulang</strong>. Status kembali ke <strong>Menunggu Verifikasi</strong>.</li>
    </ol></div> },
    { title: 'Tanda Tangan RPD & Rekap Pembelian', Icon: FileText, content: <div className="card">
      <p><strong>Transaksi &amp; Keuangan → Pengajuan RPD</strong> memuat RPD yang sudah disetujui. Cetak RPD dari <strong>Data RPD</strong>, mintakan tanda tangan, lalu centang tanda tangan <strong>Kepala Pusat Riset</strong> (Menyetujui) dan <strong>Ketua Tim Periset</strong> (Pengusul) yang sudah ada, dan unggah dokumen bertanda tangan dengan <strong>Unggah Dokumen TTD</strong>. Setelah ajuan RPD disetujui, cetak PDF dan ekspor Excel otomatis memuat tanda <strong>TT ELEKTRONIK</strong> di kolom Menyetujui dan Pengusul; ajuan yang belum disetujui tetap dengan ruang tanda tangan kosong.</p>
      <p>Periset juga membuka <strong>Transaksi &amp; Keuangan → Pengajuan RPD</strong> untuk RPD miliknya: setelah mendapat tanda tangan Kepala Pusat Riset, periset mengunggah dokumennya dengan <strong>Unggah Dokumen TTD</strong>. Periset hanya dapat menghapus dokumen yang diunggahnya sendiri; centang TTD tetap dicatat pengelola setelah memeriksa dokumen.</p>
      <p><strong>Transaksi &amp; Keuangan → Rekap Pembelian</strong> memuat barang dari RPD yang disetujui, dikelompokkan per ajuan. Pilih pusat riset, periset, dan kelompok RPD. Barang dibagi dalam empat tab. Di <strong>Akan Dibeli</strong>, pilih <strong>Tandai Sudah Dibeli</strong> setelah memesan. Di <strong>Sudah Dibeli</strong>, unggah <strong>Invoice</strong> dan <strong>Tanda Terima Barang</strong>; jika penjual membatalkan pesanan, pilih <strong>Dibatalkan Penjual</strong> (catatan opsional). Barang itu kembali ke Akan Dibeli dengan tanda dibatalkan penjual, sedangkan riwayat dan invoicenya (opsional) ada di tab <strong>Dibatalkan Penjual</strong>. <strong>Tidak Jadi Dibeli</strong> berisi barang yang memang tidak dibeli; barang dapat dipulihkan ke Akan Dibeli. <strong>Ekspor Excel</strong> dan <strong>Cetak PDF</strong> membuat rekap RPD yang sedang dibuka: semua barang dengan status, tanggal beli, riwayat dibatalkan penjual, nama file invoice dan tanda terima, serta biaya admin bila diisi. Rekap Pembelian tidak membuat transaksi: catat pembayarannya sebagai transaksi Kredit.</p>
      <p>Di kartu <strong>Pembayaran &amp; Kwitansi</strong>, pilih <strong>Catat Pembayaran</strong> setelah checkout: isi tanggal bayar, biaya admin beserta keterangannya (misalnya Biaya Admin Tokopedia, opsional), lalu centang barang yang dibayar bersamaan dan sesuaikan nominal yang benar-benar dibayar (awalnya estimasi RPD). Barang itu menjadi Sudah Dibeli dan satu pembayaran menjadi <strong>Pembelian N</strong>. Bila penjual kemudian membatalkan barangnya, barang kembali ke Akan Dibeli dan nominalnya tercatat sebagai <strong>pengembalian saldo</strong> pada pembelian itu. <strong>Unduh Kwitansi</strong> membuat Excel berisi Kwitansi Pembelian N dan Rekap Pembelian N; <strong>Unduh Semua Kwitansi &amp; Rekap</strong> membuat semua pasangan dalam satu file. Uang sejumlah pada kwitansi adalah jumlah pembelian berhasil (jumlah total dikurangi pengembalian saldo). Biaya Admin di PDF dan Excel RPD adalah jumlah biaya admin semua pembayarannya. Data tetap kwitansi (penanda tangan, NIP, kota, kode output, kode akun, format nomor bukti) diisi sekali oleh pengelola di <strong>Transaksi &amp; Keuangan → Pengaturan Kwitansi</strong> dan dapat diubah sebelum mengunduh.</p>
      <p>Bila Google Drive sudah dihubungkan, invoice dan tanda terima yang diunggah tersimpan di Google Drive (folder DFRI PEMBELIAN) dalam susunan TA › Pusat Riset › Periset › RPD › Barang, dan setiap Kwitansi &amp; Rekap yang diunduh pengelola ikut tersimpan (menimpa versi sebelumnya) di folder <strong>Kwitansi &amp; Rekap</strong> RPD tersebut. Dokumen Drive tetap dibuka dari Rekap Pembelian; tautan <strong>Drive</strong> membukanya langsung di Google Drive bagi akun yang diberi akses ke folder itu. Status koneksi dan pemindahan dokumen lama ada di <strong>Pengaturan Kwitansi → Google Drive</strong>.</p>
    </div> },
    { title: 'Rekap SPPD', Icon: History, content: <div className="card">
      <p>Setelah perjalanan, buka <strong>Transaksi &amp; Keuangan → Rekap SPPD</strong> (hanya memuat SPPD yang disetujui) dan pilih SPPD di <strong>Pilih SPPD</strong>. Unggah dokumen pendukung (Surat Tugas, tiket, invoice penginapan, <strong>Kwitansi</strong> yang wajib, laporan perjalanan, atau dokumen lain; PDF/JPG/PNG/WebP, maksimal 10 MB), isi realisasi setiap komponen di <strong>Rincian biaya</strong> (atau <strong>Isi sesuai estimasi</strong>), pilih pos anggaran dan tanggal realisasi, lalu pilih <strong>Ajukan Realisasi</strong>.</p>
      <p>Realisasi yang diajukan otomatis menjadi transaksi Kredit berstatus <strong>Menunggu Verifikasi</strong>. Pengelola lain menyetujuinya dengan <strong>Setujui Realisasi</strong> atau menolaknya dengan catatan. Selama menunggu, data dikunci; pilih <strong>Tarik Kembali</strong> untuk mengubahnya. Realisasi baru dapat diajukan setelah tanggal berangkat.</p>
    </div> },
    { title: 'Saldo Kas & Sisa Anggaran', Icon: ChartNoAxesCombined, content: <div className="card"><ul>
      <li><strong>Menunggu Verifikasi</strong> di Dashboard merangkum jumlah dan total nominal pengajuan Kredit dan Debet, dengan nominal masing-masing ditampilkan terpisah. Draf tidak termasuk.</li>
      <li><strong>Sisa Anggaran</strong> proposal dan <strong>Sisa Pagu</strong> periset berkurang hanya setelah Kredit terkait disetujui. Kredit yang masih menunggu ditampilkan terpisah, bukan sebagai realisasi.</li>
      <li><strong>Saldo Kas</strong> adalah total Debet disetujui dikurangi Kredit disetujui sampai akhir Tahun Anggaran yang dipilih, termasuk Kas Umum dan semua jenis anggaran; angkanya sama dengan <strong>Saldo Kas Akhir</strong> di Rekap Realisasi. Ini angka neto transaksi yang disetujui, bukan saldo rekening bank atau bukti dana sudah dicairkan. Debet yang masih menunggu atau ditolak tidak menambah saldo, dan Debet tidak mengubah pagu proposal atau periset.</li>
    </ul></div> },
    { title: 'Laporan & Monitoring', Icon: FileText, content: <div className="card"><ul>
      <li><strong>Kartu Kendali Anggaran</strong> menampilkan pagu, realisasi, dan sisa per pos RAB. Pilih <strong>Semua Proposal</strong> atau satu proposal untuk melihat rinciannya.</li>
      <li><strong>Laporan Diagram</strong> menampilkan pagu dan realisasi, status transaksi, serta tren realisasi bulanan. Pilih <strong>Pusat Riset</strong> untuk mempersempit pilihan <strong>Proposal</strong>. Untuk menyertakan transaksi Kas Umum dalam diagram status, gunakan <strong>Semua Pusat Riset</strong> dan <strong>Semua Proposal</strong>.</li>
      <li><strong>Rekap Realisasi</strong> merangkum realisasi (Kredit disetujui, termasuk realisasi SPPD) per bulan, metode pengadaan, jenis belanja, sumber dana, pusat riset, periset, dan proposal, serta saldo kas per bulan. Pilih tahun anggaran, sumber dana, dan pusat riset; baris pemeriksaan hijau berarti semua tabel cocok dengan total realisasi. Pilih <strong>Unduh Excel</strong> untuk mengunduh semua tabel.</li>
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
      <div className="guide-version"><small>Panduan Pengguna</small><strong>Pendanaan Riset · Web Keuangan</strong></div>
    </nav>
    <div className="guide-content">
      <section id="panduan-0"><span className="guide-badge">Pendanaan Riset</span><h1>Panduan Pengguna <span>Web Keuangan</span></h1>
        <p>Pelajari cara menyiapkan data riset, mengajukan dan memverifikasi transaksi, serta membaca laporan anggaran. Panduan ini dapat dibuka dari menu profil → <strong>User Guide</strong>.</p>
        <div className="guide-goal"><CircleAlert size={16} aria-hidden="true" /><div><strong>Alur singkat</strong><p>Pengelola menyiapkan jenis anggaran, pusat riset, proposal beserta RAB, periset, dan akun. Periset mengajukan RPD dan SPPD, lalu PIC pusat riset, Kepala Pusat Riset, atau pengelola memverifikasinya. Pengelola mencatat belanja sebagai transaksi; transaksi baru mengurangi sisa pagu setelah diverifikasi dan disetujui pemeriksa.</p></div></div>
      </section>
      {sections.map(({ title, Icon, content }, i) => <section id={'panduan-' + (i + 1)} key={title}>
        <h2><Icon size={22} aria-hidden="true" />{title}</h2>{content}
      </section>)}
    </div></div>
}
const settingsNav = [['profile', 'Profile'], ['password', 'Password'], ['appearance', 'Appearance']]
function Settings({ path, state, theme, setTheme, changePassword, write, saving }) {
  const user = state.auth.user
  return <><PageHeading title="Settings" subtitle="Manage your profile and account settings" />
    <div className="settings"><nav>{settingsNav.map(([slug, label]) => <Link key={slug} to={'/settings/' + slug} className={path.endsWith('/' + slug) ? 'selected' : ''}>{label}</Link>)}</nav>
      <section>
        {path.endsWith('/profile') && <><h2>Profile information</h2><p>Hubungi administrator untuk mengubah profil.</p>
          <dl className="proposal-summary"><div><dt>Nama</dt><dd>{user.name}</dd></div><div><dt>Alamat email</dt><dd>{user.email}</dd></div></dl>
          {isKapus(state.role) && <KapusProfile state={state} write={write} saving={saving} />}</>}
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

createRoot(document.getElementById('root')).render(<><PageBoundary><App api={dfri} /></PageBoundary><ActionToaster /></>)
