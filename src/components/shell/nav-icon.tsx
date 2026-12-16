import {
  Activity,
  Building2,
  History,
  Inbox,
  Siren,
  SlidersHorizontal,
} from "lucide-react";
import type { NavIconKey } from "@/lib/navigation";

export interface NavIconProps {
  name: NavIconKey;
  className?: string;
}

export function NavIcon({ name, className }: NavIconProps) {
  switch (name) {
    case "operations":
      return <Activity className={className} aria-hidden="true" />;
    case "incidents":
      return <Siren className={className} aria-hidden="true" />;
    case "enquiries":
      return <Inbox className={className} aria-hidden="true" />;
    case "network":
      return <Building2 className={className} aria-hidden="true" />;
    case "evidence":
      return <History className={className} aria-hidden="true" />;
    case "demo":
      return <SlidersHorizontal className={className} aria-hidden="true" />;
  }
}
