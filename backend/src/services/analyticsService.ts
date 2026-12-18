import { computeAvailableToPromise, computeInventoryStale, type DbAdapter } from "../db/client.js";
import type {
  DistributorEfficiencyResponse,
  SdgAlignmentResponse,
  SupplierReliabilityResponse,
} from "../schemas/analytics.js";
import { CO2_KG_PER_UNIT, recommendRestock } from "./restockRecommender.js";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export async function getDistributorEfficiency(
  db: DbAdapter,
): Promise<DistributorEfficiencyResponse> {
  const warehouses = await db.all<{
    id: string;
    code: string;
    name: string;
    location: string;
  }>("SELECT id, code, name, location FROM warehouses ORDER BY code ASC");

  const invRows = await db.all<{
    warehouse_id: string;
    warehouse_code: string;
    product_id: string;
    sku: string;
    physical_quantity: number;
    reserved_quantity: number;
    safety_buffer_qty: number;
    last_verified_at: string;
    stock_source: string;
    is_stale: number;
  }>(
    `SELECT i.warehouse_id, w.code AS warehouse_code, i.product_id, p.sku,
            i.physical_quantity, i.reserved_quantity, i.safety_buffer_qty,
            i.last_verified_at, i.stock_source, i.is_stale
     FROM inventory i
     JOIN warehouses w ON w.id = i.warehouse_id
     JOIN products p ON p.id = i.product_id
     ORDER BY w.code ASC, p.sku ASC`,
  );

  const orderRows = await db.all<{
    id: string;
    order_number: string;
    warehouse_id: string;
    delivery_deadline: string;
    priority_weight: number;
    penalty_usd: number;
    status: string;
    product_id: string;
    quantity: number;
    allocated_qty: number;
  }>(
    `SELECT co.id, co.order_number, co.warehouse_id, co.delivery_deadline,
            co.priority_weight, co.penalty_usd, co.status,
            coi.product_id, coi.quantity, coi.allocated_qty
     FROM customer_orders co
     JOIN customer_order_items coi ON coi.order_id = co.id
     ORDER BY co.priority_weight DESC, co.delivery_deadline ASC, co.order_number ASC`,
  );

  // Active unresolved disruptions with delay info
  const activeDisruptions = await db.all<{
    id: string;
    po_id: string | null;
    product_id: string | null;
    revised_delivery: string | null;
    delay_days: number | null;
    status: string;
    dest_warehouse_id: string | null;
  }>(
    `SELECT d.id, d.po_id, d.product_id, d.revised_delivery, d.delay_days, d.status,
            po.dest_warehouse_id
     FROM disruption_events d
     LEFT JOIN purchase_orders po ON po.id = d.po_id
     WHERE d.status IN ('ANALYZED', 'PLANNED')`,
  );

  const plans = await db.all<{
    id: string;
    disruption_id: string;
    objective: string;
    estimated_cost_usd: number;
    completion_hours: number;
    orders_protected_count: number;
    orders_at_risk_count: number;
    protected_order_numbers: string;
    at_risk_order_numbers: string;
    status: string;
    created_at: string;
  }>("SELECT * FROM recovery_plans ORDER BY created_at DESC");

  const actions = await db.all<{
    id: string;
    plan_id: string;
    action_type: string;
    quantity: number;
    source_warehouse_id: string | null;
    dest_warehouse_id: string | null;
    alt_supplier_id: string | null;
    cost_usd: number;
    eta_hours: number;
    status: string;
    plan_status: string;
  }>(
    `SELECT ra.id, ra.plan_id, ra.action_type, ra.quantity, ra.source_warehouse_id,
            ra.dest_warehouse_id, ra.alt_supplier_id, ra.cost_usd, ra.eta_hours, ra.status,
            rp.status AS plan_status
     FROM recovery_actions ra
     JOIN recovery_plans rp ON rp.id = ra.plan_id`,
  );

  const laneRows = await db.all<{
    id: string;
    source_warehouse_code: string;
    dest_warehouse_code: string;
    cost_per_unit_usd: number;
    transit_hours: number;
  }>(
    `SELECT tl.id, sw.code AS source_warehouse_code, dw.code AS dest_warehouse_code,
            tl.cost_per_unit_usd, tl.transit_hours
     FROM transfer_lanes tl
     JOIN warehouses sw ON sw.id = tl.source_warehouse_id
     JOIN warehouses dw ON dw.id = tl.dest_warehouse_id
     ORDER BY tl.cost_per_unit_usd ASC`,
  );

  // Map latest plan per disruption to understand orders protected vs projected
  const measuredPlans = plans.filter((p) =>
    ["APPROVED", "EXECUTING", "PARTIALLY_EXECUTED", "VERIFIED"].includes(p.status),
  );
  const verifiedPlans = plans.filter((p) => p.status === "VERIFIED");
  const executingOrApprovedPlans = plans.filter((p) =>
    ["APPROVED", "EXECUTING", "PARTIALLY_EXECUTED"].includes(p.status),
  );
  const proposedPlans = plans.filter((p) =>
    ["PROPOSED", "PENDING_OVERRIDE"].includes(p.status),
  );

  // Pick a representative proposed plan per disruption (prefer CUSTOMER_PROTECTION)
  const bestProposedByDisruption = new Map<string, (typeof plans)[number]>();
  for (const p of proposedPlans) {
    const existing = bestProposedByDisruption.get(p.disruption_id);
    if (!existing || p.objective === "CUSTOMER_PROTECTION") {
      bestProposedByDisruption.set(p.disruption_id, p);
    }
  }
  const representativeProposed = Array.from(bestProposedByDisruption.values());

  // Compute per-warehouse inventory and order fulfilment
  const warehouseStats = warehouses.map((wh) => {
    const whInv = invRows.filter((i) => i.warehouse_id === wh.id || i.warehouse_code === wh.code);
    const physicalUnits = whInv.reduce((sum, r) => sum + Number(r.physical_quantity), 0);
    const reservedUnits = whInv.reduce((sum, r) => sum + Number(r.reserved_quantity), 0);
    const safetyBufferUnits = whInv.reduce((sum, r) => sum + Number(r.safety_buffer_qty), 0);
    const atpUnits = whInv.reduce((sum, r) => sum + computeAvailableToPromise(r), 0);

    const utilisationPct =
      physicalUnits > 0 ? round1(((reservedUnits + safetyBufferUnits) / physicalUnits) * 100) : 0;
    const atpSharePct = physicalUnits > 0 ? round1((atpUnits / physicalUnits) * 100) : 0;

    const whOrders = orderRows.filter((o) => o.warehouse_id === wh.id || o.warehouse_id === wh.code);
    const whDisruptions = activeDisruptions.filter(
      (d) => d.dest_warehouse_id === wh.id && Number(d.delay_days ?? 0) > 0,
    );

    // Track remaining ATP per product at this warehouse for accurate exposure estimation
    const remainingAtpByProduct = new Map<string, number>();
    for (const inv of whInv) {
      remainingAtpByProduct.set(
        inv.product_id,
        (remainingAtpByProduct.get(inv.product_id) ?? 0) + computeAvailableToPromise(inv),
      );
    }

    let protectedOrders = 0;
    let onTrackOrders = 0;
    let delayedOrAtRiskOrders = 0;
    let totalOrderedUnits = 0;
    let coveredUnits = 0;

    for (const ord of whOrders) {
      const qty = Number(ord.quantity);
      const allocated = Number(ord.allocated_qty);
      totalOrderedUnits += qty;

      if (ord.status === "PROTECTED") {
        protectedOrders += 1;
        coveredUnits += qty;
        continue;
      }

      const exposedByDisruption = whDisruptions.some(
        (d) =>
          (!d.product_id || d.product_id === ord.product_id) &&
          d.revised_delivery !== null &&
          ord.delivery_deadline <= d.revised_delivery,
      );

      if (ord.status === "DELAYED" || ord.status === "AT_RISK") {
        delayedOrAtRiskOrders += 1;
        coveredUnits += Math.min(qty, allocated);
      } else if (exposedByDisruption) {
        const remainingNeeded = Math.max(0, qty - allocated);
        const availForSku = remainingAtpByProduct.get(ord.product_id) ?? 0;
        const localCover = Math.min(availForSku, remainingNeeded);
        remainingAtpByProduct.set(ord.product_id, availForSku - localCover);
        if (localCover < remainingNeeded) {
          delayedOrAtRiskOrders += 1;
          coveredUnits += allocated + localCover;
        } else {
          onTrackOrders += 1;
          coveredUnits += qty;
        }
      } else {
        onTrackOrders += 1;
        coveredUnits += qty;
      }
    }

    const totalOrders = whOrders.length;
    const fillRatePct =
      totalOrderedUnits > 0 ? round1((coveredUnits / totalOrderedUnits) * 100) : null;

    const whActions = actions.filter((a) => a.plan_status !== "REJECTED" && a.plan_status !== "STALE");
    const inboundTransferUnits = whActions
      .filter((a) => a.action_type === "WAREHOUSE_TRANSFER" && a.dest_warehouse_id === wh.code)
      .reduce((sum, a) => sum + Number(a.quantity), 0);
    const outboundTransferUnits = whActions
      .filter((a) => a.action_type === "WAREHOUSE_TRANSFER" && a.source_warehouse_id === wh.code)
      .reduce((sum, a) => sum + Number(a.quantity), 0);

    const candidatePlans =
      measuredPlans.length > 0 ? measuredPlans : representativeProposed;
    const activeWhPlans = candidatePlans.filter((p) =>
      actions.some((a) => a.plan_id === p.id && a.dest_warehouse_id === wh.code),
    );
    const plansForStats =
      activeWhPlans.length > 0
        ? activeWhPlans
        : totalOrders > 0
          ? candidatePlans
          : [];
    const avgCompletionHours =
      plansForStats.length > 0
        ? round1(
            plansForStats.reduce((s, p) => s + Number(p.completion_hours), 0) /
              plansForStats.length,
          )
        : null;
    const totalWhPlanCost = plansForStats.reduce((s, p) => s + Number(p.estimated_cost_usd), 0);
    const totalWhProtected = plansForStats.reduce((s, p) => s + Number(p.orders_protected_count), 0);
    const distCostPerOrder =
      totalWhProtected > 0 ? round2(totalWhPlanCost / totalWhProtected) : null;

    return {
      warehouse_code: wh.code,
      warehouse_name: wh.name,
      location: wh.location,
      physical_units: physicalUnits,
      reserved_units: reservedUnits,
      safety_buffer_units: safetyBufferUnits,
      available_to_promise: atpUnits,
      utilisation_pct: utilisationPct,
      atp_share_pct: atpSharePct,
      total_orders: totalOrders,
      protected_orders: protectedOrders,
      on_track_orders: onTrackOrders,
      delayed_or_at_risk_orders: delayedOrAtRiskOrders,
      total_ordered_units: totalOrderedUnits,
      covered_units: coveredUnits,
      fill_rate_pct: fillRatePct,
      inbound_transfer_units: inboundTransferUnits,
      outbound_transfer_units: outboundTransferUnits,
      avg_recovery_completion_hours: avgCompletionHours,
      distribution_cost_per_order_usd: distCostPerOrder,
    };
  });

  const totalOrders = warehouseStats.reduce((s, w) => s + w.total_orders, 0);
  const protectedOrders = warehouseStats.reduce((s, w) => s + w.protected_orders, 0);
  const onTrackOrders = warehouseStats.reduce((s, w) => s + w.on_track_orders, 0);
  const delayedOrAtRiskOrders = warehouseStats.reduce((s, w) => s + w.delayed_or_at_risk_orders, 0);
  const totalOrderedUnits = warehouseStats.reduce((s, w) => s + w.total_ordered_units, 0);
  const totalCoveredUnits = warehouseStats.reduce((s, w) => s + w.covered_units, 0);

  const totalPhysical = warehouseStats.reduce((s, w) => s + w.physical_units, 0);
  const totalReserved = warehouseStats.reduce((s, w) => s + w.reserved_units, 0);
  const totalBuffer = warehouseStats.reduce((s, w) => s + w.safety_buffer_units, 0);
  const totalAtp = warehouseStats.reduce((s, w) => s + w.available_to_promise, 0);

  const avgFulfilmentMeasured =
    verifiedPlans.length > 0
      ? round1(
          verifiedPlans.reduce((s, p) => s + Number(p.completion_hours), 0) / verifiedPlans.length,
        )
      : null;

  const projectedPlanPool =
    measuredPlans.length > 0 ? measuredPlans : representativeProposed;
  const avgFulfilmentProjected =
    projectedPlanPool.length > 0
      ? round1(
          projectedPlanPool.reduce((s, p) => s + Number(p.completion_hours), 0) /
            projectedPlanPool.length,
        )
      : null;

  const activeActions = actions.filter((a) =>
    ["APPROVED", "EXECUTING", "PARTIALLY_EXECUTED", "VERIFIED"].includes(a.plan_status),
  );
  const actionPool =
    activeActions.length > 0
      ? activeActions
      : actions.filter((a) =>
          representativeProposed.some((p) => p.id === a.plan_id),
        );

  const totalActionQty = actionPool.reduce((s, a) => s + Number(a.quantity), 0);
  const avgDeliveryLeadHours =
    totalActionQty > 0
      ? round1(
          actionPool.reduce((s, a) => s + Number(a.eta_hours) * Number(a.quantity), 0) /
            totalActionQty,
        )
      : laneRows.length > 0
        ? round1(
            laneRows.reduce((s, l) => s + Number(l.transit_hours), 0) / laneRows.length,
          )
        : null;

  const measuredProtectedCount = measuredPlans.reduce(
    (s, p) => s + Number(p.orders_protected_count),
    0,
  );
  const measuredCostSum = measuredPlans.reduce((s, p) => s + Number(p.estimated_cost_usd), 0);
  const distCostMeasured =
    measuredProtectedCount > 0 ? round2(measuredCostSum / measuredProtectedCount) : null;

  const projectedProtectedCount = representativeProposed.reduce(
    (s, p) => s + Number(p.orders_protected_count),
    0,
  );
  const projectedCostSum = representativeProposed.reduce(
    (s, p) => s + Number(p.estimated_cost_usd),
    0,
  );
  const distCostProjected =
    projectedProtectedCount > 0 ? round2(projectedCostSum / projectedProtectedCount) : null;

  const transferActions = actionPool.filter((a) => a.action_type === "WAREHOUSE_TRANSFER");
  const expediteActions = actionPool.filter((a) => a.action_type === "ALT_SUPPLIER_PO");
  const totalTransferBoxes = transferActions.reduce((s, a) => s + Number(a.quantity), 0);
  const totalExpediteBoxes = expediteActions.reduce((s, a) => s + Number(a.quantity), 0);
  const totalMovedBoxes = totalTransferBoxes + totalExpediteBoxes;

  const transferSharePct =
    totalMovedBoxes > 0 ? round1((totalTransferBoxes / totalMovedBoxes) * 100) : null;
  const avgTransferCostPerBox =
    totalTransferBoxes > 0
      ? round2(
          transferActions.reduce((s, a) => s + Number(a.cost_usd), 0) / totalTransferBoxes,
        )
      : null;
  const avgExpediteCostPerBox =
    totalExpediteBoxes > 0
      ? round2(
          expediteActions.reduce((s, a) => s + Number(a.cost_usd), 0) / totalExpediteBoxes,
        )
      : null;

  const executedActionsCount = actions.filter((a) => a.status === "EXECUTED").length;
  const failedActionsCount = actions.filter((a) => a.status === "FAILED").length;
  const terminalActionsCount = executedActionsCount + failedActionsCount;
  const actionSuccessRatePct =
    terminalActionsCount > 0 ? round1((executedActionsCount / terminalActionsCount) * 100) : null;

  const verifiedProtectedSet = new Set<string>();
  for (const p of verifiedPlans) {
    for (const num of JSON.parse(String(p.protected_order_numbers ?? "[]")) as string[]) {
      verifiedProtectedSet.add(num);
    }
  }
  const execOrApprovedProtectedSet = new Set<string>();
  for (const p of executingOrApprovedPlans) {
    for (const num of JSON.parse(String(p.protected_order_numbers ?? "[]")) as string[]) {
      execOrApprovedProtectedSet.add(num);
    }
  }
  const proposedProtectedSet = new Set<string>();
  for (const p of representativeProposed) {
    for (const num of JSON.parse(String(p.protected_order_numbers ?? "[]")) as string[]) {
      proposedProtectedSet.add(num);
    }
  }

  // SLA penalties avoided across verified/active plans (or representative proposed plans)
  const penaltyByOrderNumber = new Map<string, number>();
  for (const o of orderRows) {
    penaltyByOrderNumber.set(o.order_number, Number(o.penalty_usd));
  }
  const penaltyProtectedOrders =
    verifiedProtectedSet.size > 0
      ? verifiedProtectedSet
      : execOrApprovedProtectedSet.size > 0
        ? execOrApprovedProtectedSet
        : proposedProtectedSet;
  const slaPenaltiesAvoided =
    penaltyProtectedOrders.size > 0
      ? round2(
          Array.from(penaltyProtectedOrders).reduce(
            (sum, ordNum) => sum + (penaltyByOrderNumber.get(ordNum) ?? 0),
            0,
          ),
        )
      : null;

  return {
    generated_at: new Date().toISOString(),
    summary: {
      total_orders: totalOrders,
      protected_orders: protectedOrders,
      on_track_orders: onTrackOrders,
      delayed_or_at_risk_orders: delayedOrAtRiskOrders,
      overall_fill_rate_pct:
        totalOrderedUnits > 0 ? round1((totalCoveredUnits / totalOrderedUnits) * 100) : null,
      avg_fulfilment_hours_measured: avgFulfilmentMeasured,
      avg_fulfilment_hours_projected: avgFulfilmentProjected,
      avg_delivery_lead_hours: avgDeliveryLeadHours,
      distribution_cost_per_order_measured_usd: distCostMeasured,
      distribution_cost_per_order_projected_usd: distCostProjected,
      warehouse_utilisation_pct:
        totalPhysical > 0 ? round1(((totalReserved + totalBuffer) / totalPhysical) * 100) : 0,
      total_physical_units: totalPhysical,
      total_reserved_units: totalReserved,
      total_safety_buffer_units: totalBuffer,
      total_available_to_promise: totalAtp,
      total_transfer_boxes: totalTransferBoxes,
      total_expedite_boxes: totalExpediteBoxes,
      transfer_share_pct: transferSharePct,
      avg_transfer_cost_per_box_usd: avgTransferCostPerBox,
      avg_expedite_cost_per_box_usd: avgExpediteCostPerBox,
      action_execution_success_rate_pct: actionSuccessRatePct,
      orders_protected_verified: verifiedProtectedSet.size,
      orders_protected_executing_or_approved: execOrApprovedProtectedSet.size,
      orders_protected_projected: proposedProtectedSet.size,
      sla_penalties_avoided_usd: slaPenaltiesAvoided,
    },
    warehouses: warehouseStats,
    lane_benchmarks: laneRows.map((l) => ({
      lane_id: l.id,
      source_warehouse_code: l.source_warehouse_code,
      dest_warehouse_code: l.dest_warehouse_code,
      cost_per_unit_usd: Number(l.cost_per_unit_usd),
      transit_hours: Number(l.transit_hours),
    })),
  };
}

