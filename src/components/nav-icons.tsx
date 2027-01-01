import type { ComponentType } from "react";
import {
  BookOpen,
  BookOpenCheck,
  Database,
  FolderKanban,
  Home,
  LayoutDashboard,
  Package,
  Palette,
  PawPrint,
  Ruler,
  Settings,
  ShieldCheck,
} from "lucide-react";
import type { NavIcon } from "@/components/nav";

type NavIconComponent = ComponentType<{
  className?: string;
  strokeWidth?: number;
  "aria-hidden"?: boolean;
}>;

/** Shared icon map for the sidebar, palette, and breadcrumbs. */
export const NAV_ICONS: Record<NavIcon, NavIconComponent> = {
  overview: LayoutDashboard,
  inventory: Package,
  projects: FolderKanban,
  rooms: Palette,
  pets: PawPrint,
  sitting: BookOpenCheck,
  metrics: Ruler,
  datasets: Database,
  booklets: BookOpen,
  properties: Home,
  settings: Settings,
  admin: ShieldCheck,
};
