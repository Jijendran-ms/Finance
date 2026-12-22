import { Menu, CircleUserRound, LogOut } from 'lucide-react'
export default function Header({onMenu,user,onLogout}) {
  return <header className="topbar"><button className="icon-button menu-toggle" onClick={onMenu} aria-label="Toggle navigation"><Menu size={22}/></button><div className="header-brand"><div className="header-brand-copy"><strong>Senthur Murugan Finance</strong><span>Finance management workspace</span></div><img className="header-logo" src="/Vel.png" alt="Murugan vel and peacock emblem"/></div><div className="header-right"><span className="header-user"><CircleUserRound size={25}/><span>{user.username}<small>Signed in</small></span></span><button className="logout-button" onClick={onLogout} aria-label="Sign out" title="Sign out"><LogOut size={19}/></button></div></header>
}
