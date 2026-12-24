import type { ComponentProps } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Feedback, Icon, Skeleton } from '../components/ui';
import { cartUnits } from '../cart/cartModel';
import { cartStore, useCart } from '../cart/useCart';
import { BrandLogoMark } from '../components/BrandLogoMark';
import { SiteFooter } from '../components/SiteFooter';
import { BranchDirectoryContext, useBranchDirectory } from '../components/useBranchOptions';
import {
  ApiClientError,
  apiEnabled,
  currentUser,
  hasAccessToken,
  logout,
  restoreSession,
} from '../api/client';
import type { DemoScenario } from '../fixtures/types';
import { fixtureCustomers, fixtureEmployees, fixtureRoles } from '../fixtures/studio';
import { CatalogPage } from '../pages/CatalogPage';
import { BookingPage } from '../pages/BookingPage';
import { DashboardPage } from '../pages/DashboardPage';
import { OrdersPage } from '../pages/OrdersPage';
import { OrderDetailShell } from '../pages/OrderDetailShell';
import { AccountPage, CostumeDetailPage, MyRentalsPage } from '../pages/CustomerFeatures';
import { CounterRentalPage } from '../pages/StaffFeatures';
import { InventoryPage, TransfersPage } from '../pages/InventoryFeatures';
import { CrmPage } from '../pages/CrmFeatures';
import { AuthPage } from '../pages/AuthPage';
import {
  BranchesPage,
  CatalogAdminPage,
  EmployeesPage,
  PoliciesPage,
  ReportsPage,
  RolesPage,
} from '../pages/AdminFeatures';
import { PromotionsPage } from '../pages/PromotionsPage';
import { AdminReviewsPage } from '../pages/ReviewFeatures';
import { ChatInbox } from '../chat/ChatInbox';
import { CustomerChat } from '../chat/CustomerChat';
import {
  actorGroupFromRoleCode,
  actorGroupFromRoles,
  canActorAccessScreen,
  canActorUsePath,
  defaultPathForActor,
  pathFor,
  portalAreaForPath,
  readRoute,
  type ActorGroup,
  type Navigate,
  type Screen,
} from './routes';

const scenarios: { value: DemoScenario; label: string }[] = [
  { value: 'normal', label: 'Bình thường' },
  { value: 'loading', label: 'Đang tải' },
  { value: 'empty', label: 'Trống' },
  { value: 'error', label: 'Lỗi mạng' },
  { value: 'conflict', label: 'Xung đột bộ' },
  { value: 'version', label: 'Đơn bị sửa' },
  { value: 'cancelled', label: 'Khách đã hủy' },
  { value: 'permission', label: 'Mất quyền' },
  { value: 'bankPending', label: 'Chuyển khoản chờ đối soát' },
  { value: 'refundFailed', label: 'Hoàn cọc thất bại' },
  { value: 'barcodeMissing', label: 'Không thấy barcode' },
  { value: 'barcodeOtherBranch', label: 'Barcode khác chi nhánh' },
  { value: 'unitBlocked', label: 'Bộ bị block' },
];
type DemoRole = 'CUSTOMER' | 'SALES_STAFF' | 'INVENTORY_STAFF' | 'ADMIN';
type ApiIdentity = Awaited<ReturnType<typeof currentUser>>;
const guestCustomerNav: { screen: Screen; label: string }[] = [
  { screen: 'booking', label: 'Đặt thuê' },
];
const customerNav: { screen: Screen; label: string }[] = [
  ...guestCustomerNav,
  { screen: 'myRentals', label: 'Đơn của tôi' },
  { screen: 'account', label: 'Tài khoản' },
];
const staffNav: { screen: Screen; label: string; roles: DemoRole[] }[] = [
  { screen: 'dashboard', label: 'Bảng việc', roles: ['SALES_STAFF', 'INVENTORY_STAFF'] },
  { screen: 'orders', label: 'Đơn thuê', roles: ['SALES_STAFF', 'INVENTORY_STAFF'] },
  { screen: 'counter', label: 'Tạo tại quầy', roles: ['SALES_STAFF'] },
  { screen: 'inventory', label: 'Kho', roles: ['SALES_STAFF', 'INVENTORY_STAFF'] },
  { screen: 'transfers', label: 'Điều chuyển', roles: ['INVENTORY_STAFF'] },
  { screen: 'crm', label: 'Khách hàng', roles: ['SALES_STAFF'] },
  { screen: 'chatInbox', label: 'Tin nhắn', roles: ['SALES_STAFF'] },
  { screen: 'staffReports', label: 'Báo cáo', roles: ['SALES_STAFF'] },
  { screen: 'staffAccount', label: 'Tài khoản', roles: ['SALES_STAFF', 'INVENTORY_STAFF'] },
];
const adminNav: { screen: Screen; label: string; roles: DemoRole[] }[] = [
  { screen: 'reports', label: 'Tổng quan', roles: ['ADMIN'] },
  { screen: 'adminOrders', label: 'Đơn thuê', roles: ['ADMIN'] },
  { screen: 'adminCounter', label: 'Tạo tại quầy', roles: ['ADMIN'] },
  { screen: 'adminInventory', label: 'Kho', roles: ['ADMIN'] },
  { screen: 'adminTransfers', label: 'Điều chuyển', roles: ['ADMIN'] },
  { screen: 'adminCrm', label: 'Khách hàng', roles: ['ADMIN'] },
  { screen: 'adminChatInbox', label: 'Tin nhắn', roles: ['ADMIN'] },
  { screen: 'adminReviews', label: 'Đánh giá', roles: ['ADMIN'] },
  { screen: 'adminCatalog', label: 'Danh mục', roles: ['ADMIN'] },
  { screen: 'employees', label: 'Nhân viên', roles: ['ADMIN'] },
  { screen: 'roles', label: 'Vai trò', roles: ['ADMIN'] },
  { screen: 'branches', label: 'Chi nhánh', roles: ['ADMIN'] },
  { screen: 'policies', label: 'Chính sách', roles: ['ADMIN'] },
  { screen: 'promotions', label: 'Ưu đãi', roles: ['ADMIN'] },
];
const staffNavGroups: { id: string; label: string; screens: Screen[] }[] = [
  { id: 'overview', label: 'Tổng quan', screens: ['dashboard'] },
  { id: 'orders', label: 'Đơn thuê', screens: ['orders'] },
  { id: 'counter', label: 'Tạo tại quầy', screens: ['counter'] },
  { id: 'inventory', label: 'Kho', screens: ['inventory'] },
  { id: 'transfers', label: 'Điều chuyển', screens: ['transfers'] },
  { id: 'customers', label: 'Khách hàng', screens: ['crm'] },
  { id: 'chat', label: 'Tin nhắn', screens: ['chatInbox'] },
  { id: 'reports', label: 'Báo cáo', screens: ['staffReports'] },
  { id: 'account', label: 'Tài khoản', screens: ['staffAccount'] },
];
const adminNavGroups: { id: string; label: string; screens: Screen[] }[] = [
  { id: 'overview', label: 'Tổng quan', screens: ['reports'] },
  { id: 'orders', label: 'Đơn thuê', screens: ['adminOrders'] },
  { id: 'counter', label: 'Tạo tại quầy', screens: ['adminCounter'] },
  { id: 'inventory', label: 'Kho', screens: ['adminInventory'] },
  { id: 'transfers', label: 'Điều chuyển', screens: ['adminTransfers'] },
  { id: 'customers', label: 'Khách hàng', screens: ['adminCrm'] },
  { id: 'chat', label: 'Tin nhắn', screens: ['adminChatInbox'] },
  { id: 'reviews', label: 'Đánh giá', screens: ['adminReviews'] },
  { id: 'catalog', label: 'Danh mục', screens: ['adminCatalog'] },
  {
    id: 'settings',
    label: 'Cấu hình',
    screens: ['employees', 'roles', 'branches', 'policies', 'promotions'],
  },
];
const staffNavIcons: Partial<Record<Screen, ComponentProps<typeof Icon>['name']>> = {
  dashboard: 'grid',
  orders: 'clipboard',
  counter: 'plus',
  inventory: 'box',
  transfers: 'swap',
  crm: 'users',
  chatInbox: 'message',
  staffReports: 'chart',
  staffAccount: 'user',
  reports: 'grid',
  adminOrders: 'clipboard',
  adminCounter: 'plus',
  adminInventory: 'box',
  adminTransfers: 'swap',
  adminCrm: 'user',
  adminChatInbox: 'message',
  adminReviews: 'star',
  adminCatalog: 'tag',
  employees: 'users',
  roles: 'shield',
  branches: 'store',
  policies: 'document',
  promotions: 'percent',
};
const sidebarCollapsedKey = 'costume-rental.sidebar-collapsed';
const wideStaffNavQuery = '(min-width: 1200px)';
/** Wide screens remember the choice; narrower ones start with the icon rail. */
function initialSidebarCollapsed() {
  if (!window.matchMedia(wideStaffNavQuery).matches) return true;
  try {
    return window.localStorage.getItem(sidebarCollapsedKey) === '1';
  } catch {
    return false;
  }
}
const isStaff = (screen: Screen) =>
  ![
    'catalog',
    'detail',
    'booking',
    'myRentals',
    'myRentalDetail',
    'account',
    'login',
    'register',
    'forgotPassword',
    'notFound',
  ].includes(screen);
