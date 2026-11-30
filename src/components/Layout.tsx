import { ReactNode, useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { LogOut, LayoutDashboard, FileText, Mail, Upload, ChevronRight, ChevronDown, Briefcase, Trash2, MessageSquareText } from 'lucide-react';
import trizenLogo from '../../assets/trizenlogo.png';

interface LayoutProps {
  children: ReactNode;
}

/** Derive a human-readable page title from a pathname segment */
function segmentLabel(segment: string): string {
  return segment
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function Layout({ children }: LayoutProps) {
  const { user, logout, isAdmin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [now, setNow] = useState(new Date());
  const [isCareersPortalOpen, setIsCareersPortalOpen] = useState(
    location.pathname.startsWith('/applications') ||
    location.pathname === '/jobs' ||
    location.pathname === '/email-notifications'
  );

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  if (!isAdmin) {
    return null;
  }

  const navItem = (
    to: string,
    label: string,
    icon: ReactNode,
    exact = true,
    nested = false,
    disabled = false
  ) => {
    const isActive = exact
      ? location.pathname === to
      : location.pathname === to || (
        location.pathname.startsWith(to + '/') &&
        !(to === '/applications' && location.pathname === '/applications/bin')
      );

    return (
      <Link
        to={to}
        aria-current={isActive ? 'page' : undefined}
        tabIndex={disabled ? -1 : undefined}
        className={`group relative flex items-center gap-3 rounded-lg mb-1 py-2.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 ${
          isActive
            ? 'border-l-[3px] border-brand-primary bg-brand-primary/10 pl-[13px] text-brand-primary'
            : 'border-l-[3px] border-transparent pl-[13px] text-gray-600 hover:bg-gray-100 hover:text-gray-900'
        } ${nested ? 'px-3' : 'px-4'}`}
      >
        <span className={`shrink-0 ${isActive ? 'text-brand-primary' : 'text-gray-400 group-hover:text-gray-600'}`}>
          {icon}
        </span>
        <span>{label}</span>
      </Link>
    );
  };

  const userInitial = user?.firstName
    ? user.firstName.charAt(0).toUpperCase()
    : '?';
  const isCareersPortalActive =
    location.pathname.startsWith('/applications') ||
    location.pathname === '/jobs' ||
    location.pathname === '/email-notifications';

  // Build breadcrumb segments from pathname
  const segments = location.pathname.split('/').filter(Boolean);

  const formattedDate = now.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Sidebar */}
      <aside className="fixed left-0 top-0 h-full w-64 bg-white border-r border-gray-200 shadow-[2px_0_8px_0_rgba(0,0,0,0.04)] flex flex-col">

        {/* Brand area */}
        <div className="relative overflow-hidden border-b border-white/10 bg-gradient-to-br from-[#03045E] via-[#052A72] to-[#0077B6] px-5 py-5">
          <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-cyan-300/10 blur-2xl" />
          <div className="relative">
            <img src={trizenLogo} alt="Trizen" className="h-10 w-44 object-contain object-left" />
            <div className="mt-3 flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-300 shadow-[0_0_8px_rgba(103,232,249,0.8)]" />
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-100">
                Main Admin Portal
              </p>
            </div>
          </div>
        </div>

        {/* Nav */}
        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-5">
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-gray-400">
            Workspace
          </p>
          {navItem('/dashboard', 'Dashboard', <LayoutDashboard className="h-4 w-4" />)}
          <button
            type="button"
            aria-expanded={isCareersPortalOpen}
            aria-controls="careers-portal-navigation"
            onClick={() => setIsCareersPortalOpen((open) => !open)}
            className={`group mt-1 flex w-full items-center justify-between rounded-lg border-l-[3px] px-[13px] py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 ${
              isCareersPortalActive
                ? 'border-brand-primary bg-brand-primary/10 text-brand-primary'
                : 'border-transparent text-gray-600 hover:bg-gray-100 hover:text-gray-900'
            }`}
          >
            <span className="flex items-center gap-3">
              <Briefcase className={`h-4 w-4 ${isCareersPortalActive ? 'text-brand-primary' : 'text-gray-400 group-hover:text-gray-600'}`} />
              Careers Portal
            </span>
            <ChevronDown className={`h-4 w-4 transition-transform duration-300 ease-in-out ${isCareersPortalOpen ? 'rotate-180' : ''}`} />
          </button>
          <div
            id="careers-portal-navigation"
            aria-hidden={!isCareersPortalOpen}
            className={`ml-3 mt-1 overflow-hidden border-l border-gray-200 pl-2 transition-[max-height,opacity,transform] duration-300 ease-in-out ${
              isCareersPortalOpen
                ? 'max-h-56 translate-y-0 opacity-100'
                : 'pointer-events-none max-h-0 -translate-y-1 opacity-0'
            }`}
          >
            {navItem('/applications', 'Applications', <FileText className="h-4 w-4" />, false, true, !isCareersPortalOpen)}
            {navItem('/applications/bin', 'Bin', <Trash2 className="h-4 w-4" />, true, true, !isCareersPortalOpen)}
            {navItem('/jobs', 'Job Management', <Briefcase className="h-4 w-4" />, true, true, !isCareersPortalOpen)}
            {navItem('/email-notifications', 'Email Notifications', <Mail className="h-4 w-4" />, true, true, !isCareersPortalOpen)}
          </div>
          <div className="mt-2">
            {navItem('/project-enquiries', 'Trizen Enquiries', <MessageSquareText className="h-4 w-4" />)}
          </div>

          <div className="my-4 border-t border-gray-100" />

          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-gray-400">
            Communication
          </p>
          {navItem('/bulk-email-upload', 'Bulk Email Upload', <Upload className="h-4 w-4" />)}
        </nav>

        {/* Pinned user + logout footer */}
        <div className="border-t border-gray-100 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-full bg-brand-primary/10 flex items-center justify-center shrink-0">
              <span className="text-brand-primary text-sm font-semibold leading-none">{userInitial}</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-800 truncate leading-tight">
                {user?.firstName} {user?.lastName}
              </p>
              <p className="text-[11px] text-gray-400 leading-tight mt-0.5">Administrator</p>
            </div>
            {/* Logout button with tooltip */}
            <div className="relative group/logout shrink-0">
              <button
                onClick={handleLogout}
                title="Logout"
                className="p-1.5 rounded-md text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors duration-150"
              >
                <LogOut className="h-4 w-4" />
              </button>
              <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2 py-1 rounded bg-gray-800 text-white text-[11px] whitespace-nowrap opacity-0 group-hover/logout:opacity-100 transition-opacity duration-150 shadow-md">
                Logout
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="ml-64 min-h-screen">

        {/* Top navigation bar */}
        <header className="sticky top-0 z-10 bg-white border-b border-gray-200 shadow-sm">
          <div className="flex items-center justify-between px-6 h-14">
            {/* Breadcrumb */}
            <nav className="flex items-center gap-1 text-sm text-gray-500">
              <span className="text-gray-400">Home</span>
              {segments.map((seg, idx) => (
                <span key={idx} className="flex items-center gap-1">
                  <ChevronRight className="h-3.5 w-3.5 text-gray-300" />
                  <span className={idx === segments.length - 1 ? 'font-semibold text-[#03045E]' : 'text-gray-500'}>
                    {segmentLabel(seg)}
                  </span>
                </span>
              ))}
            </nav>

            {/* Right side — date + admin name */}
            <div className="flex items-center gap-4">
              <span className="hidden sm:block text-xs text-gray-400 font-medium">{formattedDate}</span>
              <div className="flex items-center gap-2">
                <div className="h-7 w-7 rounded-full bg-brand-primary/10 flex items-center justify-center">
                  <span className="text-brand-primary text-xs font-bold leading-none">{userInitial}</span>
                </div>
                <span className="text-sm font-medium text-gray-700">
                  {user?.firstName} {user?.lastName}
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
