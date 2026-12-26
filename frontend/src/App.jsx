


import {useState,useEffect,useCallback,lazy,Suspense} from 'react'
import {BrowserRouter, NavLink, Navigate, Outlet, Route, Routes, useLocation} from 'react-router-dom'
import {Landmark,LayoutDashboard,Users,Wallet,Banknote,Gem,CalendarClock,ArrowLeftRight,Receipt,ChartNoAxesCombined,Settings,Trash2,PanelLeftClose,PanelLeftOpen,X} from 'lucide-react'
import Header from './components/Header'
import DashboardPage from './pages/DashboardPage'






import {CalendarClock as RepaymentScheduleIcon} from 'lucide-react'

import {HandCoins as DisbursementIcon} from 'lucide-react'

import {ClipboardCheck as ApprovalIcon} from 'lucide-react'


import './styles/dashboard.css'
import LoginPage from './pages/LoginPage'
import {currentUser,signOut} from './services/api'

const ReportsPage = lazy(() => import('./pages/ReportsPage'))
const ExpensesPage = lazy(() => import('./pages/ExpensesPage'))
const TransactionsPage = lazy(() => import('./pages/TransactionsPage'))
const LoanApprovalPage = lazy(() => import('./pages/LoanApprovalPage'))
const LoanDisbursementPage = lazy(() => import('./pages/LoanDisbursementPage'))
const RepaymentSchedulePage = lazy(() => import('./pages/RepaymentSchedulePage'))
const LoanCollectionsPage = lazy(() => import('./pages/LoanCollectionsPage'))
const DuePaymentsPage = lazy(() => import('./pages/DuePaymentsPage'))
const LoanProductMasterPage = lazy(() => import('./pages/LoanProductMasterPage'))
const CustomersPage = lazy(() => import('./pages/WorkspacePages').then(module => ({default: module.CustomersPage})))
const CustomerDetailsPage = lazy(() => import('./pages/WorkspacePages').then(module => ({default: module.CustomerDetailsPage})))
const LoansPage = lazy(() => import('./pages/WorkspacePages').then(module => ({default: module.LoansPage})))
const SettingsPage = lazy(() => import('./pages/WorkspacePages').then(module => ({default: module.SettingsPage})))
const TrashBinPage = lazy(() => import('./pages/WorkspacePages').then(module => ({default: module.TrashBinPage})))
const UsersPage = lazy(() => import('./pages/WorkspacePages').then(module => ({default: module.UsersPage})))

