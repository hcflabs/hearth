import type { ComponentType } from "react";
import {
  Armchair,
  Database,
  FolderKanban,
  Home,
  LayoutDashboard,
  Package,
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
  rooms: Armchair,
  projects: FolderKanban,
  metrics: Ruler,
  datasets: Database,
  properties: Home,
  settings: Settings,
  admin: ShieldCheck,
};
