import {
  Activity,
  Compass,
  FileBarChart2,
  GitBranch,
  KeyRound,
  MapPin,
  Network,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface CommandPaletteAction {
  id: string;
  label: string;
  category: "Navigation" | "Sections" | "Operations";
  keywords: string;
  icon: typeof Network;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  demoMode?: boolean;
  onRefresh: () => void;
  onOpenTokenModal: () => void;
  onOpenResetModal: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  demoMode,
  onRefresh,
  onOpenTokenModal,
  onOpenResetModal,
}: CommandPaletteProps) {
  const navigate = useNavigate();
  const location = useLocation();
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

  const jumpToSection = (sectionId: string) => {
    if (location.pathname !== "/") {
      navigate("/");
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 150);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const actions = useMemo<CommandPaletteAction[]>(() => {
    const base: CommandPaletteAction[] = [
      {
        id: "nav-home",
        label: "Go to Recovery Command Center (/)",
        category: "Navigation",
        keywords: "home command center dashboard overview",
        icon: Network,
        run: () => navigate("/"),
      },
      {
        id: "nav-audit",
        label: "Go to Audit, Reliability & Baseline (/audit)",
        category: "Navigation",
        keywords: "audit analytics reliability baseline timeline",
        icon: FileBarChart2,
        run: () => navigate("/audit"),
      },
      {
        id: "sec-intake",
        label: "Jump to Disruption Intake (Email / PDF / Presets)",
        category: "Sections",
        keywords: "ingest email pdf disruption confirm",
        icon: Sparkles,
        run: () => jumpToSection("section-incident-intake"),
      },
      {
        id: "sec-graph",
        label: "Jump to Interactive Blast-Radius Graph",
        category: "Sections",
        keywords: "graph trace nodes edges dependency",
        icon: GitBranch,
        run: () => jumpToSection("section-blast-radius"),
      },
      {
        id: "sec-customers",
        label: "Jump to Customer Impact Spotlight",
        category: "Sections",
        keywords: "customer orders risk protected ord",
        icon: ShoppingCart,
        run: () => jumpToSection("section-customer-spotlight"),
      },
      {
        id: "sec-map",
        label: "Jump to OpenStreetMap Supply Network Map",
        category: "Sections",
        keywords: "map geo openstreetmap suppliers warehouses",
        icon: MapPin,
        run: () => jumpToSection("section-network-map"),
      },
      {
        id: "sec-whatif",
        label: "Jump to What-If Delay Simulator",
        category: "Sections",
        keywords: "simulate what-if delay slider sensitivity",
        icon: SlidersHorizontal,
        run: () => jumpToSection("section-what-if"),
      },
      {
        id: "sec-plans",
        label: "Jump to Recovery Decision Arena & Scatter Plot",
        category: "Sections",
        keywords: "plans milp cheapest fastest approve execute verify scatter",
        icon: Compass,
        run: () => jumpToSection("section-recovery-arena"),
      },
      {
        id: "sec-timeline",
        label: "Jump to Recovery Mission Timeline",
        category: "Sections",
        keywords: "timeline stages lifecycle verification",
        icon: Activity,
        run: () => jumpToSection("section-mission-timeline"),
      },
      {
        id: "op-refresh",
        label: "Refresh Backend Health & Operational State",
        category: "Operations",
        keywords: "refresh reload health overview",
        icon: RefreshCw,
        run: onRefresh,
      },
    ];

    if (demoMode) {
      base.push({
        id: "op-reset",
        label: "Reset Seeded Dunder Mifflin Demo State",
        category: "Operations",
        keywords: "reset demo seed restore",
        icon: RotateCcw,
        run: onOpenResetModal,
      });
    } else {
      base.push({
        id: "op-token",
        label: "Configure X-Demo-Token Session Key",
        category: "Operations",
        keywords: "token auth key settings",
        icon: KeyRound,
        run: onOpenTokenModal,
      });
    }

    return base;
  }, [demoMode, location.pathname, navigate, onOpenResetModal, onOpenTokenModal, onRefresh]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q),
    );
  }, [actions, query]);

  const executeItem = (action: CommandPaletteAction | undefined) => {
    if (!action) return;
    onOpenChange(false);
    action.run();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <div className="sr-only">
          <DialogTitle>Command Palette</DialogTitle>
          <DialogDescription>
            Quickly navigate routes, jump to operational sections, or run Control Tower actions.
          </DialogDescription>
        </div>

        <div className="flex items-center gap-2 border-b border-[#DCE6F2] px-4 py-3">
          <Search className="h-4 w-4 text-[#0877D1] shrink-0" aria-hidden="true" />
          <Input
            autoFocus
            aria-label="Command palette search"
            placeholder="Type a command, section, or route..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) =>
                  filtered.length ? (i - 1 + filtered.length) % filtered.length : 0,
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                executeItem(filtered[activeIndex]);
              }
            }}
            className="border-0 bg-transparent px-0 shadow-none focus-visible:outline-none"
          />
          <kbd className="rounded border border-[#DCE6F2] bg-[#F8FBFF] px-1.5 py-0.5 font-mono text-[10px] text-[#5F7390]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2" role="listbox" aria-label="Command options">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#8798AD]">
              No matching commands found.
            </p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeItem(item)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition-colors cursor-pointer",
                    isSelected
                      ? "bg-[#E4F1FF] text-[#0877D1] font-semibold"
                      : "text-[#102747] hover:bg-[#F8FBFF]",
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        isSelected ? "text-[#0877D1]" : "text-[#5F7390]",
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="shrink-0 rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-[#5F7390] border border-[#DCE6F2]/70">
                    {item.category}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#DCE6F2] bg-[#F8FBFF] px-4 py-2 text-[10px] text-[#5F7390]">
          <span>↑↓ Navigate • ↵ Execute</span>
          <span>Ctrl+K / ⌘K</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