export async function getSupplierReliabilityAnalytics(
  db: DbAdapter,
): Promise<SupplierReliabilityResponse> {
  const suppliers = await db.all<{
    id: string;
    code: string;
    name: string;
    reliability_score: number;
    expedite_lead_hours: number | null;
    expedite_surcharge_usd: number | null;
    expedite_moq: number | null;
    expedite_max_qty: number | null;
  }>("SELECT * FROM suppliers ORDER BY code ASC");

  const pos = await db.all<{
    id: string;
    po_number: string;
    supplier_id: string;
    status: string;
    expected_delivery: string;
    revised_delivery: string | null;
    sku: string | null;
    quantity: number | null;
    warehouse_code: string | null;
  }>(
    `SELECT po.id, po.po_number, po.supplier_id, po.status, po.expected_delivery, po.revised_delivery,
            p.sku, poi.quantity, w.code AS warehouse_code
     FROM purchase_orders po
     LEFT JOIN purchase_order_items poi ON poi.po_id = po.id
     LEFT JOIN products p ON p.id = poi.product_id
     LEFT JOIN warehouses w ON w.id = po.dest_warehouse_id
     ORDER BY po.expected_delivery DESC`,
  );

  const disruptions = await db.all<{
    id: string;
    supplier_id: string | null;
    po_id: string | null;
    delay_days: number | null;
    created_at: string;
  }>("SELECT id, supplier_id, po_id, delay_days, created_at FROM disruption_events");

  const mqttDelays = await db.all<{
    po_number: string;
    delay_days: number;
    event_timestamp: string;
  }>(
    `SELECT po_number, delay_days, event_timestamp
     FROM mqtt_events
     WHERE processing_status = 'PROCESSED' AND (event_type = 'DELAY_ALERT' OR delay_days > 0)`,
  );

  const recoveryActions = await db.all<{
    alt_supplier_id: string | null;
    status: string;
  }>("SELECT alt_supplier_id, status FROM recovery_actions WHERE action_type = 'ALT_SUPPLIER_PO'");

  const delayedPoIds = new Set<string>();
  const poByNumber = new Map(pos.map((p) => [p.po_number, p]));
  for (const po of pos) {
    if (po.revised_delivery && po.revised_delivery > po.expected_delivery) {
      delayedPoIds.add(po.id);
    }
  }
  for (const d of disruptions) {
    if (d.po_id && Number(d.delay_days ?? 0) > 0) {
      delayedPoIds.add(d.po_id);
    }
  }
  for (const m of mqttDelays) {
    const po = poByNumber.get(m.po_number);
    if (po && Number(m.delay_days) > 0) {
      delayedPoIds.add(po.id);
    }
  }

  const supplierItems = suppliers.map((s) => {
    const supPos = pos.filter((p) => p.supplier_id === s.id || p.supplier_id === s.code);
    const totalPos = supPos.length;
    const delayedPos = supPos.filter((p) => delayedPoIds.has(p.id)).length;
    const onTimeRatePct =
      totalPos > 0 ? round1(((totalPos - delayedPos) / totalPos) * 100) : null;

    const supDisruptions = disruptions.filter(
      (d) =>
        (d.supplier_id === s.id || d.supplier_id === s.code) &&
        d.delay_days !== null &&
        Number(d.delay_days) > 0,
    );
    const delayFreq = supDisruptions.length;
    const delayRatePerPoPct =
      totalPos > 0 ? round1((delayFreq / totalPos) * 100) : null;
    const avgDelayDays =
      delayFreq > 0
        ? round1(
            supDisruptions.reduce((sum, d) => sum + Number(d.delay_days ?? 0), 0) / delayFreq,
          )
        : null;

    const supActions = recoveryActions.filter(
      (a) => a.alt_supplier_id === s.id || a.alt_supplier_id === s.code,
    );
    const executed = supActions.filter((a) => a.status === "EXECUTED").length;
    const failed = supActions.filter((a) => a.status === "FAILED").length;

    return {
      code: s.code,
      name: s.name,
      configured_reliability_score: Number(s.reliability_score),
      total_purchase_orders: totalPos,
      delayed_purchase_orders: delayedPos,
      observed_on_time_delivery_rate_pct: onTimeRatePct,
      observed_delay_frequency: delayFreq,
      delay_rate_per_po_pct: delayRatePerPoPct,
      avg_delay_duration_days: avgDelayDays,
      recovery_pos_executed: executed,
      recovery_pos_failed: failed,
      expedite_lead_hours: s.expedite_lead_hours !== null ? Number(s.expedite_lead_hours) : null,
      expedite_surcharge_usd:
        s.expedite_surcharge_usd !== null ? Number(s.expedite_surcharge_usd) : null,
      expedite_moq: s.expedite_moq !== null ? Number(s.expedite_moq) : null,
      expedite_max_qty: s.expedite_max_qty !== null ? Number(s.expedite_max_qty) : null,
      purchase_orders: supPos.map((po) => ({
        po_number: po.po_number,
        sku: po.sku ?? "SKU-A4-WHT",
        quantity: Number(po.quantity ?? 0),
        warehouse_code: po.warehouse_code ?? "WH-SCR",
        status: po.status,
        expected_delivery: po.expected_delivery,
        revised_delivery: po.revised_delivery,
      })),
    };
  });

  // Build observed monthly trend points strictly from real purchase_orders and timestamped disruptions
  // (never synthesized from suppliers.reliability_score).
  const periodMap = new Map<
    string,
    {
      date: string;
      supplier_code: string;
      totalPos: number;
      delayedPos: number;
      delays: number[];
    }
  >();

  const supplierCodeById = new Map(suppliers.map((s) => [s.id, s.code]));

  for (const po of pos) {
    const supCode = supplierCodeById.get(po.supplier_id) ?? po.supplier_id;
    const month = String(po.expected_delivery).slice(0, 7);
    const key = `${month}:${supCode}`;
    const entry = periodMap.get(key) ?? {
      date: month,
      supplier_code: supCode,
      totalPos: 0,
      delayedPos: 0,
      delays: [],
    };
    entry.totalPos += 1;
    if (delayedPoIds.has(po.id)) {
      entry.delayedPos += 1;
    }
    periodMap.set(key, entry);
  }

  for (const d of disruptions) {
    if (!d.supplier_id || d.delay_days === null || Number(d.delay_days) <= 0) continue;
    const supCode = supplierCodeById.get(d.supplier_id) ?? d.supplier_id;
    const po = d.po_id ? pos.find((p) => p.id === d.po_id) : undefined;
    const month = po
      ? String(po.expected_delivery).slice(0, 7)
      : String(d.created_at).slice(0, 7);
    const key = `${month}:${supCode}`;
    const entry = periodMap.get(key) ?? {
      date: month,
      supplier_code: supCode,
      totalPos: 0,
      delayedPos: 0,
      delays: [],
    };
    entry.delays.push(Number(d.delay_days));
    periodMap.set(key, entry);
  }

  const distinctDates = new Set(Array.from(periodMap.values()).map((v) => v.date));
  const trendAvailable = distinctDates.size >= 2;
  const trendPoints = trendAvailable
    ? Array.from(periodMap.values())
        .sort((a, b) => a.date.localeCompare(b.date) || a.supplier_code.localeCompare(b.supplier_code))
        .map((g) => ({
          date: g.date,
          supplier_code: g.supplier_code,
          observed_on_time_rate_pct:
            g.totalPos > 0
              ? round1(((g.totalPos - g.delayedPos) / g.totalPos) * 100)
              : null,
          delay_events: g.delays.length,
          avg_delay_days:
            g.delays.length > 0
              ? round1(g.delays.reduce((s, x) => s + x, 0) / g.delays.length)
              : null,
        }))
    : [];

  const totalObservedPos = pos.length;
  const totalDelayedPos = delayedPoIds.size;
  const totalObservedDelayEvents = supplierItems.reduce(
    (s, i) => s + i.observed_delay_frequency,
    0,
  );
  const allDelayValues = disruptions
    .filter((d) => d.delay_days !== null && Number(d.delay_days) > 0)
    .map((d) => Number(d.delay_days));
  const observedAvgDelayDays =
    allDelayValues.length > 0
      ? round1(allDelayValues.reduce((s, x) => s + x, 0) / allDelayValues.length)
      : null;
  const avgConfiguredReliabilityPct =
    suppliers.length > 0
      ? round1(
          (suppliers.reduce((s, sup) => s + Number(sup.reliability_score), 0) /
            suppliers.length) *
            100,
        )
      : 0;

  return {
    generated_at: new Date().toISOString(),
    summary: {
      total_suppliers: suppliers.length,
      total_observed_pos: totalObservedPos,
      total_observed_delay_events: totalObservedDelayEvents,
      avg_configured_reliability_pct: avgConfiguredReliabilityPct,
      observed_network_on_time_rate_pct:
        totalObservedPos > 0
          ? round1(((totalObservedPos - totalDelayedPos) / totalObservedPos) * 100)
          : null,
      observed_avg_delay_days: observedAvgDelayDays,
      trend_available: trendAvailable,
      data_note: trendAvailable
        ? "Historical trend points reflect observed timestamped delay events in the operational database."
        : "Insufficient multi-period historical delivery records in the database to plot a time-series trend; showing strictly observed PO/disruption counts alongside configured vendor scores without fabricating history.",
    },
    suppliers: supplierItems,
    trend_points: trendPoints,
  };
}