const items=[
  ['Dashboard','/',LayoutDashboard,'dashboard'],['Customers','/customers',Users,'customers'],['Loan accounts','/loans',Wallet,'loans'],['Loan Approval','/loan-approvals',ApprovalIcon,'loanApproval'], ['Loan Disbursement','/loan-disbursements',DisbursementIcon,'loanDisbursements'], ['Repayment Schedule','/repayment-schedules',RepaymentScheduleIcon,'repaymentSchedules'],['Loan Product Master','/loan-products',Landmark,'loanProducts'],['Collections','/collections',Banknote,'admin'],['Gold loans','/gold-loans',Gem,'goldLoans'],['Due Payments','/dues',CalendarClock,'admin'],['Transactions','/transactions',ArrowLeftRight,'transactions'],['Expenses','/expenses',Receipt,'expenses'],['Reports','/reports',ChartNoAxesCombined,'admin'],['User management','/users',Users,'admin'],['Settings','/settings',Settings,'admin'],['Trash bin','/trash',Trash2,'trash'],
]
function hasModule(user,moduleKey){return moduleKey==='admin'?user?.role==='ADMIN':user?.role==='ADMIN'||user?.modules?.includes(moduleKey)}
function ModuleAccess({user,moduleKey,children}){
 if(hasModule(user,moduleKey))return children
 const fallback=items.find(([,,,key])=>key!=='admin'&&hasModule(user,key))?.[1]||'/no-access'
 return <Navigate to={fallback} replace/>
}
function Shell({user,onLogout,logoutError}){
  const [collapsed,setCollapsed]=useState(false)
  const [mobileOpen,setMobileOpen]=useState(false)
  return <div className={'app-shell'+(collapsed?' collapsed':'')}>
    {mobileOpen&&<button className="mobile-overlay" aria-label="Close navigation" onClick={()=>setMobileOpen(false)}/>}
    <aside className={'sidebar'+(mobileOpen?' mobile-open':'')}>
      <div className="brand"><div className="brand-mark"><Landmark size={24}/></div><div className="brand-text"><strong>SM FINANCE</strong><span>Management portal</span></div><button className="icon-button mobile-close" aria-label="Close menu" onClick={()=>setMobileOpen(false)}><X size={20}/></button></div>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Main navigation">{items.filter(([, , ,moduleKey])=>hasModule(user,moduleKey)).map(([label,path,Icon])=><NavLink end={path==='/'} to={path} key={path} title={label} onClick={()=>setMobileOpen(false)}><Icon size={19}/><span>{label}</span></NavLink>)}</nav>
      <div className="sidebar-bottom"><div className="environment" aria-hidden="true"><span className="dot"/></div><button className="collapse-button" onClick={()=>setCollapsed(v=>!v)} aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} title={collapsed?'Expand sidebar':'Collapse sidebar'}>{collapsed?<PanelLeftOpen size={19}/>:<PanelLeftClose size={19}/>}</button></div>
    </aside>
    <div className="main-shell"><Header user={user} onLogout={onLogout} onMenu={()=>setMobileOpen(v=>!v)}/>{logoutError&&<div className="logout-error" role="alert">{logoutError}</div>}<main className="main-content">{user.moduleAccessReady===false&&<div className="notice" role="status">Module access migration is pending. {user.role==='ADMIN'?'Apply backend/migrations/003_create_user_module_access.sql in MySQL Workbench, then reload.':'Your account has Dashboard access until an administrator completes module setup.'}</div>}<Suspense fallback={
        <div className="auth-loading" role="status">
          Loading module...
        </div>
      }>
        <Outlet/>
      </Suspense></main><footer>Senthur Murugan Finance · Phase 1 preview · No real transactions</footer></div>
  </div>
}
function AuthenticatedRoutes(){
 const [auth,setAuth]=useState({status:'checking',user:null})
 const [logoutError,setLogoutError]=useState('')
 const location=useLocation()
 const verify=useCallback((signal)=>currentUser(signal).then(user=>{
   if(!signal?.aborted)setAuth({status:'signed-in',user})
 }).catch(e=>{if(!signal?.aborted)setAuth({status:e.response?.status===401?'signed-out':'unavailable',user:null})}),[])
 useEffect(()=>{
   const controller=new AbortController()
   verify(controller.signal)
   const timer=setInterval(()=>verify(controller.signal),60000)
   return ()=>{controller.abort();clearInterval(timer)}
 },[verify])
 async function logout(){
   setLogoutError('')
   try{await signOut();setAuth({status:'signed-out',user:null})}
   catch{setLogoutError('Unable to sign out. Check your connection and retry.')}
 }
 if(auth.status==='checking')return <div className="auth-loading" role="status">Checking session…</div>
 if(auth.status==='unavailable')return <div className="auth-loading"><div className="auth-unavailable"><h2>Backend unavailable</h2><p>Start the local Finance backend on port 5057, then retry.</p><button className="button primary" onClick={()=>verify()}>Retry</button></div></div>
 if(auth.status==='signed-out')return <Routes><Route path="/login" element={<LoginPage onSuccess={user=>setAuth({status:'signed-in',user})}/>}/><Route path="*" element={<Navigate to="/login" replace state={{from:location.pathname+location.search}}/>}/></Routes>
 return <Routes><Route path="/login" element={<Navigate to="/" replace/>}/><Route element={<Shell user={auth.user} onLogout={logout} logoutError={logoutError}/>}>
  <Route index element={<ModuleAccess user={auth.user} moduleKey="dashboard"><DashboardPage user={auth.user}/></ModuleAccess>}/>
  <Route path="customers" element={<ModuleAccess user={auth.user} moduleKey="customers"><CustomersPage user={auth.user}/></ModuleAccess>}/>
  <Route path="customers/:id" element={<ModuleAccess user={auth.user} moduleKey="customers"><CustomerDetailsPage user={auth.user}/></ModuleAccess>}/>
  <Route path="loans" element={<ModuleAccess user={auth.user} moduleKey="loans"><LoansPage user={auth.user}/></ModuleAccess>}/>
  <Route path="loan-approvals" element={<ModuleAccess user={auth.user} moduleKey="loanApproval"><LoanApprovalPage user={auth.user}/></ModuleAccess>}/>
  <Route path="loan-disbursements" element={<ModuleAccess user={auth.user} moduleKey="loanDisbursements"><LoanDisbursementPage user={auth.user}/></ModuleAccess>}/>
  <Route path="repayment-schedules" element={<ModuleAccess user={auth.user} moduleKey="repaymentSchedules"><RepaymentSchedulePage user={auth.user}/></ModuleAccess>}/>
  <Route path="loan-products" element={<ModuleAccess user={auth.user} moduleKey="loanProducts"><LoanProductMasterPage user={auth.user}/></ModuleAccess>}/>
  <Route path="gold-loans" element={<ModuleAccess user={auth.user} moduleKey="goldLoans"><LoansPage user={auth.user} gold/></ModuleAccess>}/>
  <Route path="dues" element={<ModuleAccess user={auth.user} moduleKey="admin"><DuePaymentsPage/></ModuleAccess>}/>
  <Route path="collections" element={<ModuleAccess user={auth.user} moduleKey="admin"><LoanCollectionsPage/></ModuleAccess>}/>
  <Route path="transactions" element={<ModuleAccess user={auth.user} moduleKey="transactions"><TransactionsPage/></ModuleAccess>}/>
  <Route path="expenses" element={<ModuleAccess user={auth.user} moduleKey="expenses"><ExpensesPage/></ModuleAccess>}/>
  <Route path="reports" element={<ModuleAccess user={auth.user} moduleKey="admin"><ReportsPage/></ModuleAccess>}/>
  <Route path="users" element={<ModuleAccess user={auth.user} moduleKey="admin"><UsersPage/></ModuleAccess>}/>
  <Route path="settings" element={<ModuleAccess user={auth.user} moduleKey="admin"><SettingsPage/></ModuleAccess>}/>
  <Route path="trash" element={<ModuleAccess user={auth.user} moduleKey="trash"><TrashBinPage user={auth.user}/></ModuleAccess>}/>
  <Route path="no-access" element={<div className="module-empty"><h2>No modules assigned</h2><p>Ask an administrator to grant access to at least one module.</p></div>}/>
  <Route path="*" element={<Navigate to="/" replace/>}/>
 </Route></Routes>
}

export default function App(){return <BrowserRouter><AuthenticatedRoutes/></BrowserRouter>}
