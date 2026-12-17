<<<<<<< HEAD
import {
  computeAvailableToPromise,
  computeInventoryStale,
  computeSnapshotHash,
  type DbAdapter,
} from "../db/client.js";
import { ApiError } from "../schemas/common.js";
import type {
  AffectedOrder,
  BlastRadiusGraph,
  ImpactSummary,
  NetworkInventoryItem,
} from "../schemas/disruptions.js";
import { addDaysIso } from "./llmExtractor.js";

export interface TransferLaneOption {
  lane_id: string;
  source_warehouse_id: string;
  source_warehouse_code: string;
  dest_warehouse_id: string;
  cost_per_unit_usd: number;
  transit_hours: number;
  available_atp: number;
  is_stale: boolean;
}

export interface AltSupplierOption {
  supplier_id: string;
  code: string;
  name: string;
  lead_hours: number;
  surcharge_usd: number;
  moq: number;
  max_qty: number;
}

export interface DetailedAffectedOrder extends AffectedOrder {
  order_id: string;
  priority_weight: number;
  penalty_usd: number;
  allocated_local_atp: number;
  needed_recovery_boxes: number;
}

export interface ImpactAnalysisResult {
  po_id: string;
  po_number: string;
  supplier_id: string;
  supplier_name: string;
  product_id: string;
  sku: string;
  warehouse_id: string;
  warehouse_code: string;
  original_delivery: string;
  revised_delivery: string;
  delay_days: number;
  affected_qty: number;
  snapshot_hash: string;
  snapshot_payload: Record<string, unknown>;
  impact_summary: ImpactSummary;
  affected_orders: DetailedAffectedOrder[];
  blast_radius: BlastRadiusGraph;
  network_inventory: NetworkInventoryItem[];
  transfer_options: TransferLaneOption[];
  supplier_options: AltSupplierOption[];
}

