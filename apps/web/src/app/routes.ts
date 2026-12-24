import { hasPendingRentalOrder } from '../api/client';
import { hasBookingDraft } from '../pages/bookingResume';

export type Screen =
  | 'catalog'
  | 'detail'
  | 'cart'
  | 'booking'
  | 'myRentals'
  | 'myRentalDetail'
  | 'account'
  | 'login'
  | 'register'
  | 'forgotPassword'
  | 'dashboard'
  | 'orders'
  | 'handover'
  | 'return'
  | 'counter'
  | 'active'
  | 'inventory'
  | 'transfers'
  | 'crm'
  | 'chatInbox'
  | 'adminCatalog'
  | 'employees'
  | 'roles'
  | 'branches'
  | 'policies'
  | 'promotions'
  | 'reports'
  | 'adminOrders'
  | 'adminHandover'
  | 'adminReturn'
  | 'adminCounter'
  | 'adminActive'
  | 'adminInventory'
  | 'adminTransfers'
  | 'adminCrm'
  | 'adminChatInbox'
  | 'adminReviews'
  | 'staffReports'
  | 'staffAccount'
  | 'notFound';
export type ActorGroup = 'ADMIN' | 'STAFF' | 'CUSTOMER' | 'UNASSIGNED';
export type PortalArea = 'ADMIN' | 'STAFF' | 'CUSTOMER' | 'AUTH' | 'PUBLIC';
export type Navigate = (screen: Screen, params?: Record<string, string>) => void;
export interface Route {
  screen: Screen;
  params: URLSearchParams;
}
export const paths: Record<Screen, string> = {
  catalog: '/',
  detail: '/trang-phuc/:id',
  cart: '/gio-thue',
  booking: '/dat-thue',
  myRentals: '/don-cua-toi',
  myRentalDetail: '/don-cua-toi/:order',
  account: '/tai-khoan',
  login: '/dang-nhap',
  register: '/dang-ky',
  forgotPassword: '/quen-mat-khau',
  dashboard: '/van-hanh/tong-quan',
  orders: '/van-hanh/don-thue',
  handover: '/van-hanh/don-thue/:order/giao',
  return: '/van-hanh/don-thue/:order/tra',
  counter: '/van-hanh/tao-don',
  active: '/van-hanh/dang-thue',
  inventory: '/van-hanh/kho',
  transfers: '/van-hanh/dieu-chuyen',
  crm: '/van-hanh/khach-hang',
  chatInbox: '/van-hanh/tin-nhan',
  adminCatalog: '/quan-tri/danh-muc',
  employees: '/quan-tri/nhan-vien',
  roles: '/quan-tri/vai-tro',
  branches: '/quan-tri/chi-nhanh',
  policies: '/quan-tri/chinh-sach',
  promotions: '/quan-tri/uu-dai',
  reports: '/quan-tri/bao-cao',
  adminOrders: '/quan-tri/don-thue',
  adminHandover: '/quan-tri/don-thue/:order/giao',
  adminReturn: '/quan-tri/don-thue/:order/tra',
  adminCounter: '/quan-tri/tao-don',
  adminActive: '/quan-tri/dang-thue',
  adminInventory: '/quan-tri/kho',
  adminTransfers: '/quan-tri/dieu-chuyen',
  adminCrm: '/quan-tri/khach-hang',
  adminChatInbox: '/quan-tri/tin-nhan',
  adminReviews: '/quan-tri/danh-gia',
  staffReports: '/van-hanh/bao-cao',
  staffAccount: '/van-hanh/tai-khoan',
  notFound: '/khong-tim-thay-trang',
};

export function actorGroupFromRoles(roles: readonly { actorGroup?: string | null }[]): ActorGroup {
  if (roles.some((role) => role.actorGroup === 'ADMIN')) return 'ADMIN';
  if (roles.some((role) => role.actorGroup === 'STAFF')) return 'STAFF';
  if (roles.some((role) => role.actorGroup === 'CUSTOMER')) return 'CUSTOMER';
  return 'UNASSIGNED';
}

export function actorGroupFromRoleCode(roleCode: string): ActorGroup {
  if (roleCode === 'ADMIN') return 'ADMIN';
  if (roleCode === 'CUSTOMER') return 'CUSTOMER';
  return 'STAFF';
}

export function defaultPathForActor(actorGroup: ActorGroup) {
  if (actorGroup === 'ADMIN') return paths.reports;
  if (actorGroup === 'STAFF') return paths.dashboard;
  if (actorGroup === 'CUSTOMER') return paths.catalog;
  return paths.account;
}

export function portalAreaForScreen(screen: Screen): PortalArea {
  if (['login', 'register', 'forgotPassword'].includes(screen)) return 'AUTH';
  if (
    ['catalog', 'detail', 'cart', 'booking', 'myRentals', 'myRentalDetail', 'account'].includes(
      screen,
    )
  )
    return 'CUSTOMER';
  if (
    [
      'adminCatalog',
      'employees',
      'roles',
      'branches',
      'policies',
      'promotions',
      'reports',
      'adminOrders',
      'adminHandover',
      'adminReturn',
      'adminCounter',
      'adminActive',
      'adminInventory',
      'adminTransfers',
      'adminCrm',
      'adminChatInbox',
      'adminReviews',
    ].includes(screen)
  )
    return 'ADMIN';
  if (screen === 'notFound') return 'PUBLIC';
  return 'STAFF';
}