function resolveAuthAudience(params: URLSearchParams): ActorGroup {
  const portal = params.get('portal')?.toUpperCase();
  if (portal === 'ADMIN' || portal === 'STAFF') return portal;
  const next = params.get('next');
  if (next) {
    try {
      const area = portalAreaForPath(new URL(next, window.location.origin).pathname);
      if (area === 'ADMIN' || area === 'STAFF') return area;
    } catch {
      // An invalid return path must not change the login audience.
    }
  }
  return 'CUSTOMER';
}
const requiredPermissions: Partial<Record<Screen, string[]>> = {
  dashboard: ['rentals.read.branch', 'rentals.read.all'],
  orders: ['rentals.read.branch', 'rentals.read.all'],
  counter: ['rentals.manage.branch', 'rentals.manage.all'],
  active: ['rentals.read.branch', 'rentals.read.all'],
  inventory: ['inventory.read.branch', 'inventory.read.all'],
  transfers: [
    'transfers.read.branch',
    'transfers.read.all',
    'transfers.manage.branch',
    'transfers.manage.all',
  ],
  crm: ['crm.read.branch', 'crm.read.all'],
  chatInbox: ['crm.read.branch', 'crm.read.all'],
  adminCatalog: ['catalog.read.all', 'catalog.manage.all'],
  employees: ['staff.read.all', 'staff.manage.all'],
  roles: ['rbac.read.all', 'rbac.manage.all'],
  branches: ['branches.read.all', 'branches.manage.all'],
  policies: ['policies.read.all', 'policies.manage.all'],
  promotions: ['promotions.read.all'],
  reports: ['reports.read.all', 'reports.read.branch'],
  staffReports: ['reports.read.all', 'reports.read.branch'],
  adminOrders: ['rentals.read.branch', 'rentals.read.all'],
  adminCounter: ['rentals.manage.branch', 'rentals.manage.all'],
  adminActive: ['rentals.read.branch', 'rentals.read.all'],
  adminInventory: ['inventory.read.branch', 'inventory.read.all'],
  adminTransfers: [
    'transfers.read.branch',
    'transfers.read.all',
    'transfers.manage.branch',
    'transfers.manage.all',
  ],
  adminCrm: ['crm.read.branch', 'crm.read.all'],
  adminChatInbox: ['crm.read.branch', 'crm.read.all'],
  adminReviews: ['catalog.manage.all'],
};

const activeBranchStorageKey = 'costume-rental.active-branch';

function readStoredActiveBranch() {
  try {
    return window.localStorage.getItem(activeBranchStorageKey) ?? 'Chi nhánh Quận 1';
  } catch {
    return 'Chi nhánh Quận 1';
  }
}

export default function StudioApp() {
  const branchDirectory = useBranchDirectory();
  return (
    <BranchDirectoryContext value={branchDirectory}>
      <StudioAppContent branchDirectory={branchDirectory} />
    </BranchDirectoryContext>
  );
}

