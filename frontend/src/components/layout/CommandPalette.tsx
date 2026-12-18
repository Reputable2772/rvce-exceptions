import {
  Boxes,
  Factory,
  FileCheck2,
  LayoutDashboard,
  RotateCcw,
  Search,
  ShieldAlert,
  Truck,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface CommandPaletteAction {
  id: string;
  label: string;
  category: "Navigation" | "Operations";
  keywords: string;
  icon: typeof LayoutDashboard;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenResetConfirm: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  onOpenResetConfirm,
}: CommandPaletteProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  const actions = useMemo<CommandPaletteAction[]>(
    () => [
      {
        id: "nav-home",
        label: "Command Center (/)",
        category: "Navigation",
        keywords: "home command center dashboard overview",
        icon: LayoutDashboard,
        run: () => navigate("/"),
      },
      {
        id: "nav-incidents",
        label: "Incident Workspace (/incidents)",
        category: "Navigation",
        keywords: "incident workspace intake confirmation recovery plan what-if approval",
        icon: ShieldAlert,
        run: () => navigate("/incidents"),
      },
      {
        id: "nav-shipments",
        label: "Shipment Tracking (/shipments)",
        category: "Navigation",
        keywords: "shipments mqtt telemetry map tracking",
        icon: Truck,
        run: () => navigate("/shipments"),
      },
      {
        id: "nav-inventory",
        label: "Inventory & Forecasting (/inventory)",
        category: "Navigation",
        keywords: "inventory atp forecast shortage restock",
        icon: Boxes,
        run: () => navigate("/inventory"),
      },
      {
        id: "nav-suppliers",
        label: "Supplier Intelligence (/suppliers)",
        category: "Navigation",
        keywords: "suppliers reliability expedite score",
        icon: Factory,
        run: () => navigate("/suppliers"),
      },
      {
        id: "nav-audit",
        label: "Audit & Sustainability (/audit)",
        category: "Navigation",
        keywords: "audit sustainability sdg distributor efficiency timeline",
        icon: FileCheck2,
        run: () => navigate("/audit"),
      },
      {
        id: "op-reset",
        label: "Reset Demo Scenario",
        category: "Operations",
        keywords: "reset demo seed dunder mifflin",
        icon: RotateCcw,
        run: onOpenResetConfirm,
      },
    ],
    [navigate, onOpenResetConfirm],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.keywords.toLowerCase().includes(q),
    );
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const execute = (action: CommandPaletteAction | undefined) => {
    if (!action) return;
    onOpenChange(false);
    action.run();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogTitle className="sr-only">Quick Command Palette</DialogTitle>
        <DialogDescription className="sr-only">
          Jump to any Resilience view or trigger operational actions.
        </DialogDescription>
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
          <Input
            aria-label="Command palette search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((prev) => (prev + 1) % Math.max(1, filtered.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex(
                  (prev) => (prev - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length),
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                execute(filtered[activeIndex]);
              }
            }}
            placeholder="Jump to workspace, tracking, inventory, or audit..."
            className="border-0 bg-transparent px-0 focus-visible:ring-0"
            autoFocus
          />
        </div>
        <div className="max-h-72 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-secondary)]">No matching commands.</p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => execute(item)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-[6px] px-3 py-2 text-left text-xs transition-colors cursor-pointer",
                    isSelected
                      ? "bg-[var(--brand-soft)] text-[var(--text-primary)] border border-[var(--brand-primary)]/60"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] border border-transparent",
                  )}
                >
                  <span className="flex items-center gap-2.5 font-medium">
                    <Icon className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                    {item.label}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    {item.category}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
