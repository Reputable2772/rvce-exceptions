import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DbAdapter } from "../db/client.js";
import { ApiError } from "../schemas/common.js";

const CreateSupplierBodySchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2).max(120),
  location: z.string().min(2).max(120).optional(),
  reliability_score: z.number().min(0.05).max(1),
  expedite_lead_hours: z.number().int().min(1).max(240).nullable().optional(),
  expedite_surcharge_usd: z.number().min(0).max(500).nullable().optional(),
  expedite_moq: z.number().int().min(1).nullable().optional(),
  expedite_max_qty: z.number().int().min(1).nullable().optional(),
});

const CreateProductBodySchema = z.object({
  sku: z.string().min(2).max(40),
  name: z.string().min(2).max(120),
  unit: z.string().min(1).max(24).default("boxes"),
  unit_cost_usd: z.number().positive(),
  warehouse_code: z.string().min(1).default("WH-SCR"),
  initial_physical_qty: z.number().int().min(0).default(100),
  safety_buffer_qty: z.number().int().min(0).default(10),
});

const CreateOrderBodySchema = z.object({
  order_number: z.string().min(2).max(40),
  customer_name: z.string().min(2).max(120),
  delivery_location: z.string().min(2).max(120).optional(),
  warehouse_code: z.string().min(1).default("WH-SCR"),
  sku: z.string().min(1),
  quantity: z.number().int().min(1),
  delivery_deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  priority: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]).default("HIGH"),
  penalty_usd: z.number().min(0).default(500),
});

const CreatePurchaseOrderBodySchema = z.object({
  po_number: z.string().min(2).max(40),
  sku: z.string().min(1),
  quantity: z.number().int().min(1),
  warehouse_code: z.string().min(1).default("WH-SCR"),
  expected_delivery: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["OPEN", "IN_TRANSIT", "DELAYED", "DELIVERED"]).optional(),
  create_shipment: z.boolean().default(true),
  shipment_code: z.string().min(2).max(40).optional(),
  carrier: z.string().min(2).max(80).default("Dunder Freight"),
});

const CreateCustomerBodySchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2).max(120),
  location: z.string().min(2).max(120).default("Scranton, PA"),
  priority_tier: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]).default("HIGH"),
});

const CreateCustomerShipmentBodySchema = z.object({
  shipment_code: z.string().min(2).max(40).optional(),
  carrier: z.string().min(2).max(80).default("Dunder Local Courier"),
  expected_arrival: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.enum(["DISPATCHED", "IN_TRANSIT", "DELAYED", "ARRIVED"]).default("IN_TRANSIT"),
});