export async function getSdgAlignment(
  db: DbAdapter,
  horizonDays = 28,
): Promise<SdgAlignmentResponse> {
  const restock = await recommendRestock(db, { horizonDays });

  const plans = await db.all<{
    id: string;
    disruption_id: string;
    objective: string;
    orders_protected_count: number;
    status: string;
  }>("SELECT id, disruption_id, objective, orders_protected_count, status FROM recovery_plans");

  const actions = await db.all<{
    plan_id: string;
    action_type: string;
    quantity: number;
    status: string;
    plan_status: string;
  }>(
    `SELECT ra.plan_id, ra.action_type, ra.quantity, ra.status, rp.status AS plan_status
     FROM recovery_actions ra
     JOIN recovery_plans rp ON rp.id = ra.plan_id`,
  );

  const confirmedDisruptions = await db.get<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM disruption_events WHERE confirmed_by IS NOT NULL",
  );

  const invRows = await db.all<{
    safety_buffer_qty: number;
    last_verified_at: string;
    stock_source: string;
    is_stale: number;
  }>("SELECT safety_buffer_qty, last_verified_at, stock_source, is_stale FROM inventory");

  const verifiedPlans = plans.filter((p) => p.status === "VERIFIED");
  const executedActions = actions.filter((a) => a.status === "EXECUTED");
  const failedActions = actions.filter((a) => a.status === "FAILED");
  const terminalActions = executedActions.length + failedActions.length;

  const ordersProtectedVerified = verifiedPlans.reduce(
    (s, p) => s + Number(p.orders_protected_count),
    0,
  );
  const boxesRecoveredExecuted = executedActions.reduce((s, a) => s + Number(a.quantity), 0);

  const freshRowsCount = invRows.filter((r) => !computeInventoryStale(r)).length;
  const totalBufferUnits = invRows.reduce((s, r) => s + Number(r.safety_buffer_qty), 0);

  const proposedPlans = plans.filter((p) => ["PROPOSED", "PENDING_OVERRIDE"].includes(p.status));
  const bestProposedByDisruption = new Map<string, (typeof plans)[number]>();
  for (const p of proposedPlans) {
    const existing = bestProposedByDisruption.get(p.disruption_id);
    if (!existing || p.objective === "CUSTOMER_PROTECTION") {
      bestProposedByDisruption.set(p.disruption_id, p);
    }
  }
  const activePlansForCo2 =
    verifiedPlans.length > 0
      ? verifiedPlans
      : plans.some((p) => ["APPROVED", "EXECUTING", "PARTIALLY_EXECUTED"].includes(p.status))
        ? plans.filter((p) => ["APPROVED", "EXECUTING", "PARTIALLY_EXECUTED"].includes(p.status))
        : Array.from(bestProposedByDisruption.values());

  const activePlanIds = new Set(activePlansForCo2.map((p) => p.id));
  const planActionsForCo2 = actions.filter((a) => activePlanIds.has(a.plan_id));

  const executedTransferBoxes = executedActions
    .filter((a) => a.action_type === "WAREHOUSE_TRANSFER")
    .reduce((s, a) => s + Number(a.quantity), 0);
  const executedExpediteBoxes = executedActions
    .filter((a) => a.action_type === "ALT_SUPPLIER_PO")
    .reduce((s, a) => s + Number(a.quantity), 0);
  const totalExecutedBoxes = executedTransferBoxes + executedExpediteBoxes;

  const planTransferBoxes = planActionsForCo2
    .filter((a) => a.action_type === "WAREHOUSE_TRANSFER")
    .reduce((s, a) => s + Number(a.quantity), 0);
  const planExpediteBoxes = planActionsForCo2
    .filter((a) => a.action_type === "ALT_SUPPLIER_PO")
    .reduce((s, a) => s + Number(a.quantity), 0);
  const planTotalBoxes = planTransferBoxes + planExpediteBoxes;

  const recoveryPlanCo2Kg = round2(
    planTransferBoxes * CO2_KG_PER_UNIT.INTER_WAREHOUSE_TRANSFER +
      planExpediteBoxes * CO2_KG_PER_UNIT.EXPEDITE_SUPPLIER,
  );
  const naiveHotshotCo2Kg = round2(planTotalBoxes * CO2_KG_PER_UNIT.EXPEDITE_SUPPLIER);
  const estimatedCo2AvoidedKg = round2(Math.max(0, naiveHotshotCo2Kg - recoveryPlanCo2Kg));

  return {
    generated_at: new Date().toISOString(),
    sdg_9: {
      title: "Industry, Innovation & Infrastructure",
      measured_outcomes: {
        verified_recovery_plans_count: verifiedPlans.length,
        executed_actions_count: executedActions.length,
        failed_actions_count: failedActions.length,
        action_success_rate_pct:
          terminalActions > 0 ? round1((executedActions.length / terminalActions) * 100) : null,
        human_confirmed_disruptions_count: Number(confirmedDisruptions?.cnt ?? 0),
        api_integrable: true,
        openapi_spec_path: "/openapi.json",
      },
      estimates: {
        active_proposed_plans_count: proposedPlans.length,
        advisory_restock_recommendations_count: restock.recommendations.length,
      },
    },
    sdg_12: {
      title: "Responsible Consumption & Production",
      measured_outcomes: {
        orders_protected_verified_count: ordersProtectedVerified,
        boxes_recovered_executed: boxesRecoveredExecuted,
        fresh_inventory_rows_count: freshRowsCount,
        total_inventory_rows_count: invRows.length,
        inventory_freshness_pct:
          invRows.length > 0 ? round1((freshRowsCount / invRows.length) * 100) : 0,
        total_safety_buffer_units: totalBufferUnits,
      },
      estimates: {
        restock_waste_avoided_units_estimate: restock.summary.estimated_waste_avoided_units,
        proposed_plan_shortfall_covered_units: planTotalBoxes,
        methodology_note:
          "Waste avoided is estimated from right-sized shortfall coverage vs. unbuffered emergency over-ordering.",
      },
    },
    sdg_13: {
      title: "Climate Action — Logistics Emissions Efficiency",
      measured_outcomes: {
        executed_transfer_boxes: executedTransferBoxes,
        executed_expedite_boxes: executedExpediteBoxes,
        executed_transfer_share_pct:
          totalExecutedBoxes > 0
            ? round1((executedTransferBoxes / totalExecutedBoxes) * 100)
            : null,
      },
      estimates: {
        restock_estimated_co2_kg: restock.summary.estimated_co2_kg,
        restock_lowest_co2_options_count: restock.recommendations.filter((r) => r.lowest_co2_option)
          .length,
        recovery_plan_estimated_co2_kg: recoveryPlanCo2Kg,
        naive_hotshot_baseline_co2_kg: naiveHotshotCo2Kg,
        estimated_co2_avoided_kg: estimatedCo2AvoidedKg,
        methodology_note:
          "Comparative emission estimates using 0.08 kg CO2/box (inter-warehouse transfer), 0.12 kg CO2/box (standard reorder), and 0.35 kg CO2/box (expedite freight) — not audited LCA measurements.",
      },
    },
  };
}