function StudioAppContent({
  branchDirectory,
}: {
  branchDirectory: ReturnType<typeof useBranchDirectory>;
}) {
  const [route, setRoute] = useState(readRoute);
  const [scenario, setScenario] = useState<DemoScenario>('normal');
  const [role, setRole] = useState<DemoRole>('ADMIN');
  const [apiIdentity, setApiIdentity] = useState<ApiIdentity>();
  const [apiSessionError, setApiSessionError] = useState<string>();
  const [apiSessionReady, setApiSessionReady] = useState(!apiEnabled || import.meta.env.DEV);
  const {
    items: publicBranches,
    ids: apiBranchIds,
    ready: apiBranchesReady,
    error: apiBranchesFailed,
    retry: retryBranches,
  } = branchDirectory;
  const [sessionRetryRevision, setSessionRetryRevision] = useState(0);
  const [branch, setBranch] = useState(readStoredActiveBranch);
  const changeWorkingBranch = (value: string) => {
    const selection = apiIdentity ? (apiBranchIds[value] ?? value) : value;
    setBranch(selection);
    try {
      window.localStorage.setItem(activeBranchStorageKey, selection);
    } catch {
      // The selected branch remains available for this session when storage is disabled.
    }
  };
  const [customerCode, setCustomerCode] = useState('KH-001');
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileStaffNav, setMobileStaffNav] = useState(
    () => window.matchMedia('(max-width: 767px)').matches,
  );
  const [wideStaffNav, setWideStaffNav] = useState(
    () => window.matchMedia(wideStaffNavQuery).matches,
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(initialSidebarCollapsed);
  const [signingOut, setSigningOut] = useState(false);
  const [expandedStaffGroup, setExpandedStaffGroup] = useState<string | null>(
    () =>
      [...staffNavGroups, ...adminNavGroups].find((group) => group.screens.includes(route.screen))
        ?.id ?? null,
  );
  const [demoControlsOpen, setDemoControlsOpen] = useState(false);
  const [, setAccessRevision] = useState(0);
  const mainRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const restoreMenuFocusRef = useRef(false);
  const sectionNavRef = useRef<HTMLElement>(null);
  const customerNavRef = useRef<HTMLElement>(null);
  const previousRouteRef = useRef(route);
  useEffect(() => {
    if (previousRouteRef.current === route) return;
    previousRouteRef.current = route;
    mainRef.current?.focus({ preventScroll: true });
  }, [route]);
  const closeStaffMenu = useCallback((restoreFocus: boolean) => {
    restoreMenuFocusRef.current = restoreFocus;
    setMenuOpen(false);
  }, []);
  const syncRoute = useCallback((nextRoute: ReturnType<typeof readRoute>) => {
    setRoute(nextRoute);
    const activeGroup = [...staffNavGroups, ...adminNavGroups].find((group) =>
      group.screens.includes(nextRoute.screen),
    );
    if (activeGroup) setExpandedStaffGroup(activeGroup.id);
  }, []);
  useEffect(() => {
    const onPop = () => {
      syncRoute(readRoute());
      closeStaffMenu(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [syncRoute, closeStaffMenu]);
  useEffect(() => {
    const refresh = () => setAccessRevision((value) => value + 1);
    window.addEventListener('fixture-access-updated', refresh);
    return () => window.removeEventListener('fixture-access-updated', refresh);
  }, []);
  useEffect(() => {
    if (!apiEnabled) return;
    let active = true;
    const syncIdentity = async () => {
      if (active) {
        setApiSessionReady(false);
        setApiSessionError(undefined);
      }
      try {
        const identity = hasAccessToken() ? await currentUser() : await restoreSession();
        if (active) {
          setApiIdentity(identity);
          setApiSessionError(undefined);
        }
      } catch (error) {
        if (active) {
          setApiIdentity(undefined);
          setApiSessionError(
            error instanceof ApiClientError && error.status === 429
              ? 'Studio đang giới hạn số yêu cầu từ kết nối này. Hãy đợi một lúc rồi thử xác minh lại; không cần đăng nhập lại.'
              : error instanceof ApiClientError && (error.status === 0 || error.status >= 500)
                ? 'Chưa kết nối được máy chủ để xác minh phiên làm việc. Hãy kiểm tra kết nối rồi thử lại.'
                : undefined,
          );
        }
      } finally {
        if (active) setApiSessionReady(true);
      }
    };
    const refreshIdentity = () => {
      void syncIdentity();
    };
    void syncIdentity();
    window.addEventListener('api-session-changed', refreshIdentity);
    return () => {
      active = false;
      window.removeEventListener('api-session-changed', refreshIdentity);
    };
  }, [sessionRetryRevision]);
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 767px)');
    const wide = window.matchMedia(wideStaffNavQuery);
    const update = () => {
      setMobileStaffNav(mobile.matches);
      setWideStaffNav(wide.matches);
      setSidebarCollapsed(initialSidebarCollapsed());
    };
    mobile.addEventListener('change', update);
    wide.addEventListener('change', update);
    return () => {
      mobile.removeEventListener('change', update);
      wide.removeEventListener('change', update);
    };
  }, []);
  const go: Navigate = (screen, params) => {
    window.history.pushState(null, '', pathFor(screen, params));
    syncRoute(readRoute());
    closeStaffMenu(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const adminGo: Navigate = (screen, params) => {
    const adminTarget: Partial<Record<Screen, Screen>> = {
      dashboard: 'reports',
      orders: 'adminOrders',
      handover: 'adminHandover',
      return: 'adminReturn',
      counter: 'adminCounter',
      active: 'adminActive',
      inventory: 'adminInventory',
      transfers: 'adminTransfers',
      crm: 'adminCrm',
      staffReports: 'reports',
    };
    go(adminTarget[screen] ?? screen, params);
  };
  const finishAuthentication = async (next?: string) => {
    const identity = await currentUser();
    setApiIdentity(identity);
    setApiSessionError(undefined);
    setApiSessionReady(true);
    window.dispatchEvent(new Event('api-session-changed'));
    const actorGroup = actorGroupFromRoles(identity.roles);
    let destination = defaultPathForActor(actorGroup);
    if (next) {
      try {
        const requested = new URL(next, window.location.origin);
        const isAuthPath = [
          '/dang-nhap',
          '/dang-ky',
          '/quen-mat-khau',
          '/auth/google/callback',
        ].includes(requested.pathname);
        if (
          requested.origin === window.location.origin &&
          requested.pathname.startsWith('/') &&
          !requested.pathname.startsWith('//') &&
          !isAuthPath &&
          canActorUsePath(actorGroup, requested.pathname)
        ) {
          destination = requested.pathname + requested.search + requested.hash;
        }
      } catch {
        // Ignore malformed or external redirect targets and use the role-based destination.
      }
    }
    window.history.replaceState(null, '', destination);
    syncRoute(readRoute());
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
    } catch {
      // The API client clears the local token even when the network request fails.
    } finally {
      setApiIdentity(undefined);
      setApiSessionError(undefined);
      setApiSessionReady(true);
      window.dispatchEvent(new Event('api-session-changed'));
      const area = portalAreaForPath(window.location.pathname);
      if (area === 'ADMIN' || area === 'STAFF') go('login', { portal: area });
      else go('catalog');
      setSigningOut(false);
    }
  };
  const activeRole: DemoRole =
    (apiIdentity?.roles.find((entry) => entry.actorGroup === actorGroupFromRoles(apiIdentity.roles))
      ?.roleCode as DemoRole | undefined) ?? role;
  const actorGroup: ActorGroup = apiIdentity
    ? actorGroupFromRoles(apiIdentity.roles)
    : actorGroupFromRoleCode(activeRole);
  const staff = isStaff(route.screen);
  // The callback restores the intended route after session recovery.
  const completingGoogleSignIn =
    route.screen === 'login' && route.params.get('status') === 'success';
  useEffect(() => {
    const area = portalAreaForPath(window.location.pathname);
    document.title =
      area === 'ADMIN'
        ? 'Quản trị · Studio Trang Phục'
        : area === 'STAFF'
          ? 'Vận hành · Studio Trang Phục'
          : 'Studio Trang Phục · Thuê trang phục';
  }, [route.screen]);
  const wrongPortal = Boolean(
    apiIdentity && !completingGoogleSignIn && !canActorAccessScreen(actorGroup, route.screen),
  );
  // Người dùng chủ động mở khu vận hành/quản trị bằng tài khoản không đủ quyền: giải thích thay vì
  // âm thầm chuyển trang.
  const requestedPortal =
    route.screen === 'login'
      ? new URLSearchParams(window.location.search).get('portal')?.toUpperCase()
      : portalAreaForPath(window.location.pathname);
  const portalDenied =
    wrongPortal &&
    actorGroup !== 'ADMIN' &&
    (requestedPortal === 'STAFF' || requestedPortal === 'ADMIN') &&
    requestedPortal !== actorGroup;
  const productionApiMode = apiEnabled && !import.meta.env.DEV;
  const authSessionResolving = productionApiMode && !apiSessionReady;
  const staffNavigationPending =
    staff && productionApiMode && (!apiSessionReady || (!!apiIdentity && !apiBranchesReady));
  const staffSessionUnverified = staff && productionApiMode && !apiIdentity;
  const staffSessionCheckFailed =
    staffSessionUnverified && apiSessionReady && Boolean(apiSessionError);
  const staffSessionMissing = staffSessionUnverified && apiSessionReady && !apiSessionError;
  const mobileDrawerOpen = staff && menuOpen && mobileStaffNav;
  const sidebarRail = staff && !mobileStaffNav && sidebarCollapsed;
  // Between phone and desktop widths the opened sidebar floats over the page.
  const sidebarFloating = staff && !mobileStaffNav && !wideStaffNav && !sidebarCollapsed;
  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    if (!wideStaffNav) return;
    try {
      window.localStorage.setItem(sidebarCollapsedKey, next ? '1' : '0');
    } catch {
      // The choice still applies until the page is reloaded.
    }
  };
  const openStaffScreen = (screen: Screen) => {
    if (sidebarFloating) setSidebarCollapsed(true);
    go(screen);
  };
  useEffect(() => {
    if (mobileStaffNav && !mobileDrawerOpen) return;
    const navigation = sectionNavRef.current;
    const scroller = mobileStaffNav ? navigation : navigation?.querySelector('nav');
    const active = scroller?.querySelector('a.active');
    if (!scroller || !active) return;
    const viewport = scroller.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    if (item.top < viewport.top) scroller.scrollTop += item.top - viewport.top;
    else if (item.bottom > viewport.bottom) scroller.scrollTop += item.bottom - viewport.bottom;
  }, [route.screen, apiIdentity, apiBranchIds, branch, mobileStaffNav, mobileDrawerOpen]);
  useEffect(() => {
    if (staff || !menuOpen) return;
    const navigation = customerNavRef.current;
    if (!navigation) return;

    const firstFocusable = Array.from(
      navigation.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled])',
      ),
    ).find((element) => element.getClientRects().length > 0);
    firstFocusable?.focus({ preventScroll: true });

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (navigation.contains(target) || menuButtonRef.current?.contains(target)) return;
      setMenuOpen(false);
      const targetElement = target instanceof Element ? target : null;
      if (!targetElement?.closest('a[href], button, input, select, textarea, [tabindex]')) {
        menuButtonRef.current?.focus({ preventScroll: true });
      }
    };
    const onResize = () => {
      if (window.innerWidth > 1079) setMenuOpen(false);
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResize);
    };
  }, [menuOpen, staff]);
  const previousMobileDrawerOpenRef = useRef(false);
  useEffect(() => {
    if (mobileDrawerOpen) {
      previousMobileDrawerOpenRef.current = true;
      return;
    }
    if (!previousMobileDrawerOpenRef.current) return;
    previousMobileDrawerOpenRef.current = false;
    if (!restoreMenuFocusRef.current) return;
    restoreMenuFocusRef.current = false;
    const opener = menuButtonRef.current;
    if (opener && !opener.closest('[inert]')) opener.focus({ preventScroll: true });
  }, [mobileDrawerOpen]);
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileDrawerOpen]);
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const navigation = sectionNavRef.current;
    if (!navigation) return;
    const focusableItems = () =>
      Array.from(
        navigation.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
    const frame = window.requestAnimationFrame(() => {
      const focusable = focusableItems();
      const firstLink = focusable.find((element) => element.closest('nav'));
      (firstLink ?? focusable[0] ?? navigation).focus({ preventScroll: true });
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeStaffMenu(true);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = focusableItems();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (document.activeElement === navigation || !navigation.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileDrawerOpen, closeStaffMenu]);
  const actorHomeScreen: Screen =
    actorGroup === 'ADMIN'
      ? 'reports'
      : actorGroup === 'STAFF'
        ? 'dashboard'
        : actorGroup === 'CUSTOMER'
          ? 'catalog'
          : 'account';
  const brandHomeScreen = staffSessionUnverified
    ? route.screen
    : apiIdentity
      ? actorHomeScreen
      : staff
        ? actorHomeScreen
        : 'catalog';
  useEffect(() => {
    if (!apiSessionReady || !wrongPortal || portalDenied) return;
    const destination = defaultPathForActor(actorGroup);
    if (window.location.pathname !== destination || window.location.search) {
      window.location.replace(destination);
    }
  }, [actorGroup, apiSessionReady, route.screen, wrongPortal, portalDenied]);
  const staffApiRoles =
    apiIdentity?.roles.filter(
      (entry) => entry.actorGroup === 'ADMIN' || entry.actorGroup === 'STAFF',
    ) ?? [];
  const canSelectEveryApiBranch = staffApiRoles.some(
    (entry) =>
      entry.branchId === null && entry.permissions.some((permission) => permission.scope === 'ALL'),
  );
  const apiBranchOptions = Object.entries(apiBranchIds)
    .filter(
      ([, id]) => canSelectEveryApiBranch || staffApiRoles.some((entry) => entry.branchId === id),
    )
    .map(([name]) => name)
    .sort((left, right) => left.localeCompare(right, 'vi'));
  const activeBranch =
    apiIdentity && staffApiRoles.length > 0
      ? (apiBranchOptions.find((name) => name === branch || apiBranchIds[name] === branch) ??
        apiBranchOptions[0] ??
        '')
      : branch;
  const activeBranchId = apiBranchIds[activeBranch];
  if (staffApiRoles.length > 0 && activeBranchId && branch !== activeBranchId) {
    setBranch(activeBranchId);
  }
  const serverPermissions = Array.from(
    new Set(
      apiIdentity?.roles
        .filter((entry) => entry.branchId === null || entry.branchId === activeBranchId)
        .flatMap(({ branchId, permissions }) =>
          permissions
            .filter(({ code, scope }) => {
              if (scope === 'BRANCH') return branchId !== null;
              if (scope === 'ALL') return branchId === null || code === 'catalog.read.all';
              return true;
            })
            .map(({ code }) => code),
        ) ?? [],
    ),
  );
  const assigned = apiIdentity
    ? staffApiRoles.length > 0 && !!activeBranch && apiBranchOptions.includes(activeBranch)
    : activeRole === 'ADMIN' ||
      activeRole === 'CUSTOMER' ||
      fixtureEmployees.some(
        (employee) =>
          employee.accountStatus === 'ACTIVE' &&
          employee.employmentStatus === 'ACTIVE' &&
          employee.assignments.some(
            (assignment) =>
              assignment.branch === activeBranch && assignment.roleCode === activeRole,
          ),
      );
  const effectivePermissions = apiIdentity
    ? serverPermissions
    : (fixtureRoles.find((item) => item.code === activeRole)?.permissions ?? []);
  const canReadCustomerProfiles = ['customers.read.branch', 'customers.read.all'].some((code) =>
    effectivePermissions.includes(code),
  );
  const canManageCrm =
    !apiIdentity ||
    ['crm.manage.branch', 'crm.manage.all'].some((code) => effectivePermissions.includes(code));
  const canCreateCrmCustomer =
    canManageCrm &&
    (!apiIdentity ||
      ['customers.create.branch', 'customers.create.all'].some((code) =>
        effectivePermissions.includes(code),
      ));
  const canReadPayments =
    !apiIdentity ||
    ['payments.read.branch', 'payments.read.all'].some((permission) =>
      effectivePermissions.includes(permission),
    );
  const canCollectPayments =
    !apiIdentity ||
    (canReadPayments &&
      [
        'payments.collect.branch',
        'payments.collect.all',
        'payments.manage.branch',
        'payments.manage.all',
      ].some((permission) => effectivePermissions.includes(permission)));
  const canReturn =
    !apiIdentity ||
    [
      'rentals.return.branch',
      'rentals.return.all',
      'rentals.manage.branch',
      'rentals.manage.all',
    ].some((permission) => effectivePermissions.includes(permission));
  const canAssessReturn =
    !apiIdentity ||
    [
      'rentals.assessment.branch',
      'rentals.assessment.all',
      'rentals.manage.branch',
      'rentals.manage.all',
    ].some((permission) => effectivePermissions.includes(permission));
  const canPrepareSettlement =
    !apiIdentity ||
    ['payments.manage.branch', 'payments.manage.all'].some((permission) =>
      effectivePermissions.includes(permission),
    );
  const canCompleteSettlement =
    !apiIdentity ||
    [
      'rentals.settlement.branch',
      'rentals.settlement.all',
      'rentals.manage.branch',
      'rentals.manage.all',
    ].some((permission) => effectivePermissions.includes(permission));
  const canConfirmOrders =
    !apiIdentity ||
    ['rentals.manage.branch', 'rentals.manage.all'].some((permission) =>
      effectivePermissions.includes(permission),
    );
  const canApproveRefund =
    canPrepareSettlement ||
    ['refunds.approve.branch', 'refunds.approve.all'].some((permission) =>
      effectivePermissions.includes(permission),
    );
  const canOpen = (screen: Screen) => {
    if (!assigned) return false;
    if ((screen === 'chatInbox' || screen === 'adminChatInbox') && !apiIdentity) return false;
    if (screen === 'handover' || screen === 'adminHandover')
      return [
        'rentals.handover.branch',
        'rentals.handover.all',
        'rentals.manage.branch',
        'rentals.manage.all',
      ].some((permission) => effectivePermissions.includes(permission));
    if (screen === 'return' || screen === 'adminReturn') {
      const canReadOrder = ['rentals.read.branch', 'rentals.read.all'].some((permission) =>
        effectivePermissions.includes(permission),
      );
      const canWorkReturn = [
        'rentals.return.branch',
        'rentals.return.all',
        'rentals.manage.branch',
        'rentals.manage.all',
        'rentals.assessment.branch',
        'rentals.assessment.all',
        'payments.manage.branch',
        'payments.manage.all',
        'rentals.settlement.branch',
        'rentals.settlement.all',
        'payments.read.branch',
        'payments.read.all',
      ].some((permission) => effectivePermissions.includes(permission));
      return canReadOrder && canWorkReturn;
    }
    if (screen === 'reports' || screen === 'staffReports')
      return (
        effectivePermissions.includes('reports.read.all') ||
        effectivePermissions.includes('reports.read.branch')
      );
    if (apiIdentity) {
      if (screen === 'staffAccount') return actorGroup === 'STAFF';
      if ((screen === 'crm' || screen === 'adminCrm') && !canReadCustomerProfiles) return false;
      const permissions = requiredPermissions[screen];
      return permissions?.some((permission) => effectivePermissions.includes(permission)) ?? false;
    }
    if (screen === 'policies') return activeRole === 'ADMIN';
    const item = [...staffNav, ...adminNav].find((value) => value.screen === screen);
    if (!item?.roles.includes(activeRole)) return false;
    const permissions = requiredPermissions[screen];
    return (
      !permissions || permissions.some((permission) => effectivePermissions.includes(permission))
    );
  };
  const authScreen = ['login', 'register', 'forgotPassword'].includes(route.screen);
  const cart = useCart(
    apiIdentity
      ? actorGroup === 'CUSTOMER'
        ? `customer:${apiIdentity.id}`
        : 'staff'
      : apiSessionReady
        ? 'guest'
        : 'pending',
  );
  const showCart = !staff && !authScreen && cart.owner !== 'staff';
  const cartUnitCount = cartUnits(cart.state.lines);
  const nav =
    staffSessionUnverified || (apiIdentity && !canActorAccessScreen(actorGroup, route.screen))
      ? []
      : staff
        ? (actorGroup === 'ADMIN' ? adminNav : actorGroup === 'STAFF' ? staffNav : []).filter(
            (item) => canOpen(item.screen),
          )
        : apiIdentity
          ? actorGroup === 'CUSTOMER'
            ? customerNav
            : [{ screen: 'account' as Screen, label: 'Tài khoản' }]
          : guestCustomerNav;
  const navGroups = actorGroup === 'ADMIN' ? adminNavGroups : staffNavGroups;
  const shellActorGroup = apiIdentity || staff ? actorGroup : 'CUSTOMER';
  const actorLabel = staffNavigationPending
    ? 'Đang xác minh phiên'
    : staffSessionCheckFailed
      ? 'Phiên chưa xác minh'
      : staffSessionMissing
        ? 'Đăng nhập'
        : shellActorGroup === 'ADMIN'
          ? 'Quản trị'
          : shellActorGroup === 'STAFF'
            ? 'Nhân viên'
            : shellActorGroup === 'CUSTOMER'
              ? 'Khách hàng'
              : 'Chưa được phân quyền';
  const requiresCustomerSession = route.screen === 'myRentals' || route.screen === 'myRentalDetail';
  const requiresSession = productionApiMode && (staff || requiresCustomerSession);
  const sessionPending =
    requiresSession && (!apiSessionReady || (!!apiIdentity && !apiBranchesReady));
  const sessionCheckFailed =
    requiresSession && apiSessionReady && !apiIdentity && !!apiSessionError;
  const sessionMissing = requiresSession && apiSessionReady && !apiIdentity && !apiSessionError;
  const protectedArea =
    (staff && !canOpen(route.screen)) ||
    sessionPending ||
    sessionCheckFailed ||
    sessionMissing ||
    wrongPortal;
  const productionConfigurationMissing = !apiEnabled && !import.meta.env.DEV;
  const showFixtureControls = import.meta.env.DEV && !apiIdentity;
  const p = route.params;
  const showCustomerChat =
    apiEnabled &&
    !authSessionResolving &&
    !protectedArea &&
    (!apiIdentity || actorGroup === 'CUSTOMER');
  const renderCustomerChat = (preferredBranch?: string, saveBooking?: () => void) =>
    showCustomerChat ? (
      <CustomerChat
        key={`${apiIdentity?.id ?? 'guest'}:${route.screen}:${p.get('order') ?? ''}`}
        go={go}
        customerId={apiIdentity?.id}
        preferredBranch={preferredBranch}
        orderCode={route.screen === 'myRentalDetail' ? (p.get('order') ?? undefined) : undefined}
        resume={p.get('chat') === '1'}
        saveBooking={saveBooking}
      />
    ) : null;
  const authAudienceGroup = resolveAuthAudience(p);
  const portalClass = staffSessionUnverified
    ? 'app-employee'
    : shellActorGroup === 'ADMIN'
      ? 'app-admin'
      : shellActorGroup === 'STAFF'
        ? 'app-employee'
        : 'app-customer-portal';
  const authHeaderTarget =
    route.screen === 'register' || route.screen === 'forgotPassword' ? 'login' : 'register';
  const authHeaderParams = {
    ...(p.get('next') ? { next: p.get('next')! } : {}),
    ...(p.get('portal') ? { portal: p.get('portal')! } : {}),
  };
  const parentScreens: Partial<Record<Screen, Screen>> = {
    detail: 'catalog',
    myRentalDetail: 'myRentals',
    handover: 'orders',
    return: 'orders',
    adminHandover: 'adminOrders',
    adminReturn: 'adminOrders',
  };
  const activeNavScreen = parentScreens[route.screen] ?? route.screen;
  const publicAuthParams: Record<string, string> = {};
  if (!authScreen && !staff) {
    publicAuthParams.next =
      window.location.pathname + window.location.search + window.location.hash;
  }
  return (
    <div
      className={[
        'app',
        staff ? 'app-staff work-portal-theme' : 'app-customer',
        staff && menuOpen ? 'nav-open' : '',
        sidebarRail ? 'nav-rail' : '',
        staffSessionUnverified ? 'staff-session-guard' : '',
        portalClass,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <a className="skip-link" href="#main-content">
        Bỏ qua điều hướng
      </a>
      <header
        className={`site-header ${authScreen ? 'site-header-auth' : ''} ${!apiIdentity ? 'site-header-signed-out' : ''}`}
        inert={mobileDrawerOpen}
      >
        <div className="header-inner">
          <a
            href={pathFor(brandHomeScreen)}
            className="brand"
            onClick={(e) => {
              e.preventDefault();
              go(brandHomeScreen);
            }}
            aria-label={
              staffNavigationPending
                ? 'Studio Trang Phục, đang xác minh phiên đăng nhập'
                : staffSessionCheckFailed
                  ? 'Studio Trang Phục, phiên chưa xác minh'
                  : staffSessionMissing
                    ? 'Studio Trang Phục, cần đăng nhập'
                    : brandHomeScreen === 'catalog'
                      ? 'Studio Trang Phục, về trang chủ'
                      : `Studio Trang Phục, về ${actorLabel.toLowerCase()}`
            }
          >
            <BrandLogoMark className="brand-mark" />
            <span>
              STUDIO<span className="brand-period">.</span>
              <small>TRANG PHỤC</small>
            </span>
          </a>
          {staff && (
            <button
              ref={menuButtonRef}
              type="button"
              className="icon-button staff-menu-toggle"
              aria-label={menuOpen ? 'Đóng menu chức năng' : 'Mở menu chức năng'}
              aria-expanded={menuOpen}
              aria-controls="staff-navigation"
              disabled={staffSessionUnverified}
              aria-busy={staffNavigationPending}
              onClick={() => {
                if (menuOpen) closeStaffMenu(true);
                else {
                  restoreMenuFocusRef.current = false;
                  setMenuOpen(true);
                }
              }}
            >
              <Icon name="menu" />
            </button>
          )}
          {!staff && (
            <nav
              ref={customerNavRef}
              id="main-navigation"
              className={`top-nav ${menuOpen ? 'open' : ''}`}
              aria-label="Điều hướng chính"
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setMenuOpen(false);
                  menuButtonRef.current?.focus();
                }
              }}
            >
              {(!apiIdentity || actorGroup === 'CUSTOMER') && <a href="/try-on/">Thử đồ ảo</a>}
              {nav.map((item) => (
                <a
                  key={item.screen}
                  href={pathFor(item.screen)}
                  aria-current={activeNavScreen === item.screen ? 'page' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    go(item.screen);
                  }}
                >
                  {item.label}
                </a>
              ))}
              {!authScreen && apiSessionReady && !apiIdentity && (
                <>
                  <a
                    className="mobile-auth-entry"
                    href={pathFor('login', publicAuthParams)}
                    onClick={(event) => {
                      event.preventDefault();
                      go('login', publicAuthParams);
                    }}
                  >
                    Đăng nhập
                  </a>
                  <a
                    className="mobile-auth-entry mobile-auth-entry-primary"
                    href={pathFor('register', publicAuthParams)}
                    onClick={(event) => {
                      event.preventDefault();
                      go('register', publicAuthParams);
                    }}
                  >
                    Tạo tài khoản
                  </a>
                </>
              )}
              {!authScreen && apiIdentity && actorGroup === 'CUSTOMER' && (
                <button
                  type="button"
                  className="mobile-auth-entry mobile-menu-logout"
                  onClick={() => void signOut()}
                  disabled={signingOut}
                >
                  {signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
                </button>
              )}
            </nav>
          )}
          <div className="header-actions">
            {authScreen ? (
              authSessionResolving ? null : route.screen === 'login' &&
                authAudienceGroup !== 'CUSTOMER' ? (
                <span className="auth-portal-label">
                  {authAudienceGroup === 'ADMIN' ? 'Cổng quản trị' : 'Cổng nhân viên'}
                </span>
              ) : (
                <a
                  className="auth-header-link"
                  href={pathFor(authHeaderTarget, authHeaderParams)}
                  onClick={(event) => {
                    event.preventDefault();
                    go(authHeaderTarget, authHeaderParams);
                  }}
                >
                  {authHeaderTarget === 'register' ? 'Tạo tài khoản' : 'Đăng nhập'}
                </a>
              )
            ) : apiIdentity ? (
              actorGroup === 'CUSTOMER' ? (
                <>
                  <span className="header-account">{apiIdentity.displayName || 'Tài khoản'}</span>
                  <button
                    type="button"
                    className="icon-button header-logout"
                    onClick={() => void signOut()}
                    disabled={signingOut}
                    aria-label={signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
                    title="Đăng xuất"
                  >
                    <Icon name="logout" />
                  </button>
                </>
              ) : null
            ) : authSessionResolving || staffSessionUnverified ? null : (
              <div className="auth-header-actions">
                <a
                  className="auth-header-link"
                  href={pathFor('login', publicAuthParams)}
                  onClick={(event) => {
                    event.preventDefault();
                    go('login', publicAuthParams);
                  }}
                >
                  Đăng nhập
                </a>
                <a
                  className="button button-primary auth-header-register"
                  href={pathFor('register', publicAuthParams)}
                  onClick={(event) => {
                    event.preventDefault();
                    go('register', publicAuthParams);
                  }}
                >
                  Tạo tài khoản
                </a>
              </div>
            )}
            {showCart && (
              <a
                className="icon-button header-cart"
                href={pathFor('booking')}
                aria-label={`Giỏ thuê, ${cartUnitCount} bộ`}
                title="Giỏ thuê"
                onClick={(event) => {
                  event.preventDefault();
                  go('booking');
                }}
              >
                <Icon name="bag" />
                {cartUnitCount > 0 && (
                  <span className="header-cart-count" aria-hidden="true">
                    {cartUnitCount}
                  </span>
                )}
              </a>
            )}
            {!staff && (
              <button
                ref={menuButtonRef}
                type="button"
                className="icon-button mobile-menu"
                aria-label={menuOpen ? 'Đóng điều hướng' : 'Mở điều hướng'}
                aria-expanded={menuOpen}
                aria-controls="main-navigation"
                onClick={() => setMenuOpen(!menuOpen)}
              >
                <Icon name="menu" />
              </button>
            )}
          </div>
        </div>
      </header>
      {staff && !staffSessionUnverified && (
        <>
          <aside
            ref={sectionNavRef}
            id="staff-navigation"
            className={`section-nav ${menuOpen ? 'open' : ''}`}
            role={mobileDrawerOpen ? 'dialog' : undefined}
            aria-modal={mobileDrawerOpen ? true : undefined}
            aria-label="Điều hướng khu vận hành"
            tabIndex={mobileDrawerOpen ? -1 : undefined}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                closeStaffMenu(true);
                if (sidebarFloating) setSidebarCollapsed(true);
              }
            }}
          >
            <div className="section-nav-head">
              <a
                href={pathFor(brandHomeScreen)}
                className="section-nav-brand"
                onClick={(event) => {
                  event.preventDefault();
                  go(brandHomeScreen);
                }}
                aria-label="Studio Trang Phục, về trang tổng quan"
              >
                <BrandLogoMark className="section-nav-brand-mark" />
                <span>
                  <strong>STUDIO.</strong>
                  <small>TRANG PHỤC</small>
                </span>
              </a>
              <button
                type="button"
                className="icon-button sidebar-toggle"
                aria-label={
                  sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'
                }
                title={sidebarCollapsed ? 'Mở rộng' : 'Thu gọn'}
                aria-expanded={!sidebarCollapsed}
                aria-controls="staff-navigation"
                onClick={toggleSidebar}
              >
                <Icon name="sidebar" />
              </button>
            </div>
            <nav
              aria-label={
                staffNavigationPending
                  ? 'Điều hướng đang xác minh quyền'
                  : staffSessionUnverified
                    ? 'Điều hướng cần đăng nhập'
                    : actorGroup === 'ADMIN'
                      ? 'Chức năng quản trị'
                      : 'Chức năng vận hành'
              }
            >
              {staffNavigationPending ? (
                <p className="muted staff-nav-pending" role="status">
                  Đang xác minh quyền truy cập…
                </p>
              ) : staffSessionCheckFailed ? (
                <p className="muted staff-nav-pending" role="status">
                  Chưa xác minh được phiên làm việc.
                </p>
              ) : staffSessionMissing ? (
                <p className="muted staff-nav-pending" role="status">
                  Đăng nhập để tiếp tục.
                </p>
              ) : (
                navGroups.map((group) => {
                  const groupItems = group.screens.flatMap((screen) => {
                    const item = nav.find((entry) => entry.screen === screen);
                    return item ? [item] : [];
                  });
                  if (!groupItems.length) return null;
                  if (groupItems.length === 1) {
                    const item = groupItems[0];
                    return (
                      <div className="staff-nav-group" key={group.id}>
                        <a
                          href={pathFor(item.screen)}
                          className={`staff-nav-direct ${activeNavScreen === item.screen ? 'active' : ''}`}
                          aria-current={activeNavScreen === item.screen ? 'page' : undefined}
                          onClick={(event) => {
                            event.preventDefault();
                            openStaffScreen(item.screen);
                          }}
                          title={sidebarRail ? item.label : undefined}
                        >
                          <Icon name={staffNavIcons[item.screen] ?? 'grid'} />
                          <span>{item.label}</span>
                        </a>
                      </div>
                    );
                  }
                  const expanded = expandedStaffGroup === group.id;
                  return (
                    <div className="staff-nav-group" key={group.id}>
                      <button
                        type="button"
                        className="staff-nav-heading"
                        aria-expanded={expanded}
                        aria-controls={`staff-nav-items-${group.id}`}
                        onClick={() =>
                          setExpandedStaffGroup((current) =>
                            current === group.id ? null : group.id,
                          )
                        }
                      >
                        <span>{group.label}</span>
                        <span className="staff-nav-chevron" aria-hidden="true">
                          ⌄
                        </span>
                      </button>
                      <div
                        className="staff-nav-items"
                        id={`staff-nav-items-${group.id}`}
                        hidden={!expanded && !sidebarRail}
                      >
                        {groupItems.map((item) => (
                          <a
                            key={item.screen}
                            href={pathFor(item.screen)}
                            className={activeNavScreen === item.screen ? 'active' : ''}
                            aria-current={activeNavScreen === item.screen ? 'page' : undefined}
                            onClick={(event) => {
                              event.preventDefault();
                              openStaffScreen(item.screen);
                            }}
                            title={sidebarRail ? item.label : undefined}
                          >
                            <Icon name={staffNavIcons[item.screen] ?? 'grid'} />
                            <span>{item.label}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </nav>
            {apiIdentity && activeRole !== 'CUSTOMER' && (
              <section className="staff-menu-account" aria-label="Tài khoản và chi nhánh">
                <label className="sidebar-branch">
                  <span>Chi nhánh làm việc</span>
                  {apiBranchesReady && !apiBranchesFailed && apiBranchOptions.length === 1 ? (
                    <span
                      className="sidebar-branch-static"
                      aria-label={`Chi nhánh làm việc: ${apiBranchOptions[0]}`}
                    >
                      {apiBranchOptions[0]}
                    </span>
                  ) : (
                    <select
                      id="sidebar-branch-select"
                      aria-label="Chi nhánh làm việc"
                      value={activeBranch}
                      onChange={(event) => changeWorkingBranch(event.target.value)}
                      disabled={
                        !apiBranchesReady || apiBranchesFailed || apiBranchOptions.length === 0
                      }
                    >
                      {!apiBranchesReady ? (
                        <option value="">Đang tải danh sách chi nhánh…</option>
                      ) : apiBranchesFailed ? (
                        <option value="">Không tải được danh sách chi nhánh</option>
                      ) : apiBranchOptions.length === 0 ? (
                        <option value="">Không có chi nhánh được gán</option>
                      ) : (
                        apiBranchOptions.map((name) => (
                          <option value={name} key={name}>
                            {name}
                          </option>
                        ))
                      )}
                    </select>
                  )}
                  {apiBranchesFailed && (
                    <button type="button" className="text-button" onClick={retryBranches}>
                      Thử tải lại chi nhánh
                    </button>
                  )}
                </label>
                <div className="staff-menu-account-row">
                  <div
                    className="staff-menu-identity"
                    aria-label={`${actorLabel}: ${apiIdentity.displayName}`}
                  >
                    <span className="header-identity-role">{actorLabel}</span>
                    <strong>{apiIdentity.displayName || 'Tài khoản'}</strong>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary staff-menu-logout"
                    onClick={() => void signOut()}
                    disabled={signingOut}
                    title={sidebarRail ? 'Đăng xuất' : undefined}
                  >
                    <Icon name="logout" size={18} />
                    <span>{signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}</span>
                  </button>
                </div>
              </section>
            )}
          </aside>
          {sidebarFloating && (
            <button
              type="button"
              className="sidebar-backdrop"
              aria-label="Thu gọn thanh điều hướng"
              tabIndex={-1}
              onClick={toggleSidebar}
            />
          )}
          {menuOpen && (
            <button
              type="button"
              className="staff-nav-backdrop"
              aria-label="Đóng menu điều hướng"
              tabIndex={-1}
              onClick={() => {
                closeStaffMenu(true);
              }}
            />
          )}
        </>
      )}
      <main
        id="main-content"
        className="main-content"
        ref={mainRef}
        tabIndex={-1}
        inert={mobileDrawerOpen}
        key={`${route.screen}:${activeBranch}:${p.get('order') ?? ''}`}
      >
        {showFixtureControls && (
          <div className="demo-controls">
            <div className="demo-controls-inner">
              <span className="demo-controls-title">Kiểm tra UI fixture</span>
              <button
                type="button"
                className="demo-controls-toggle"
                aria-expanded={demoControlsOpen}
                aria-controls="demo-control-fields"
                onClick={() => setDemoControlsOpen((open) => !open)}
              >
                Kiểm tra UI fixture
                <span aria-hidden="true">{demoControlsOpen ? '−' : '+'}</span>
              </button>
              <div
                id="demo-control-fields"
                className={`demo-control-fields ${demoControlsOpen ? 'open' : ''}`}
              >
                <div className="demo-control demo-control--scenario">
                  <label htmlFor="demo-scenario">Tình huống</label>
                  <select
                    id="demo-scenario"
                    value={scenario}
                    onChange={(e) => setScenario(e.target.value as DemoScenario)}
                  >
                    {scenarios.map((x) => (
                      <option value={x.value} key={x.value}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="demo-control demo-control--role">
                  <label htmlFor="demo-role">Vai trò</label>
                  <select
                    id="demo-role"
                    value={activeRole}
                    onChange={(e) => setRole(e.target.value as DemoRole)}
                    disabled={!!apiIdentity}
                  >
                    <option value="ADMIN">Quản trị</option>
                    <option value="SALES_STAFF">Nhân viên bán hàng</option>
                    <option value="INVENTORY_STAFF">Nhân viên kho</option>
                    <option value="CUSTOMER">Khách</option>
                  </select>
                </div>
                <div className="demo-control demo-control--branch">
                  <label htmlFor="demo-branch">Chi nhánh</label>
                  <select
                    id="demo-branch"
                    value={branch}
                    onChange={(e) => changeWorkingBranch(e.target.value)}
                  >
                    <option>Chi nhánh Quận 1</option>
                    <option>Chi nhánh Thủ Đức</option>
                  </select>
                </div>
                <div className="demo-control demo-control--customer">
                  <label htmlFor="demo-customer">Khách mẫu</label>
                  <select
                    id="demo-customer"
                    value={customerCode}
                    onChange={(e) => setCustomerCode(e.target.value)}
                  >
                    {fixtureCustomers.map((customer) => (
                      <option value={customer.code} key={customer.code}>
                        {customer.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>
        )}

        {showCart && cart.notice && (
          <Feedback
            className="cart-notice"
            tone="warning"
            title="Giỏ thuê"
            action={
              cart.unmerged ? (
                <Button variant="secondary" onClick={() => void cartStore.retry()}>
                  Thử lại
                </Button>
              ) : (
                <Button variant="secondary" onClick={cartStore.dismissNotice}>
                  Đã hiểu
                </Button>
              )
            }
          >
            {cart.notice}
          </Feedback>
        )}
        {productionConfigurationMissing ? (
          <div className="page">
            <div className="feedback feedback-danger" role="alert">
              <div>
                <strong>Website chưa được nối với máy chủ</strong>
                <p>Thiếu cấu hình API khi build. Hãy cấu hình VITE_API_URL rồi triển khai lại.</p>
              </div>
            </div>
          </div>
        ) : protectedArea ? (
          <div className="page">
            {sessionPending ? (
              <Skeleton label="Đang xác minh phiên đăng nhập…" size="row" />
            ) : sessionCheckFailed ? (
              <div className="feedback feedback-warning" role="status">
                <div>
                  <strong>Chưa xác minh được phiên đăng nhập</strong>
                  <p>{apiSessionError}</p>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setSessionRetryRevision((value) => value + 1)}
                  >
                    Thử xác minh lại
                  </button>
                </div>
              </div>
            ) : sessionMissing ? (
              <div className="session-required-card" role="status">
                <div>
                  <h2>Cần đăng nhập</h2>
                  <p>
                    {staff
                      ? 'Đăng nhập bằng tài khoản đã được cấp quyền. Trang sẽ đưa bạn trở lại đúng khu vực sau khi xác thực.'
                      : 'Đăng nhập để xem các đơn thuê của bạn. Sau khi đăng nhập, bạn sẽ quay lại trang này.'}
                  </p>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() =>
                      go('login', { next: window.location.pathname + window.location.search })
                    }
                  >
                    Đăng nhập
                  </button>
                </div>
              </div>
            ) : portalDenied ? (
              <div className="feedback feedback-warning" role="alert">
                <div>
                  <strong>
                    Tài khoản này không có quyền vào khu{' '}
                    {requestedPortal === 'ADMIN' ? 'quản trị' : 'vận hành'}
                  </strong>
                  <p>
                    Bạn đang đăng nhập bằng tài khoản {actorLabel.toLowerCase()}. Đăng xuất rồi đăng
                    nhập bằng tài khoản do studio cấp để tiếp tục.
                  </p>
                  <div className="feature-actions">
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => {
                        void signOut().then(() =>
                          go('login', { portal: requestedPortal ?? 'STAFF' }),
                        );
                      }}
                    >
                      Đăng xuất để đổi tài khoản
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => window.location.replace(defaultPathForActor(actorGroup))}
                    >
                      Về trang của tôi
                    </button>
                  </div>
                </div>
              </div>
            ) : wrongPortal ? (
              <div className="feedback feedback-info" role="status">
                <div>
                  <strong>Đang mở không gian {actorLabel.toLowerCase()}</strong>
                  <p>Tài khoản sẽ được chuyển đến khu vực riêng theo vai trò đã được cấp.</p>
                </div>
              </div>
            ) : apiIdentity && apiBranchesFailed ? (
              <div className="feedback feedback-danger" role="alert">
                <div>
                  <strong>Không tải được danh sách chi nhánh</strong>
                  <p>
                    Chưa thể xác định phạm vi làm việc của tài khoản. Hãy thử tải lại danh sách.
                  </p>
                  <button type="button" className="button button-secondary" onClick={retryBranches}>
                    Thử lại
                  </button>
                </div>
              </div>
            ) : (
              <div className="feedback feedback-danger" role="alert">
                <div>
                  <strong>Không có quyền truy cập khu vực này</strong>
                  <p>
                    {apiIdentity
                      ? apiBranchesFailed
                        ? 'Không tải được danh sách chi nhánh. Hãy tải lại trang để thử lại.'
                        : apiBranchOptions.length === 0 && activeRole !== 'CUSTOMER'
                          ? 'Tài khoản chưa được gán chi nhánh vận hành.'
                          : 'Tài khoản chưa có quyền tại chi nhánh này.'
                      : assigned
                        ? 'Vai trò mẫu không có mã quyền cần thiết.'
                        : `Chưa có nhân viên được phân công vai trò này tại ${activeBranch}.`}
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {route.screen === 'notFound' && (
              <div className="page not-found-page">
                <section className="not-found-card" aria-labelledby="not-found-title">
                  <p className="eyebrow">KHÔNG TÌM THẤY TRANG</p>
                  <h1 id="not-found-title">Liên kết này không tồn tại</h1>
                  {portalAreaForPath(window.location.pathname) ? (
                    <>
                      <p>Kiểm tra lại địa chỉ, hoặc quay về bảng việc để tiếp tục.</p>
                      <Button onClick={() => go(actorHomeScreen)}>
                        Về trang làm việc <Icon name="arrow" size={18} />
                      </Button>
                    </>
                  ) : (
                    <>
                      <p>
                        Kiểm tra lại địa chỉ hoặc quay về bộ sưu tập để tiếp tục tìm trang phục.
                      </p>
                      <Button onClick={() => go('catalog')}>
                        Về bộ sưu tập <Icon name="arrow" size={18} />
                      </Button>
                    </>
                  )}
                </section>
              </div>
            )}
            {route.screen === 'catalog' && (
              <CatalogPage
                scenario={scenario}
                go={go}
                initialContext={p}
                renderChat={renderCustomerChat}
              />
            )}
            {route.screen === 'detail' && (
              <CostumeDetailPage
                key={p.get('id')}
                cart={cart}
                id={p.get('id') ?? ''}
                scenario={scenario}
                go={go}
                initialContext={p}
              />
            )}
            {route.screen === 'booking' && cart.status === 'loading' && (
              <div className="page booking-page">
                <Skeleton label="Đang tải giỏ thuê" size="row" />
              </div>
            )}
            {route.screen === 'booking' && cart.status !== 'loading' && (
              <BookingPage
                key={cart.loadId}
                cart={cart}
                scenario={scenario}
                go={go}
                costumeId={p.get('costume') ?? undefined}
                initialContext={p}
                onCustomerCreated={setCustomerCode}
                customerAuthenticated={Boolean(apiIdentity && actorGroup === 'CUSTOMER')}
                renderChat={renderCustomerChat}
              />
            )}
            {route.screen === 'myRentals' && (
              <MyRentalsPage scenario={scenario} go={go} customerCode={customerCode} />
            )}
            {route.screen === 'myRentalDetail' && (
              <MyRentalsPage
                id={p.get('order') ?? ''}
                checkoutState={p.get('checkout')}
                scenario={scenario}
                go={go}
                customerCode={customerCode}
              />
            )}
            {(route.screen === 'account' || route.screen === 'staffAccount') && (
              <AccountPage
                scenario={scenario}
                go={go}
                apiIdentity={apiIdentity}
                realApiMode={apiEnabled}
                onRoleChange={(nextRole) => {
                  if (!apiIdentity) setRole(nextRole);
                }}
              />
            )}
            {(route.screen === 'login' ||
              route.screen === 'register' ||
              route.screen === 'forgotPassword') && (
              <AuthPage
                key={route.screen}
                mode={route.screen}
                params={p}
                go={go}
                onAuthenticated={finishAuthentication}
              />
            )}
            {route.screen === 'dashboard' && (
              <DashboardPage
                scenario={scenario}
                go={go}
                initialBranch={activeBranch}
                canConfirm={canConfirmOrders}
              />
            )}
            {(route.screen === 'orders' ||
              route.screen === 'adminOrders' ||
              route.screen === 'active' ||
              route.screen === 'adminActive') && (
              <OrdersPage
                key={`${route.screen}:${p.get('order') ?? ''}`}
                scenario={scenario}
                go={actorGroup === 'ADMIN' ? adminGo : go}
                canManage={
                  !apiIdentity ||
                  effectivePermissions.includes('rentals.manage.branch') ||
                  effectivePermissions.includes('rentals.manage.all')
                }
                canConfirm={[
                  'rentals.confirm.branch',
                  'rentals.confirm.all',
                  'rentals.manage.branch',
                  'rentals.manage.all',
                ].some((permission) => effectivePermissions.includes(permission))}
                canPrepare={[
                  'rentals.prepare.branch',
                  'rentals.prepare.all',
                  'rentals.manage.branch',
                  'rentals.manage.all',
                ].some((permission) => effectivePermissions.includes(permission))}
                canHandover={[
                  'rentals.handover.branch',
                  'rentals.handover.all',
                  'rentals.manage.branch',
                  'rentals.manage.all',
                ].some((permission) => effectivePermissions.includes(permission))}
                canReturn={[
                  'rentals.return.branch',
                  'rentals.return.all',
                  'rentals.manage.branch',
                  'rentals.manage.all',
                ].some((permission) => effectivePermissions.includes(permission))}
                canReadPayments={canReadPayments}
                canReconcilePayments={canPrepareSettlement}
                initialOrderId={p.get('order') ?? undefined}
                initialFilter={
                  p.get('filter') ??
                  (route.screen === 'active' || route.screen === 'adminActive'
                    ? 'Đang thuê'
                    : undefined)
                }
                initialBranch={activeBranch}
              />
            )}
            {(route.screen === 'handover' || route.screen === 'adminHandover') && (
              <OrderDetailShell
                scenario={scenario}
                mode="handover"
                go={actorGroup === 'ADMIN' ? adminGo : go}
                initialOrderId={p.get('order') ?? 'RT-1028'}
                initialBranch={activeBranch}
                canReadPayments={canReadPayments}
                canCollectPayments={canCollectPayments}
              />
            )}
            {(route.screen === 'return' || route.screen === 'adminReturn') && (
              <OrderDetailShell
                scenario={scenario}
                mode="return"
                go={actorGroup === 'ADMIN' ? adminGo : go}
                initialOrderId={p.get('order') ?? 'RT-1031'}
                initialBranch={activeBranch}
                canReadPayments={canReadPayments}
                canCollectPayments={canCollectPayments}
                canReturn={canReturn}
                canAssessReturn={canAssessReturn}
                canPrepareSettlement={canPrepareSettlement}
                canApproveRefund={canApproveRefund}
                canCompleteSettlement={canCompleteSettlement}
              />
            )}
            {(route.screen === 'counter' || route.screen === 'adminCounter') && (
              <CounterRentalPage
                scenario={scenario}
                go={actorGroup === 'ADMIN' ? adminGo : go}
                branch={activeBranch}
                canConfirm={[
                  'rentals.confirm.branch',
                  'rentals.confirm.all',
                  'rentals.manage.branch',
                  'rentals.manage.all',
                ].some((permission) => effectivePermissions.includes(permission))}
                canCreateCustomer={
                  effectivePermissions.includes('customers.create.branch') ||
                  effectivePermissions.includes('customers.create.all')
                }
                canReadAllCustomers={effectivePermissions.includes('customers.read.all')}
              />
            )}
            {(route.screen === 'inventory' || route.screen === 'adminInventory') && (
              <InventoryPage
                scenario={scenario}
                go={actorGroup === 'ADMIN' ? adminGo : go}
                branch={activeBranch}
                canManage={
                  !apiIdentity ||
                  effectivePermissions.includes('inventory.manage.branch') ||
                  effectivePermissions.includes('inventory.manage.all')
                }
              />
            )}
            {(route.screen === 'transfers' || route.screen === 'adminTransfers') && (
              <TransfersPage
                scenario={scenario}
                branch={activeBranch}
                branchId={activeBranchId}
                canManageBranch={(branchId) =>
                  !apiIdentity ||
                  apiIdentity.roles.some(({ branchId: assignedBranchId, permissions }) =>
                    permissions.some(
                      ({ code, scope }) =>
                        (code === 'transfers.manage.all' &&
                          scope === 'ALL' &&
                          assignedBranchId === null) ||
                        (code === 'transfers.manage.branch' &&
                          scope === 'BRANCH' &&
                          !!branchId &&
                          assignedBranchId === branchId),
                    ),
                  )
                }
              />
            )}
            {(route.screen === 'crm' || route.screen === 'adminCrm') && (
              <CrmPage
                scenario={scenario}
                branch={activeBranch}
                canManage={canManageCrm}
                canCreateCustomer={canCreateCrmCustomer}
              />
            )}
            {(route.screen === 'chatInbox' || route.screen === 'adminChatInbox') &&
              apiIdentity &&
              activeBranchId && (
                <ChatInbox
                  key={`${apiIdentity.id}:${activeBranchId}`}
                  branchId={activeBranchId}
                  branchName={activeBranch}
                  accountId={apiIdentity.id}
                  orderScreen={route.screen === 'adminChatInbox' ? 'adminOrders' : 'orders'}
                  canReadOrders={['rentals.read.branch', 'rentals.read.all'].some((permission) =>
                    effectivePermissions.includes(permission),
                  )}
                  go={go}
                />
              )}
            {route.screen === 'adminCatalog' && (
              <CatalogAdminPage
                scenario={scenario}
                canManage={!apiIdentity || effectivePermissions.includes('catalog.manage.all')}
              />
            )}
            {route.screen === 'adminReviews' && (
              <AdminReviewsPage
                canManage={!apiIdentity || effectivePermissions.includes('catalog.manage.all')}
              />
            )}
            {route.screen === 'employees' && (
              <EmployeesPage
                scenario={scenario}
                canManage={!apiIdentity || effectivePermissions.includes('staff.manage.all')}
              />
            )}
            {route.screen === 'roles' && (
              <RolesPage
                scenario={scenario}
                canManage={!apiIdentity || effectivePermissions.includes('rbac.manage.all')}
              />
            )}
            {route.screen === 'branches' && (
              <BranchesPage
                scenario={scenario}
                canManage={!apiIdentity || effectivePermissions.includes('branches.manage.all')}
              />
            )}
            {route.screen === 'policies' && (
              <PoliciesPage
                scenario={scenario}
                canManage={!apiIdentity || effectivePermissions.includes('policies.manage.all')}
              />
            )}
            {route.screen === 'promotions' && (
              <PromotionsPage
                canManage={!apiIdentity || effectivePermissions.includes('promotions.manage.all')}
              />
            )}
            {(route.screen === 'reports' || route.screen === 'staffReports') && (
              <ReportsPage
                scenario={scenario}
                branch={activeBranch}
                audience={route.screen === 'staffReports' ? 'staff' : 'admin'}
              />
            )}
          </>
        )}
      </main>
      <SiteFooter
        branchContacts={publicBranches.map(({ name, address, phone }) => ({
          name,
          address: address ?? '',
          phone,
        }))}
        compact={staff}
      />
      {(['detail', 'myRentals', 'myRentalDetail', 'account'] as Screen[]).includes(route.screen) &&
        renderCustomerChat(p.get('branch') ?? undefined)}
    </div>
  );
}
