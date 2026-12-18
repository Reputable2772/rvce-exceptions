import { NavLink } from "react-router-dom";
import { useIncidentContext } from "@/context/IncidentContext";
import { cn } from "@/lib/utils";

const STEPS = [
  { to: "/incidents", label: "Workspace", end: true },
  { to: "/incidents/intake", label: "1. Intake" },
  { to: "/incidents/confirm", label: "2. Confirm" },
  { to: "/incidents/planning", label: "3. Planning" },
  { to: "/incidents/approval", label: "4. Approval" },
  { to: "/incidents/execution", label: "5. Execution" },
  { to: "/incidents/verify", label: "6. Verification" },
];

export function IncidentSubNav() {
  const { disruption, selectedPlan } = useIncidentContext();

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-2.5">
      <nav aria-label="Incident workflow steps" className="flex flex-wrap items-center gap-1.5">
        {STEPS.map((step) => (
          <NavLink
            key={step.to}
            to={step.to}
            end={step.end}
            className={({ isActive }) =>
              cn(
                "rounded-[4px] px-2.5 py-1 text-xs font-medium transition-colors",
                isActive
                  ? "border border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--text-primary)]"
                  : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
              )
            }
          >
            {step.label}
          </NavLink>
        ))}
      </nav>

      <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--text-secondary)]">
        {disruption ? (
          <span>
            {disruption.po_number ?? disruption.id} ·{" "}
            <span className="text-[var(--text-primary)]">{disruption.status}</span>
          </span>
        ) : (
          <span>No active disruption</span>
        )}
        {selectedPlan && (
          <span className="border-l border-[var(--border-subtle)] pl-2 text-[var(--brand-tertiary)]">
            {selectedPlan.objective} ({selectedPlan.status})
          </span>
        )}
      </div>
    </div>
  );
}