const PRIORITY_WEIGHTS: Record<string, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export function registerCatalogRoutes(app: FastifyInstance, db: DbAdapter): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/v1/products",
    {
      schema: {
        tags: ["catalog"],
        summary: "List all catalog products",
      },
    },
    async () => {
      const products = await db.all<{
        id: string;
        sku: string;
        name: string;
        unit: string;
        unit_cost_usd: number;
      }>("SELECT id, sku, name, unit, unit_cost_usd FROM products ORDER BY sku ASC");
      return { products };
    },
  );

  r.post(
    "/api/v1/suppliers",
    {
      schema: {
        tags: ["catalog"],
        summary: "Create a new supplier",
        body: CreateSupplierBodySchema,
      },
    },
    async (request, reply) => {
      const b = request.body;
      const code = b.code.trim().toUpperCase();
      const existing = await db.get<{ id: string }>("SELECT id FROM suppliers WHERE code = ?", [
        code,
      ]);
      if (existing) {
        throw new ApiError(409, "VALIDATION_ERROR", `Supplier ${code} already exists.`);
      }
      const id = `sup_${randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx.run(
          `INSERT INTO suppliers (id, code, name, location, reliability_score, expedite_lead_hours, expedite_surcharge_usd, expedite_moq, expedite_max_qty)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            code,
            b.name.trim(),
            b.location?.trim() || null,
            b.reliability_score,
            b.expedite_lead_hours ?? null,
            b.expedite_surcharge_usd ?? null,
            b.expedite_moq ?? null,
            b.expedite_max_qty ?? null,
          ],
        );
        await tx.run(
          `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `aud_${randomUUID().slice(0, 10)}`,
            "Michael Scott (Ops)",
            "SUPPLIER",
            code,
            "SUPPLIER_CREATED",
            null,
            JSON.stringify({ code, name: b.name.trim(), reliability_score: b.reliability_score }),
            nowIso,
          ],
        );
      });

      return reply.code(201).send({ id, code, name: b.name.trim() });
    },
  );

  r.post(
    "/api/v1/products",
    {
      schema: {
        tags: ["catalog"],
        summary: "Create a new product and initialize warehouse inventory",
        body: CreateProductBodySchema,
      },
    },
    async (request, reply) => {
      const b = request.body;
      const sku = b.sku.trim().toUpperCase();
      const existing = await db.get<{ id: string }>("SELECT id FROM products WHERE sku = ?", [sku]);
      if (existing) {
        throw new ApiError(409, "VALIDATION_ERROR", `Product SKU ${sku} already exists.`);
      }
      const warehouse = await db.get<{ id: string }>("SELECT id FROM warehouses WHERE code = ?", [
        b.warehouse_code,
      ]);
      if (!warehouse) {
        throw new ApiError(404, "NOT_FOUND", `Warehouse ${b.warehouse_code} not found.`);
      }

      const id = `prd_${randomUUID().slice(0, 8)}`;
      const invId = `inv_${randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx.run(
          "INSERT INTO products (id, sku, name, unit, unit_cost_usd) VALUES (?, ?, ?, ?, ?)",
          [id, sku, b.name.trim(), b.unit.trim(), b.unit_cost_usd],
        );
        await tx.run(
          `INSERT INTO inventory (id, warehouse_id, product_id, physical_quantity, reserved_quantity, safety_buffer_qty, last_verified_at, stock_source, is_stale)
           VALUES (?, ?, ?, ?, 0, ?, ?, 'ERP_SYNC', 0)`,
          [invId, warehouse.id, id, b.initial_physical_qty, b.safety_buffer_qty, nowIso],
        );
        await tx.run(
          `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `aud_${randomUUID().slice(0, 10)}`,
            "Michael Scott (Ops)",
            "PRODUCT",
            sku,
            "PRODUCT_CREATED",
            null,
            JSON.stringify({ sku, name: b.name.trim(), unit_cost_usd: b.unit_cost_usd }),
            nowIso,
          ],
        );
      });

      return reply.code(201).send({ id, sku, name: b.name.trim() });
    },
  );

  r.post(
    "/api/v1/orders",
    {
      schema: {
        tags: ["catalog"],
        summary: "Create a new customer fulfillment order",
        body: CreateOrderBodySchema,
      },
    },
    async (request, reply) => {
      const b = request.body;
      const orderNumber = b.order_number.trim().toUpperCase();
      const existing = await db.get<{ id: string }>(
        "SELECT id FROM customer_orders WHERE order_number = ?",
        [orderNumber],
      );
      if (existing) {
        throw new ApiError(409, "VALIDATION_ERROR", `Order ${orderNumber} already exists.`);
      }

      const warehouse = await db.get<{ id: string }>("SELECT id FROM warehouses WHERE code = ?", [
        b.warehouse_code,
      ]);
      if (!warehouse) {
        throw new ApiError(404, "NOT_FOUND", `Warehouse ${b.warehouse_code} not found.`);
      }

      const product = await db.get<{ id: string }>("SELECT id FROM products WHERE sku = ?", [
        b.sku.trim().toUpperCase(),
      ]);
      if (!product) {
        throw new ApiError(404, "NOT_FOUND", `Product SKU ${b.sku} not found.`);
      }

      const orderId = `ord_${randomUUID().slice(0, 8)}`;
      const itemId = `coi_${randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();

      const custLoc =
        b.delivery_location?.trim() ||
        (
          await db.get<{ location: string }>(
            "SELECT location FROM customers WHERE LOWER(name) = LOWER(?)",
            [b.customer_name.trim()],
          )
        )?.location ||
        null;

      await db.transaction(async (tx) => {
        await tx.run(
          `INSERT INTO customer_orders (id, order_number, customer_name, delivery_location, warehouse_id, delivery_deadline, priority, priority_weight, penalty_usd, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
          [
            orderId,
            orderNumber,
            b.customer_name.trim(),
            custLoc,
            warehouse.id,
            b.delivery_deadline,
            b.priority,
            PRIORITY_WEIGHTS[b.priority] ?? 2,
            b.penalty_usd,
          ],
        );
        await tx.run(
          `INSERT INTO customer_order_items (id, order_id, product_id, quantity, allocated_qty)
           VALUES (?, ?, ?, ?, 0)`,
          [itemId, orderId, product.id, b.quantity],
        );
        await tx.run(
          `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `aud_${randomUUID().slice(0, 10)}`,
            "Michael Scott (Ops)",
            "CUSTOMER_ORDER",
            orderNumber,
            "ORDER_CREATED",
            null,
            JSON.stringify({
              order_number: orderNumber,
              customer_name: b.customer_name.trim(),
              sku: b.sku.trim().toUpperCase(),
              quantity: b.quantity,
            }),
            nowIso,
          ],
        );
      });

      return reply.code(201).send({ id: orderId, order_number: orderNumber, status: "OPEN" });
    },
  );

  r.post(
    "/api/v1/orders/:orderNumber/fulfill",
    {
      schema: {
        tags: ["catalog"],
        summary: "Fulfill a customer order against warehouse ATP",
        params: z.object({ orderNumber: z.string().min(1) }),
      },
    },
    async (request) => {
      const orderNumber = request.params.orderNumber.trim().toUpperCase();
      const nowIso = new Date().toISOString();

      return db.transaction(async (tx) => {
        const order = await tx.get<{
          id: string;
          order_number: string;
          warehouse_id: string;
          status: string;
        }>("SELECT id, order_number, warehouse_id, status FROM customer_orders WHERE order_number = ?", [
          orderNumber,
        ]);
        if (!order) {
          throw new ApiError(404, "NOT_FOUND", `Order ${orderNumber} not found.`);
        }

        const item = await tx.get<{
          id: string;
          product_id: string;
          quantity: number;
          allocated_qty: number;
        }>(
          "SELECT id, product_id, quantity, allocated_qty FROM customer_order_items WHERE order_id = ?",
          [order.id],
        );
        if (!item) {
          throw new ApiError(404, "NOT_FOUND", `No line items found for ${orderNumber}.`);
        }

        const remainingQty = Math.max(0, Number(item.quantity) - Number(item.allocated_qty));
        if (order.status === "FULFILLED" || remainingQty === 0) {
          return {
            order_number: order.order_number,
            status: "FULFILLED",
            allocated_qty: Number(item.quantity),
            fulfilled_at: nowIso,
          };
        }

        const inv = await tx.get<{
          id: string;
          physical_quantity: number;
          reserved_quantity: number;
          safety_buffer_qty: number;
        }>(
          `SELECT id, physical_quantity, reserved_quantity, safety_buffer_qty
           FROM inventory WHERE warehouse_id = ? AND product_id = ?`,
          [order.warehouse_id, item.product_id],
        );
        const physical = Number(inv?.physical_quantity ?? 0);
        const reserved = Number(inv?.reserved_quantity ?? 0);
        const buffer = Number(inv?.safety_buffer_qty ?? 0);
        const atp = Math.max(0, physical - reserved - buffer);

        if (atp < remainingQty || !inv) {
          throw new ApiError(
            409,
            "VALIDATION_ERROR",
            `Insufficient ATP to fulfill ${orderNumber}: need ${remainingQty} boxes, available ATP is ${atp} boxes.`,
          );
        }

        await tx.run(
          "UPDATE inventory SET physical_quantity = physical_quantity - ?, last_verified_at = ? WHERE id = ?",
          [remainingQty, nowIso, inv.id],
        );
        await tx.run(
          "UPDATE customer_order_items SET allocated_qty = quantity WHERE id = ?",
          [item.id],
        );
        await tx.run("UPDATE customer_orders SET status = 'FULFILLED' WHERE id = ?", [order.id]);
        await tx.run(
          `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `aud_${randomUUID().slice(0, 10)}`,
            "Michael Scott (Ops)",
            "CUSTOMER_ORDER",
            order.order_number,
            "ORDER_FULFILLED",
            JSON.stringify({ status: order.status, allocated_qty: Number(item.allocated_qty) }),
            JSON.stringify({ status: "FULFILLED", allocated_qty: Number(item.quantity) }),
            nowIso,
          ],
        );

        return {
          order_number: order.order_number,
          status: "FULFILLED",
          allocated_qty: Number(item.quantity),
          fulfilled_at: nowIso,
        };
      });
    },
  );

  r.post(
    "/api/v1/suppliers/:code/purchase-orders",
    {
      schema: {
        tags: ["catalog"],
        summary: "Create a purchase order for a supplier and optionally dispatch a live shipment",
        params: z.object({ code: z.string().min(1) }),
        body: CreatePurchaseOrderBodySchema,
      },
    },
    async (request, reply) => {
      const supplierCode = request.params.code.trim().toUpperCase();
      const b = request.body;
      const poNumber = b.po_number.trim().toUpperCase();
      const sku = b.sku.trim().toUpperCase();
      const warehouseCode = b.warehouse_code.trim().toUpperCase();

      const supplier = await db.get<{ id: string; code: string; name: string }>(
        "SELECT id, code, name FROM suppliers WHERE code = ?",
        [supplierCode],
      );
      if (!supplier) {
        throw new ApiError(404, "NOT_FOUND", `Supplier ${supplierCode} not found.`);
      }

      const existingPo = await db.get<{ id: string }>(
        "SELECT id FROM purchase_orders WHERE po_number = ?",
        [poNumber],
      );
      if (existingPo) {
        throw new ApiError(409, "VALIDATION_ERROR", `Purchase order ${poNumber} already exists.`);
      }

      const product = await db.get<{ id: string; sku: string }>(
        "SELECT id, sku FROM products WHERE sku = ?",
        [sku],
      );
      if (!product) {
        throw new ApiError(404, "NOT_FOUND", `Product SKU ${sku} not found.`);
      }

      const warehouse = await db.get<{ id: string; code: string }>(
        "SELECT id, code FROM warehouses WHERE code = ?",
        [warehouseCode],
      );
      if (!warehouse) {
        throw new ApiError(404, "NOT_FOUND", `Warehouse ${warehouseCode} not found.`);
      }

      const poStatus = b.status ?? (b.create_shipment ? "IN_TRANSIT" : "OPEN");
      const shipmentCode = b.create_shipment
        ? (b.shipment_code?.trim().toUpperCase() || `SHP-${randomUUID().slice(0, 6).toUpperCase()}`)
        : null;

      if (shipmentCode) {
        const existingShp = await db.get<{ id: string }>(
          "SELECT id FROM shipments WHERE shipment_code = ?",
          [shipmentCode],
        );
        if (existingShp) {
          throw new ApiError(409, "VALIDATION_ERROR", `Shipment ${shipmentCode} already exists.`);
        }
      }

      const poId = `po_${randomUUID().slice(0, 8)}`;
      const itemId = `poi_${randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx.run(
          `INSERT INTO purchase_orders (id, po_number, supplier_id, dest_warehouse_id, status, expected_delivery, revised_delivery)
           VALUES (?, ?, ?, ?, ?, ?, NULL)`,
          [poId, poNumber, supplier.id, warehouse.id, poStatus, b.expected_delivery],
        );
        await tx.run(
          `INSERT INTO purchase_order_items (id, po_id, product_id, quantity) VALUES (?, ?, ?, ?)`,
          [itemId, poId, product.id, b.quantity],
        );

        if (shipmentCode) {
          const shpId = `shp_${randomUUID().slice(0, 8)}`;
          const shpStatus = poStatus === "DELIVERED" ? "ARRIVED" : poStatus === "DELAYED" ? "DELAYED" : "IN_TRANSIT";
          await tx.run(
            `INSERT INTO shipments (id, shipment_code, po_id, carrier, status, last_event_at, expected_arrival, buffered_offline)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
            [shpId, shipmentCode, poId, b.carrier.trim(), shpStatus, nowIso, b.expected_delivery],
          );
          await tx.run(
            `INSERT INTO mqtt_events (id, event_id, topic, shipment_code, po_number, event_type, event_source, event_timestamp, delay_days, buffered_offline, processing_status, reason, received_at)
             VALUES (?, ?, ?, ?, ?, 'DISPATCHED', 'SIMULATED_MQTT', ?, 0, 0, 'PROCESSED', ?, ?)`,
            [
              `mqt_${randomUUID().slice(0, 8)}`,
              `evt_${randomUUID().slice(0, 10)}`,
              `logistics/shipments/${shipmentCode}`,
              shipmentCode,
              poNumber,
              nowIso,
              `Inbound dispatch from ${supplier.name} (${supplier.code})`,
              nowIso,
            ],
          );
        }

        await tx.run(
          `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `aud_${randomUUID().slice(0, 10)}`,
            "Michael Scott (Ops)",
            "PURCHASE_ORDER",
            poNumber,
            "PO_CREATED",
            null,
            JSON.stringify({
              supplier_code: supplier.code,
              sku: product.sku,
              quantity: b.quantity,
              warehouse_code: warehouse.code,
              shipment_code: shipmentCode,
            }),
            nowIso,
          ],
        );
      });

      return reply.code(201).send({
        id: poId,
        po_number: poNumber,
        supplier_code: supplier.code,
        sku: product.sku,
        quantity: b.quantity,
        warehouse_code: warehouse.code,
        expected_delivery: b.expected_delivery,
        status: poStatus,
        shipment_code: shipmentCode,
      });
    },
  );

  r.get(
    "/api/v1/customers",
    {
      schema: {
        tags: ["catalog"],
        summary: "List registered customers (plus any existing order customers)",
      },
    },
    async () => {
      const rows = await db.all<{
        id: string;
        code: string;
        name: string;
        location: string;
        priority_tier: string;
      }>("SELECT id, code, name, location, priority_tier FROM customers ORDER BY name ASC");
      const knownNames = new Set(rows.map((c) => c.name.toLowerCase()));
      const orderCustomers = await db.all<{ customer_name: string; priority: string }>(
        "SELECT DISTINCT customer_name, priority FROM customer_orders ORDER BY customer_name ASC",
      );
      let idx = 1;
      for (const oc of orderCustomers) {
        if (!knownNames.has(oc.customer_name.toLowerCase())) {
          knownNames.add(oc.customer_name.toLowerCase());
          rows.push({
            id: `cust_auto_${idx}`,
            code: `CUST-${String(idx).padStart(2, "0")}`,
            name: oc.customer_name,
            location: "Northeast US",
            priority_tier: oc.priority || "HIGH",
          });
          idx += 1;
        }
      }
      return { customers: rows };
    },
  );

  r.post(
    "/api/v1/customers",
    {
      schema: {
        tags: ["catalog"],
        summary: "Register a new customer",
        body: CreateCustomerBodySchema,
      },
    },
    async (request, reply) => {
      const b = request.body;
      const code = b.code.trim().toUpperCase();
      const existing = await db.get<{ id: string }>("SELECT id FROM customers WHERE code = ?", [
        code,
      ]);
      if (existing) {
        throw new ApiError(409, "VALIDATION_ERROR", `Customer ${code} already exists.`);
      }
      const id = `cust_${randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      await db.transaction(async (tx) => {
        await tx.run(
          "INSERT INTO customers (id, code, name, location, priority_tier) VALUES (?, ?, ?, ?, ?)",
          [id, code, b.name.trim(), b.location.trim(), b.priority_tier],
        );
        await tx.run(
          `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `aud_${randomUUID().slice(0, 10)}`,
            "Michael Scott (Ops)",
            "CUSTOMER",
            code,
            "CUSTOMER_CREATED",
            null,
            JSON.stringify({ code, name: b.name.trim(), location: b.location.trim(), priority_tier: b.priority_tier }),
            nowIso,
          ],
        );
      });
      return reply.code(201).send({
        id,
        code,
        name: b.name.trim(),
        location: b.location.trim(),
        priority_tier: b.priority_tier,
      });
    },
  );

  r.post(
    "/api/v1/orders/:orderNumber/shipments",
    {
      schema: {
        tags: ["catalog"],
        summary: "Dispatch an outbound shipment to a customer for an existing order",
        params: z.object({ orderNumber: z.string().min(1) }),
        body: CreateCustomerShipmentBodySchema,
      },
    },
    async (request, reply) => {
      const orderNumber = request.params.orderNumber.trim().toUpperCase();
      const b = request.body;
      const order = await db.get<{
        id: string;
        order_number: string;
        customer_name: string;
        delivery_deadline: string;
        warehouse_code: string;
      }>(
        `SELECT co.id, co.order_number, co.customer_name, co.delivery_deadline, w.code AS warehouse_code
         FROM customer_orders co
         JOIN warehouses w ON w.id = co.warehouse_id
         WHERE co.order_number = ?`,
        [orderNumber],
      );
      if (!order) {
        throw new ApiError(404, "NOT_FOUND", `Customer order ${orderNumber} not found.`);
      }

      const shipmentCode =
        b.shipment_code?.trim().toUpperCase() || `CSHP-${randomUUID().slice(0, 6).toUpperCase()}`;
      const existingIn = await db.get<{ id: string }>(
        "SELECT id FROM shipments WHERE shipment_code = ?",
        [shipmentCode],
      );
      const existingOut = await db.get<{ id: string }>(
        "SELECT id FROM customer_shipments WHERE shipment_code = ?",
        [shipmentCode],
      );
      if (existingIn || existingOut) {
        throw new ApiError(409, "VALIDATION_ERROR", `Shipment ${shipmentCode} already exists.`);
      }

      const id = `cshp_${randomUUID().slice(0, 8)}`;
      const expectedArrival = b.expected_arrival ?? order.delivery_deadline;
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx.run(
          `INSERT INTO customer_shipments (id, shipment_code, order_id, carrier, status, last_event_at, expected_arrival)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [id, shipmentCode, order.id, b.carrier.trim(), b.status, nowIso, expectedArrival],
        );
        await tx.run(
          `INSERT INTO mqtt_events (id, event_id, topic, shipment_code, po_number, event_type, event_source, event_timestamp, delay_days, buffered_offline, processing_status, reason, received_at)
           VALUES (?, ?, ?, ?, ?, 'DISPATCHED', 'SIMULATED_MQTT', ?, 0, 0, 'PROCESSED', ?, ?)`,
          [
            `mqt_${randomUUID().slice(0, 8)}`,
            `evt_${randomUUID().slice(0, 10)}`,
            `logistics/shipments/${shipmentCode}`,
            shipmentCode,
            order.order_number,
            nowIso,
            `Outbound dispatch from ${order.warehouse_code} to ${order.customer_name}`,
            nowIso,
          ],
        );
        await tx.run(
          `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `aud_${randomUUID().slice(0, 10)}`,
            "Michael Scott (Ops)",
            "CUSTOMER_SHIPMENT",
            shipmentCode,
            "CUSTOMER_SHIPMENT_DISPATCHED",
            null,
            JSON.stringify({
              order_number: order.order_number,
              customer_name: order.customer_name,
              carrier: b.carrier.trim(),
              expected_arrival: expectedArrival,
            }),
            nowIso,
          ],
        );
      });

      return reply.code(201).send({
        id,
        shipment_code: shipmentCode,
        order_number: order.order_number,
        customer_name: order.customer_name,
        carrier: b.carrier.trim(),
        status: b.status,
        expected_arrival: expectedArrival,
      });
    },
  );
}