export async function analyzeImpact(
  db: DbAdapter,
  params: {
    poNumber: string;
    sku: string;
    delayDays: number;
    affectedQty?: number | null;
    originalDelivery?: string | null;
    nowMs?: number;
  },
): Promise<ImpactAnalysisResult> {
  const po = await db.get<{
    id: string;
    po_number: string;
    supplier_id: string;
    dest_warehouse_id: string;
    expected_delivery: string;
  }>(
    "SELECT id, po_number, supplier_id, dest_warehouse_id, expected_delivery FROM purchase_orders WHERE po_number = ?",
    [params.poNumber],
  );
  if (!po) {
    throw new ApiError(404, "NOT_FOUND", `Purchase order ${params.poNumber} not found`);
  }

  const supplier = await db.get<{ id: string; code: string; name: string }>(
    "SELECT id, code, name FROM suppliers WHERE id = ?",
    [po.supplier_id],
  );
  const product = await db.get<{ id: string; sku: string; name: string }>(
    "SELECT id, sku, name FROM products WHERE sku = ?",
    [params.sku],
  );
  if (!supplier || !product) {
    throw new ApiError(404, "NOT_FOUND", `Supplier or product ${params.sku} not found`);
  }

  const poItem = await db.get<{ quantity: number }>(
    "SELECT quantity FROM purchase_order_items WHERE po_id = ? AND product_id = ?",
    [po.id, product.id],
  );
  const affectedQty = params.affectedQty ?? poItem?.quantity ?? 0;

  const originalDelivery = params.originalDelivery ?? po.expected_delivery;
  const revisedDelivery = addDaysIso(originalDelivery, params.delayDays);
  const nowMs = params.nowMs ?? Date.now();

  const invRows = await db.all<{
    warehouse_id: string;
    warehouse_code: string;
    warehouse_name: string;
    physical_quantity: number;
    reserved_quantity: number;
    safety_buffer_qty: number;
    last_verified_at: string;
    stock_source: string;
    is_stale: number;
  }>(
    `SELECT w.id AS warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            i.physical_quantity, i.reserved_quantity, i.safety_buffer_qty,
            i.last_verified_at, i.stock_source, i.is_stale
     FROM inventory i
     JOIN warehouses w ON w.id = i.warehouse_id
     WHERE i.product_id = ?
     ORDER BY w.code ASC`,
    [product.id],
  );

  const networkInventory: NetworkInventoryItem[] = invRows.map((row) => ({
    warehouse_code: row.warehouse_code,
    warehouse_name: row.warehouse_name,
    sku: product.sku,
    physical: row.physical_quantity,
    reserved: row.reserved_quantity,
    safety_buffer_qty: row.safety_buffer_qty,
    available_to_promise: computeAvailableToPromise(row),
    last_verified_at: row.last_verified_at,
    stock_source: row.stock_source,
    is_stale: computeInventoryStale(row, nowMs),
  }));

  const destInv = networkInventory.find((i) => i.warehouse_code === po.dest_warehouse_id) ??
    networkInventory.find((i) => {
      const match = invRows.find((r) => r.warehouse_id === po.dest_warehouse_id);
      return match ? i.warehouse_code === match.warehouse_code : false;
    });

  if (!destInv) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      `No inventory row found for destination warehouse ${po.dest_warehouse_id} and ${product.sku}`,
    );
  }

  const orderRows = await db.all<{
    id: string;
    order_number: string;
    customer_name: string;
    delivery_deadline: string;
    priority: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
    priority_weight: number;
    penalty_usd: number;
    quantity: number;
    allocated_qty: number;
  }>(
    `SELECT co.id, co.order_number, co.customer_name, co.delivery_deadline,
            co.priority, co.priority_weight, co.penalty_usd,
            coi.quantity, coi.allocated_qty
     FROM customer_orders co
     JOIN customer_order_items coi ON coi.order_id = co.id
     WHERE co.warehouse_id = ? AND coi.product_id = ? AND co.status != 'PROTECTED'
     ORDER BY co.priority_weight DESC, co.delivery_deadline ASC, co.order_number ASC`,
    [po.dest_warehouse_id, product.id],
  );

  let remainingLocalAtp = destInv.available_to_promise;
  let totalDemandBeforeRevised = 0;
  let affectedOrdersCount = 0;
  let safeOrdersCount = 0;

  const detailedOrders: DetailedAffectedOrder[] = orderRows.map((o) => {
    const remainingQty = Math.max(0, o.quantity - o.allocated_qty);
    const exposed = params.delayDays > 0 && o.delivery_deadline <= revisedDelivery;

    if (!exposed) {
      safeOrdersCount += 1;
      return {
        order_id: o.id,
        order_number: o.order_number,
        customer_name: o.customer_name,
        sku: product.sku,
        quantity: remainingQty,
        delivery_deadline: o.delivery_deadline,
        priority: o.priority,
        priority_weight: o.priority_weight,
        penalty_usd: o.penalty_usd,
        risk_status: "SAFE",
        shortfall_boxes: 0,
        allocated_local_atp: 0,
        needed_recovery_boxes: 0,
      };
    }

    totalDemandBeforeRevised += remainingQty;
    const localAlloc = Math.min(remainingLocalAtp, remainingQty);
    remainingLocalAtp -= localAlloc;
    const shortfall = remainingQty - localAlloc;
    if (shortfall > 0) {
      affectedOrdersCount += 1;
    } else {
      safeOrdersCount += 1;
    }

    return {
      order_id: o.id,
      order_number: o.order_number,
      customer_name: o.customer_name,
      sku: product.sku,
      quantity: remainingQty,
      delivery_deadline: o.delivery_deadline,
      priority: o.priority,
      priority_weight: o.priority_weight,
      penalty_usd: o.penalty_usd,
      risk_status: shortfall > 0 ? "AT_RISK" : "SAFE",
      shortfall_boxes: shortfall,
      allocated_local_atp: localAlloc,
      needed_recovery_boxes: shortfall,
    };
  });

  // Sort for display by order_number ascending (ORD-8801..ORD-8804)
  detailedOrders.sort((a, b) => a.order_number.localeCompare(b.order_number));

  const netShortfall = Math.max(0, totalDemandBeforeRevised - destInv.available_to_promise);

  const laneRows = await db.all<{
    id: string;
    source_warehouse_id: string;
    source_warehouse_code: string;
    dest_warehouse_id: string;
    cost_per_unit_usd: number;
    transit_hours: number;
  }>(
    `SELECT tl.id, tl.source_warehouse_id, w.code AS source_warehouse_code,
            tl.dest_warehouse_id, tl.cost_per_unit_usd, tl.transit_hours
     FROM transfer_lanes tl
     JOIN warehouses w ON w.id = tl.source_warehouse_id
     WHERE tl.dest_warehouse_id = ?
     ORDER BY tl.cost_per_unit_usd ASC`,
    [po.dest_warehouse_id],
  );

  const transferOptions: TransferLaneOption[] = laneRows.map((l) => {
    const inv = networkInventory.find((i) => i.warehouse_code === l.source_warehouse_code);
    return {
      lane_id: l.id,
      source_warehouse_id: l.source_warehouse_id,
      source_warehouse_code: l.source_warehouse_code,
      dest_warehouse_id: l.dest_warehouse_id,
      cost_per_unit_usd: l.cost_per_unit_usd,
      transit_hours: l.transit_hours,
      available_atp: inv?.available_to_promise ?? 0,
      is_stale: inv?.is_stale ?? true,
    };
  });

  const altSupRows = await db.all<{
    id: string;
    code: string;
    name: string;
    expedite_lead_hours: number;
    expedite_surcharge_usd: number;
    expedite_moq: number;
    expedite_max_qty: number;
  }>(
    `SELECT id, code, name, expedite_lead_hours, expedite_surcharge_usd, expedite_moq, expedite_max_qty
     FROM suppliers
     WHERE expedite_lead_hours IS NOT NULL AND expedite_surcharge_usd IS NOT NULL
     ORDER BY expedite_lead_hours ASC`,
  );

  const supplierOptions: AltSupplierOption[] = altSupRows.map((s) => ({
    supplier_id: s.id,
    code: s.code,
    name: s.name,
    lead_hours: s.expedite_lead_hours,
    surcharge_usd: s.expedite_surcharge_usd,
    moq: s.expedite_moq,
    max_qty: s.expedite_max_qty,
  }));

  const nodes: BlastRadiusGraph["nodes"] = [
    { id: supplier.code, type: "SUPPLIER", label: supplier.name, status: params.delayDays > 0 ? "DISRUPTED" : "ON_TRACK" },
    {
      id: po.po_number,
      type: "PURCHASE_ORDER",
      label: `${po.po_number} (${affectedQty.toLocaleString("en-US")} boxes)`,
      status: params.delayDays > 0 ? "DELAYED" : "ON_TRACK",
    },
    { id: product.sku, type: "PRODUCT", label: product.name, status: netShortfall > 0 ? "AT_RISK" : "SAFE" },
    {
      id: destInv.warehouse_code,
      type: "WAREHOUSE",
      label: `${destInv.warehouse_name ?? destInv.warehouse_code} (ATP: ${destInv.available_to_promise})`,
      status: netShortfall > 0 ? "SHORTAGE" : "OK",
    },
    ...detailedOrders.map((o) => ({
      id: o.order_number,
      type: "CUSTOMER_ORDER" as const,
      label: `${o.customer_name} (${o.quantity})`,
      status: o.risk_status,
    })),
  ];

  const edges: BlastRadiusGraph["edges"] = [
    { source: supplier.code, target: po.po_number, label: `+${params.delayDays}d delay` },
    { source: po.po_number, target: product.sku, label: `${affectedQty.toLocaleString("en-US")} boxes` },
    { source: product.sku, target: destInv.warehouse_code, label: `Shortfall: ${netShortfall}` },
    ...detailedOrders.map((o) => ({
      source: destInv.warehouse_code,
      target: o.order_number,
      label: `Due ${o.delivery_deadline} (${o.priority})`,
    })),
  ];

  const snapshotPayload = {
    warehouse_code: destInv.warehouse_code,
    sku: product.sku,
    inventory: networkInventory.map((i) => ({
      warehouse_code: i.warehouse_code,
      physical: i.physical,
      reserved: i.reserved,
      safety_buffer_qty: i.safety_buffer_qty,
      atp: i.available_to_promise,
    })),
    orders: detailedOrders.map((o) => ({
      order_number: o.order_number,
      quantity: o.quantity,
      deadline: o.delivery_deadline,
    })),
  };

  return {
    po_id: po.id,
    po_number: po.po_number,
    supplier_id: supplier.code,
    supplier_name: supplier.name,
    product_id: product.id,
    sku: product.sku,
    warehouse_id: po.dest_warehouse_id,
    warehouse_code: destInv.warehouse_code,
    original_delivery: originalDelivery,
    revised_delivery: revisedDelivery,
    delay_days: params.delayDays,
    affected_qty: affectedQty,
    snapshot_hash: computeSnapshotHash(snapshotPayload),
    snapshot_payload: snapshotPayload,
    impact_summary: {
      warehouse_code: destInv.warehouse_code,
      physical_stock: destInv.physical,
      reserved_stock: destInv.reserved,
      safety_buffer_qty: destInv.safety_buffer_qty,
      available_to_promise: destInv.available_to_promise,
      last_verified_at: destInv.last_verified_at,
      stock_source: destInv.stock_source,
      is_stale: destInv.is_stale,
      total_demand_before_revised_eta: totalDemandBeforeRevised,
      net_shortfall_boxes: netShortfall,
      affected_orders_count: affectedOrdersCount,
      safe_orders_count: safeOrdersCount,
    },
    affected_orders: detailedOrders,
    blast_radius: { nodes, edges },
    network_inventory: networkInventory,
    transfer_options: transferOptions,
    supplier_options: supplierOptions,
  };
}
=======
import { createHash } from "node:crypto";

