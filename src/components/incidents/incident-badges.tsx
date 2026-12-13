import {
  AlertTriangle,
  CheckCircle2,
  CircleDot,
  Clock,
  ClipboardCheck,
  Search,
  Truck,
  XCircle,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  getIncidentStatusPresentation,
  getUrgencyPresentation,
  type IncidentStatus,
  type IncidentUrgency,
} from "@/lib/operations-dashboard";

export function IncidentUrgencyBadge({
  urgency,
}: {
  urgency: IncidentUrgency;
}) {
  const presentation = getUrgencyPresentation(urgency);

  return (
    <StatusBadge
      variant={presentation.variant}
      icon={
        urgency === "critical" ? (
          <AlertTriangle className="h-3 w-3" />
        ) : (
          <Clock className="h-3 w-3" />
        )
      }
    >
      {presentation.label}
    </StatusBadge>
  );
}

function getStatusIcon(status: IncidentStatus) {
  switch (status) {
    case "open":
      return <CircleDot className="h-3 w-3" />;
    case "sourcing":
      return <Search className="h-3 w-3" />;
    case "review":
      return <ClipboardCheck className="h-3 w-3" />;
    case "reservation_pending":
      return <Clock className="h-3 w-3" />;
    case "reserved":
    case "received":
    case "resolved":
      return <CheckCircle2 className="h-3 w-3" />;
    case "fulfilment":
      return <Truck className="h-3 w-3" />;
    case "cancelled":
      return <XCircle className="h-3 w-3" />;
  }
}

export function IncidentStatusBadge({
  status,
}: {
  status: IncidentStatus;
}) {
  const presentation = getIncidentStatusPresentation(status);

  return (
    <StatusBadge variant={presentation.variant} icon={getStatusIcon(status)}>
      {presentation.label}
    </StatusBadge>
  );
}
