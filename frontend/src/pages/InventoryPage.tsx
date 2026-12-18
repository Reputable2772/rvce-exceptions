import { motion } from "framer-motion";
import { AlertTriangle, Boxes, CheckCircle2, Download, PackageCheck, Plus } from "lucide-react";
import { lazy, Suspense, useState, type FormEvent } from "react";
import { useCreateProductMutation } from "@/api/catalog";
import { NormalizedApiError } from "@/api/client";
import { useOverviewQuery } from "@/api/overview";
import { useShortagePredictionsQuery } from "@/api/planning";
import { InventoryImpactTable } from "@/components/command-center/InventoryImpactTable";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { formatQuantity } from "@/lib/formatters";

const PlanningIntelligencePanel = lazy(() =>
  import("@/components/command-center/PlanningIntelligencePanel").then((m) => ({
    default: m.PlanningIntelligencePanel,
  })),
);

export function InventoryPage() {
  const { notify } = useToast();
  const createProduct = useCreateProductMutation();
  const [addOpen, setAddOpen] = useState(false);
  const [prodSku, setProdSku] = useState("");
  const [prodName, setProdName] = useState("");
  const [prodUnit, setProdUnit] = useState("boxes");
  const [prodCost, setProdCost] = useState("48");
  const [prodWh, setProdWh] = useState("WH-SCR");
  const [prodQty, setProdQty] = useState("150");
  const [prodBuffer, setProdBuffer] = useState("15");

  const handleAddProduct = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await createProduct.mutateAsync({
        sku: prodSku.trim(),
        name: prodName.trim(),
        unit: prodUnit.trim(),
        unit_cost_usd: Number(prodCost),
        warehouse_code: prodWh,
        initial_physical_qty: Number(prodQty),
        safety_buffer_qty: Number(prodBuffer),
      });
      notify({
        tone: "success",
        title: "Product Added",
        description: `${res.sku} (${res.name}) added and initialized in ${prodWh}.`,
      });
      setAddOpen(false);
      setProdSku("");
      setProdName("");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Failed to add product.";
      notify({ tone: "error", title: "Create Product Failed", description: msg });
    }
  };

  const {
    data: overview,
    isLoading: overviewLoading,
    error: overviewError,
    refetch: refetchOverview,
  } = useOverviewQuery();
  const { data: shortages } = useShortagePredictionsQuery(14);

  const warehouses = overview?.warehouses ?? [];
  const totalPhysical = warehouses.reduce((s, w) => s + (w.physical ?? 0), 0);
  const totalReserved = warehouses.reduce((s, w) => s + (w.reserved ?? 0), 0);
  const totalAtp = warehouses.reduce((s, w) => s + (w.available_to_promise ?? 0), 0);
  const totalShortfall =
    shortages?.predictions?.reduce((s, item) => s + (item.projected_shortage_units ?? 0), 0) ?? null;

  const handleExportCsv = () => {
    const header = [
      "warehouse_code",
      "warehouse_name",
      "sku",
      "physical",
      "reserved",
      "safety_buffer_qty",
      "available_to_promise",
      "stock_source",
      "is_stale",
      "last_verified_at",
    ].join(",");
    const rows = warehouses.map((w) =>
      [
        w.warehouse_code,
        `"${(w.warehouse_name ?? "").replace(/"/g, '""')}"`,
        w.sku ?? "",
        w.physical,
        w.reserved,
        w.safety_buffer_qty,
        w.available_to_promise,
        w.stock_source,
        w.is_stale,
        w.last_verified_at,
      ].join(","),
    );
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `resilience-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] px-5 py-3.5">
        <div>
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            Inventory &amp; Proactive Demand Forecasting
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Verified ATP positions, freshness audits, shortage risk horizons, and advisory restocking.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Product
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleExportCsv}
            disabled={warehouses.length === 0}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </Button>
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Physical Stock</CardTitle>
            <Boxes className="h-4 w-4 text-[var(--brand-tertiary)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {formatQuantity(totalPhysical, "boxes")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Reserved Stock</CardTitle>
            <PackageCheck className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {formatQuantity(totalReserved, "boxes")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Available to Promise</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--status-success)]">
                {formatQuantity(totalAtp, "boxes")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Demand Shortfall</CardTitle>
            <AlertTriangle className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            <p className="font-headline text-2xl font-bold tabular-nums text-[var(--brand-primary)]">
              {totalShortfall !== null ? formatQuantity(totalShortfall, "boxes") : "Unavailable"}
            </p>
          </CardContent>
        </Card>
      </section>

      <InventoryImpactTable
        items={overview?.warehouses}
        isLoading={overviewLoading}
        error={overviewError}
        onRetry={() => void refetchOverview()}
      />

      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <PlanningIntelligencePanel />
      </Suspense>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Product</DialogTitle>
            <DialogDescription>
              Add a catalog SKU and initialize its stock position in a warehouse.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleAddProduct(e)} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Product SKU</span>
                <Input
                  required
                  placeholder="SKU-ENV-KRF"
                  value={prodSku}
                  onChange={(e) => setProdSku(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Unit Cost ($)</span>
                <Input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={prodCost}
                  onChange={(e) => setProdCost(e.target.value)}
                />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-[var(--text-primary)]">Product Name</span>
              <Input
                required
                placeholder="Kraft Interoffice Envelopes"
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
              />
            </label>
            <div className="grid grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Warehouse</span>
                <select
                  value={prodWh}
                  onChange={(e) => setProdWh(e.target.value)}
                  className="h-9 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="WH-SCR">WH-SCR</option>
                  <option value="WH-STM">WH-STM</option>
                  <option value="WH-NSH">WH-NSH</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Initial Stock</span>
                <Input
                  required
                  type="number"
                  min="0"
                  value={prodQty}
                  onChange={(e) => setProdQty(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Safety Buffer</span>
                <Input
                  required
                  type="number"
                  min="0"
                  value={prodBuffer}
                  onChange={(e) => setProdBuffer(e.target.value)}
                />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-[var(--text-primary)]">Unit</span>
              <Input
                required
                placeholder="boxes"
                value={prodUnit}
                onChange={(e) => setProdUnit(e.target.value)}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createProduct.isPending}>
                {createProduct.isPending ? "Creating..." : "Create Product"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