export function portalAreaForPath(pathname: string): PortalArea | undefined {
  const path = pathname.replace(/\/$/, '') || '/';
  if (path === '/van-hanh/ops-agent' || path.startsWith('/van-hanh/ops-agent/')) return 'PUBLIC';
  if (
    path === '/' ||
    path.startsWith('/trang-phuc/') ||
    path.startsWith('/don-cua-toi/') ||
    ['/gio-thue', '/dat-thue', '/don-cua-toi', '/tai-khoan'].includes(path)
  )
    return 'CUSTOMER';
  if (path === '/quan-tri' || path.startsWith('/quan-tri/')) return 'ADMIN';
  if (path === '/van-hanh' || path.startsWith('/van-hanh/')) return 'STAFF';
  if (['/dang-nhap', '/dang-ky', '/quen-mat-khau', '/auth/google/callback'].includes(path))
    return 'AUTH';
  return undefined;
}

export function canActorUsePath(actorGroup: ActorGroup, pathname: string) {
  const path = pathname.replace(/\/+$/, '') || '/';
  const area = portalAreaForPath(path);
  if (actorGroup === 'UNASSIGNED') return area === 'CUSTOMER' && pathname === paths.account;
  return area === actorGroup;
}

export function canActorAccessScreen(actorGroup: ActorGroup, screen: Screen) {
  const area = portalAreaForScreen(screen);
  if (screen === 'notFound') return true;
  if (actorGroup === 'UNASSIGNED') return screen === 'account';
  return area === actorGroup;
}

export function pathFor(screen: Screen, params?: Record<string, string>) {
  let path = paths[screen];
  const search = { ...params };
  for (const key of ['id', 'order'])
    if (path.includes(`:${key}`)) {
      path = path.replace(`:${key}`, encodeURIComponent(search[key] ?? ''));
      delete search[key];
    }
  if ((screen === 'orders' || screen === 'adminOrders') && search.order) {
    path += `/${encodeURIComponent(search.order)}`;
    delete search.order;
  }
  const query = new URLSearchParams(search).toString();
  return path + (query ? `?${query}` : '');
}
export function readRoute(): Route {
  const params = new URLSearchParams(window.location.search);
  let path: string;
  try {
    path = decodeURIComponent(window.location.pathname).replace(/\/$/, '') || '/';
  } catch {
    return { screen: 'notFound', params };
  }
  if (path === '/auth/google/callback') return { screen: 'login', params };
  // Gõ thẳng địa chỉ gốc của khu làm việc thì đưa về trang đầu của khu đó, thay vì báo 404.
  if (path === '/van-hanh' || path === '/quan-tri') {
    const target = path === '/van-hanh' ? paths.dashboard : paths.reports;
    window.history.replaceState(window.history.state, '', `${target}${window.location.search}`);
    return { screen: path === '/van-hanh' ? 'dashboard' : 'reports', params };
  }
  if (path === paths.active || path === paths.adminActive) {
    if (!params.has('filter')) params.set('filter', 'Đang thuê');
    return { screen: path === paths.adminActive ? 'adminOrders' : 'orders', params };
  }
  if (path.startsWith('/don-cua-toi/')) {
    params.set('order', path.split('/')[2] ?? '');
    return { screen: 'myRentalDetail', params };
  }
  if (path.startsWith('/quan-tri/don-thue/')) {
    const parts = path.split('/');
    params.set('order', parts[3] ?? '');
    return {
      screen:
        parts[4] === 'giao' ? 'adminHandover' : parts[4] === 'tra' ? 'adminReturn' : 'adminOrders',
      params,
    };
  }
  if (path.startsWith('/trang-phuc/')) {
    params.set('id', path.split('/')[2] ?? '');
    return { screen: 'detail', params };
  }
  if (path.startsWith('/van-hanh/don-thue/')) {
    const parts = path.split('/');
    params.set('order', parts[3] ?? '');
    return {
      screen: parts[4] === 'giao' ? 'handover' : parts[4] === 'tra' ? 'return' : 'orders',
      params,
    };
  }
  if (path === paths.booking) {
    const costume = params.get('costume');
    // Checkout needs something to check out: old links go to the cart or to the costume.
    const ready =
      !!(costume && params.get('variant')) || hasPendingRentalOrder() || hasBookingDraft(params);
    if (!ready) {
      params.delete('costume');
      params.delete('resume');
      const target = costume
        ? pathFor('detail', { ...Object.fromEntries(params), id: costume })
        : pathFor('cart', Object.fromEntries(params));
      window.history.replaceState(window.history.state, '', target);
      if (costume) params.set('id', costume);
      return { screen: costume ? 'detail' : 'cart', params };
    }
  }
  const match = (Object.entries(paths) as [Screen, string][]).find(([, value]) => value === path);
  return { screen: match?.[0] ?? 'notFound', params };
}