export interface InventoryPosition {
  warehouse_code: string;
  physical: number;
  reserved: number;
  safety_buffer_qty: number;
  last_verified_at: string;
  stock_source: "ERP_SYNC" | "CYCLE_COUNT" | "SEED_DEMO" | "UNVERIFIED" | string;
  is_stale?: boolean;
}

export interface CustomerOrder {
  order_number: string;
  customer_name: string;
  sku: string;
  quantity: number;
  delivery_deadline: string;
  priority: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  priority_weight?: number;
  penalty_usd?: number;
}

export interface ImpactInput {
  warehouse_code: string;
  sku: string;
  affected_qty: number;
  revised_delivery: string;
  inventory: InventoryPosition[];
  orders: CustomerOrder[];
  now?: string | Date;
  stale_after_hours?: number;
}

export interface ImpactOrder extends CustomerOrder {
  risk_status: "AT_RISK" | "SAFE";
  shortfall_boxes: number;
}

export interface ImpactResult {
  impact_summary: {
    warehouse_code: string;
    physical_stock: number;
    reserved_stock: number;
    safety_buffer_qty: number;
    available_to_promise: number;
    last_verified_at: string;
    stock_source: string;
    is_stale: boolean;
    total_demand_before_revised_eta: number;
    net_shortfall_boxes: number;
    affected_orders_count: number;
    safe_orders_count: number;
  };
  affected_orders: ImpactOrder[];
  network_inventory: Array<InventoryPosition & { available_to_promise: number; is_stale: boolean }>;
  blast_radius: { nodes: Array<{ id: string; type: string; label: string; status: string }>; edges: Array<{ source: string; target: string; label: string }> };
}

