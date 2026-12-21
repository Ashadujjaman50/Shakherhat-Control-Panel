import React from 'react';
import {
  Activity, ArrowLeftRight, ArrowRight, Banknote, Bell, Bike, Boxes, CalendarDays, Check, ChevronDown,
  ChevronLeft, ChevronRight, Circle, CircleAlert, CircleCheck, CircleCheckBig, CircleX, Clock, Copy,
  Database, Download, Ellipsis, ExternalLink, Eye, EyeOff, FileText, Inbox, Info, LayoutDashboard,
  ListChecks, LoaderCircle, Lock, LogOut, Mail, MapPin, Menu, MessageSquare, Minus, Monitor, Moon, MoreVertical,
  Package, PackagePlus, Palette, PencilLine, Phone, PlugZap, Plus, Printer, Receipt, RefreshCw, RotateCcw, Save,
  Search, Send, Settings, ShoppingBag, ShoppingCart, Store, Sun, Trash2, TrendingDown, TrendingUp,
  TriangleAlert, Truck, Undo2, Upload, User, UserPlus, Users, UserSearch, Wallet, X,
  type LucideIcon,
} from 'lucide-react';

/**
 * Single icon system for the app (lucide, 1.75 stroke).
 * Names follow the previous Material Symbols names so existing call-sites keep working.
 */
const ICONS: Record<string, LucideIcon> = {
  // Navigation
  dashboard: LayoutDashboard,
  package_2: Package,
  inventory: Package,
  point_of_sale: Store,
  store: Store,
  inventory_2: Boxes,
  account_balance_wallet: Wallet,
  groups: Users,
  settings: Settings,
  menu: Menu,
  more: Ellipsis,
  more_vert: MoreVertical,
  notifications: Bell,

  // Actions
  add: Plus,
  add_box: PackagePlus,
  add_shopping_cart: ShoppingCart,
  check: Check,
  close: X,
  content_copy: Copy,
  delete: Trash2,
  download: Download,
  edit_note: PencilLine,
  exchange: ArrowLeftRight,
  logout: LogOut,
  refresh: RefreshCw,
  sync: RefreshCw,
  restart_alt: RotateCcw,
  restore: RotateCcw,
  save: Save,
  search: Search,
  send: Send,
  visibility: Eye,
  visibility_off: EyeOff,
  person_add: UserPlus,
  person_search: UserSearch,
  external: ExternalLink,
  minus: Minus,
  chevron_left: ChevronLeft,
  chevron_right: ChevronRight,
  chevron_down: ChevronDown,
  expand_more: ChevronDown,
  arrow_forward: ArrowRight,

  // Objects / status
  analytics: Activity,
  api: PlugZap,
  assignment_return: Undo2,
  cancel: CircleX,
  check_circle: CircleCheck,
  task_alt: CircleCheckBig,
  currency_exchange: ArrowLeftRight,
  delivery_dining: Bike,
  local_shipping: Truck,
  error: CircleAlert,
  warning: TriangleAlert,
  info: Info,
  list_alt: ListChecks,
  lock: Lock,
  mail: Mail,
  palette: Palette,
  payments: Banknote,
  pending_actions: Clock,
  picture_as_pdf: FileText,
  printer: Printer,
  receipt_long: Receipt,
  shopping_bag: ShoppingBag,
  sms: MessageSquare,
  today: CalendarDays,
  trending_up: TrendingUp,
  trending_down: TrendingDown,
  progress_activity: LoaderCircle,
  light_mode: Sun,
  dark_mode: Moon,
  system_mode: Monitor,
  database: Database,
  inbox: Inbox,
  user: User,
  phone: Phone,
  location: MapPin,
  upload: Upload,
};

export interface IconProps extends Omit<React.SVGProps<SVGSVGElement>, 'ref'> {
  name: string;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export function Icon({ name, size = 18, strokeWidth = 1.75, className = '', ...rest }: IconProps) {
  const Cmp = ICONS[name] || Circle;
  return (
    <Cmp
      size={size}
      strokeWidth={strokeWidth}
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
      {...(rest as any)}
    />
  );
}

export default Icon;