function isStale(position: InventoryPosition, now: Date, staleAfterHours: number): boolean {
  const verifiedAt = Date.parse(position.last_verified_at);
  return position.is_stale === true || position.stock_source === "UNVERIFIED" ||
    !Number.isFinite(verifiedAt) || now.getTime() - verifiedAt > staleAfterHours * 3_600_000;
}

export function availableToPromise(position: Pick<InventoryPosition, "physical" | "reserved" | "safety_buffer_qty">): number {
  return Math.max(0, position.physical - position.reserved - position.safety_buffer_qty);
}

export function calculateImpact(input: ImpactInput): ImpactResult {
  const now = input.now instanceof Date ? input.now : new Date(input.now ?? Date.now());
  const staleAfterHours = input.stale_after_hours ?? 24;
  const inventory = input.inventory.map((position) => ({
    ...position,
    available_to_promise: availableToPromise(position),
    is_stale: isStale(position, now, staleAfterHours),
  }));
  const local = inventory.find((position) => position.warehouse_code === input.warehouse_code);
  if (!local) throw new Error(`Inventory is missing for warehouse ${input.warehouse_code}`);
  if (!Number.isFinite(input.affected_qty) || input.affected_qty < 0) throw new Error("affected_qty must be a non-negative number");
  const orders = input.orders.filter((order) => order.sku === input.sku)
    .slice().sort((a, b) => a.delivery_deadline.localeCompare(b.delivery_deadline) || a.order_number.localeCompare(b.order_number));
  const dueBeforeEta = orders.filter((order) => order.delivery_deadline < input.revised_delivery);
  const demand = dueBeforeEta.reduce((sum, order) => sum + order.quantity, 0);
  const shortfall = Math.max(0, demand - local.available_to_promise);
  let remaining = local.available_to_promise;
  const affectedOrders = orders.map((order) => {
    const allocated = Math.min(order.quantity, remaining);
    remaining -= allocated;
    const disrupted = order.delivery_deadline < input.revised_delivery;
    const shortage = disrupted ? order.quantity - allocated : 0;
    return { ...order, risk_status: shortage > 0 ? "AT_RISK" as const : "SAFE" as const, shortfall_boxes: shortage };
  });

  const nodes = [
    { id: input.sku, type: "PRODUCT", label: input.sku, status: shortfall > 0 ? "AT_RISK" : "SAFE" },
    ...inventory.map((position) => ({ id: position.warehouse_code, type: "WAREHOUSE", label: `${position.warehouse_code} (ATP: ${position.available_to_promise})`, status: position.is_stale ? "STALE" : position.warehouse_code === input.warehouse_code && shortfall > 0 ? "SHORTAGE" : "READY" })),
    ...affectedOrders.map((order) => ({ id: order.order_number, type: "CUSTOMER_ORDER", label: `${order.order_number} (${order.quantity})`, status: order.risk_status })),
  ];
  const edges = [
    ...inventory.map((position) => ({ source: input.sku, target: position.warehouse_code, label: `ATP: ${position.available_to_promise}` })),
    ...affectedOrders.map((order) => ({ source: input.warehouse_code, target: order.order_number, label: `Due ${order.delivery_deadline} (${order.priority})` })),
  ];
  return {
    impact_summary: {
      warehouse_code: input.warehouse_code,
      physical_stock: local.physical,
      reserved_stock: local.reserved,
      safety_buffer_qty: local.safety_buffer_qty,
      available_to_promise: local.available_to_promise,
      last_verified_at: local.last_verified_at,
      stock_source: local.stock_source,
      is_stale: local.is_stale,
      total_demand_before_revised_eta: demand,
      net_shortfall_boxes: shortfall,
      affected_orders_count: dueBeforeEta.length,
      safe_orders_count: affectedOrders.filter((order) => order.risk_status === "SAFE").length,
    },
    affected_orders: affectedOrders,
    network_inventory: inventory,
    blast_radius: { nodes, edges },
  };
}

export function createSnapshotHash(snapshot: unknown): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)]));
    return value;
  };
  return `sha256:${createHash("sha256").update(JSON.stringify(canonical(snapshot))).digest("hex")}`;
}
>>>>>>> 125e16a (checkpoint 1 - T4 and T5)
