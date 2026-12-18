import { GoogleGenAI, Type } from "@google/genai";
import { extractText } from "unpdf";
import type { DbAdapter } from "../db/client.js";
import { ApiError } from "../schemas/common.js";

export interface RawExtractedFields {
  supplier_hint: string | null;
  po_number: string | null;
  sku: string | null;
  affected_qty: number | null;
  original_delivery: string | null;
  revised_delivery: string | null;
  delay_days: number | null;
  reason: string | null;
  field_confidences: Record<string, number>;
}

export interface ValidatedExtractionResult {
  extraction_mode: "LLM" | "REGEX_FALLBACK";
  raw_payload: string;
  supplier_id: string | null;
  supplier_code: string | null;
  supplier_name: string | null;
  po_id: string | null;
  po_number: string | null;
  product_id: string | null;
  sku: string | null;
  warehouse_code: string | null;
  affected_qty: number | null;
  original_delivery: string | null;
  revised_delivery: string | null;
  delay_days: number | null;
  reason: string | null;
  requires_confirmation: boolean;
  field_confidences: Record<string, number>;
  validation_errors: string[];
  status: "ANALYZED" | "NEEDS_CONFIRMATION";
}

function isDemoMode(): boolean {
  const raw = (process.env.DEMO_MODE ?? "false").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function diffDaysIso(fromDate: string, toDate: string): number {
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export async function extractPdfText(pdfBuffer: Uint8Array): Promise<string> {
  try {
    const result = await extractText(pdfBuffer, { mergePages: true });
    const cleaned = result.text.trim();
    if (!cleaned) {
      throw new ApiError(
        422,
        "EXTRACTION_FAILED",
        "PDF contains no selectable text (scanned image OCR is out of scope).",
      );
    }
    return cleaned;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    throw new ApiError(422, "EXTRACTION_FAILED", "Failed to parse PDF document.", {
      cause: err instanceof Error ? err.message : String(err),
    });
  }
}

export function extractDeterministic(rawText: string): RawExtractedFields {
  const poMatch = rawText.match(/\b(PO-\d{4}-\d{3,5})\b/i);
  const skuMatch = rawText.match(/\b(SKU-[A-Z0-9]+-[A-Z0-9]+)\b/i);
  const qtyMatch = rawText.match(/(\d[\d,]*)\s*(?:boxes|cases|units|cartons)\b/i);
  const dates = [...rawText.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((m) => m[1]);
  const delayMatch = rawText.match(/\b(\d{1,2})\s*days?\s*(?:late|delay(?:ed)?)\b/i);
  const supCodeMatch = rawText.match(/\b(SUP-\d{2})\b/i);

  let supplierHint: string | null = supCodeMatch?.[1]?.toUpperCase() ?? null;
  if (!supplierHint) {
    const knownNames = [
      "Hammermill Millworks",
      "Georgia-Pacific Direct",
      "Boise Cascade Paper",
      "Mohawk Fine Papers",
      "Domtar Bulk",
    ];
    const normalized = rawText.toLowerCase().replace(/[-_]/g, " ");
    for (const name of knownNames) {
      if (normalized.includes(name.toLowerCase().replace(/[-_]/g, " "))) {
        supplierHint = name;
        break;
      }
    }
  }

  let originalDelivery = dates[0] ?? null;
  let revisedDelivery = dates[1] ?? null;
  let delayDays = delayMatch ? Number(delayMatch[1]) : null;

  if (originalDelivery && revisedDelivery && delayDays === null) {
    delayDays = diffDaysIso(originalDelivery, revisedDelivery);
  } else if (originalDelivery && !revisedDelivery && delayDays !== null) {
    revisedDelivery = addDaysIso(originalDelivery, delayDays);
  }

  const reasonMatch = rawText.match(/due to\s+([^,.\n]+)/i);
  const affectedQty = qtyMatch ? Number(qtyMatch[1].replace(/,/g, "")) : null;

  return {
    supplier_hint: supplierHint,
    po_number: poMatch ? poMatch[1].toUpperCase() : null,
    sku: skuMatch ? skuMatch[1].toUpperCase() : null,
    affected_qty: affectedQty && Number.isFinite(affectedQty) ? affectedQty : null,
    original_delivery: originalDelivery,
    revised_delivery: revisedDelivery,
    delay_days: delayDays,
    reason: reasonMatch ? reasonMatch[1].trim() : null,
    field_confidences: {
      supplier_id: supplierHint ? 0.98 : 0.25,
      po_number: poMatch ? 0.99 : 0.2,
      sku: skuMatch ? 0.98 : 0.2,
      affected_qty: affectedQty ? 0.97 : 0.2,
      original_delivery: originalDelivery ? 0.96 : 0.2,
      revised_delivery: revisedDelivery ? 0.96 : 0.2,
    },
  };
}

async function callGeminiWithRetry(
  rawText: string,
  apiKey: string,
  model: string,
): Promise<RawExtractedFields> {
  const ai = new GoogleGenAI({ apiKey });
  const prompt =
    "Extract structured supply-chain delay fields from this supplier notice. " +
    "If any field is missing or ambiguous, set it to null and assign a low confidence (< 0.6).\n\n" +
    rawText;

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          abortSignal: controller.signal,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              supplier_hint: { type: Type.STRING, nullable: true },
              po_number: { type: Type.STRING, nullable: true },
              sku: { type: Type.STRING, nullable: true },
              affected_qty: { type: Type.INTEGER, nullable: true },
              original_delivery: { type: Type.STRING, nullable: true },
              revised_delivery: { type: Type.STRING, nullable: true },
              delay_days: { type: Type.INTEGER, nullable: true },
              reason: { type: Type.STRING, nullable: true },
              confidence: { type: Type.NUMBER, nullable: true },
            },
          },
        },
      });
      const parsed = JSON.parse(response.text ?? "{}") as Record<string, unknown>;
      const baseConf = typeof parsed.confidence === "number" ? parsed.confidence : 0.9;
      return {
        supplier_hint: typeof parsed.supplier_hint === "string" ? parsed.supplier_hint : null,
        po_number: typeof parsed.po_number === "string" ? parsed.po_number.toUpperCase() : null,
        sku: typeof parsed.sku === "string" ? parsed.sku.toUpperCase() : null,
        affected_qty: typeof parsed.affected_qty === "number" ? parsed.affected_qty : null,
        original_delivery:
          typeof parsed.original_delivery === "string" ? parsed.original_delivery : null,
        revised_delivery:
          typeof parsed.revised_delivery === "string" ? parsed.revised_delivery : null,
        delay_days: typeof parsed.delay_days === "number" ? parsed.delay_days : null,
        reason: typeof parsed.reason === "string" ? parsed.reason : null,
        field_confidences: {
          supplier_id: parsed.supplier_hint ? baseConf : 0.25,
          po_number: parsed.po_number ? baseConf : 0.2,
          sku: parsed.sku ? baseConf : 0.2,
          affected_qty: parsed.affected_qty ? baseConf : 0.2,
          original_delivery: parsed.original_delivery ? baseConf : 0.2,
          revised_delivery: parsed.revised_delivery ? baseConf : 0.2,
        },
      };
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

export async function validateAgainstDb(
  db: DbAdapter,
  rawPayload: string,
  extracted: RawExtractedFields,
  extractionMode: "LLM" | "REGEX_FALLBACK",
): Promise<ValidatedExtractionResult> {
  const errors: string[] = [];
  const confidences = { ...extracted.field_confidences };

  let supplier:
    | { id: string; code: string; name: string }
    | undefined;
  if (extracted.supplier_hint) {
    supplier = await db.get<{ id: string; code: string; name: string }>(
      "SELECT id, code, name FROM suppliers WHERE UPPER(code) = UPPER(?) OR LOWER(name) = LOWER(?)",
      [extracted.supplier_hint, extracted.supplier_hint],
    );
  }
  if (!supplier) {
    errors.push("supplier_id missing or unrecognized in operational database");
    confidences.supplier_id = Math.min(confidences.supplier_id ?? 0.2, 0.4);
  }

  let po:
    | {
        id: string;
        po_number: string;
        supplier_id: string;
        dest_warehouse_id: string;
        expected_delivery: string;
      }
    | undefined;
  if (extracted.po_number) {
    po = await db.get<{
      id: string;
      po_number: string;
      supplier_id: string;
      dest_warehouse_id: string;
      expected_delivery: string;
    }>(
      "SELECT id, po_number, supplier_id, dest_warehouse_id, expected_delivery FROM purchase_orders WHERE UPPER(po_number) = UPPER(?)",
      [extracted.po_number],
    );
  }
  if (!po) {
    errors.push("po_number missing or not found in purchase_orders");
    confidences.po_number = Math.min(confidences.po_number ?? 0.2, 0.35);
  } else if (supplier && po.supplier_id !== supplier.id) {
    errors.push(`supplier ${supplier.code} does not match ${po.po_number} supplier ${po.supplier_id}`);
    confidences.supplier_id = 0.4;
  }

  let product: { id: string; sku: string } | undefined;
  if (extracted.sku) {
    product = await db.get<{ id: string; sku: string }>(
      "SELECT id, sku FROM products WHERE UPPER(sku) = UPPER(?)",
      [extracted.sku],
    );
  }
  if (!product) {
    errors.push("sku missing or not found in products catalog");
    confidences.sku = Math.min(confidences.sku ?? 0.2, 0.35);
  } else if (po) {
    const poItem = await db.get<{ quantity: number }>(
      "SELECT quantity FROM purchase_order_items WHERE po_id = ? AND product_id = ?",
      [po.id, product.id],
    );
    if (!poItem) {
      errors.push(`${product.sku} is not a line item on ${po.po_number}`);
      confidences.sku = 0.45;
    } else if (
      extracted.affected_qty !== null &&
      extracted.affected_qty > poItem.quantity
    ) {
      errors.push(
        `affected_qty ${extracted.affected_qty} exceeds PO line quantity ${poItem.quantity}`,
      );
      confidences.affected_qty = 0.5;
    }
  }

  if (extracted.affected_qty === null || extracted.affected_qty <= 0) {
    errors.push("affected_qty missing or non-positive");
    confidences.affected_qty = Math.min(confidences.affected_qty ?? 0.2, 0.3);
  }

  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const origDate = extracted.original_delivery ?? po?.expected_delivery ?? null;
  if (!origDate || !datePattern.test(origDate)) {
    errors.push("original_delivery missing or invalid YYYY-MM-DD");
    confidences.original_delivery = 0.3;
  } else if (po && origDate !== po.expected_delivery) {
    errors.push(
      `original_delivery ${origDate} conflicts with PO expected_delivery ${po.expected_delivery}`,
    );
    confidences.original_delivery = 0.55;
  }

  let revDate = extracted.revised_delivery;
  if (!revDate && origDate && extracted.delay_days !== null) {
    revDate = addDaysIso(origDate, extracted.delay_days);
  }
  if (!revDate || !datePattern.test(revDate)) {
    errors.push("revised_delivery missing or invalid YYYY-MM-DD");
    confidences.revised_delivery = 0.3;
  }

  let delayDays = extracted.delay_days;
  if (origDate && revDate && datePattern.test(origDate) && datePattern.test(revDate)) {
    const computedDelay = diffDaysIso(origDate, revDate);
    if (delayDays !== null && delayDays !== computedDelay) {
      errors.push(
        `delay_days (${delayDays}) conflicts with date difference (${computedDelay} days)`,
      );
      confidences.revised_delivery = 0.5;
    } else {
      delayDays = computedDelay;
    }
  }

  if (delayDays === null || delayDays < 0) {
    errors.push("delay_days missing or negative");
  }

  const lowConfidence = Object.values(confidences).some((c) => c < 0.8);
  const requiresConfirmation = errors.length > 0 || lowConfidence;

  let warehouseCode: string | null = null;
  if (po) {
    const wh = await db.get<{ code: string }>(
      "SELECT code FROM warehouses WHERE id = ?",
      [po.dest_warehouse_id],
    );
    warehouseCode = wh?.code ?? null;
  }

  return {
    extraction_mode: extractionMode,
    raw_payload: rawPayload,
    supplier_id: supplier?.id ?? null,
    supplier_code: supplier?.code ?? null,
    supplier_name: supplier?.name ?? null,
    po_id: po?.id ?? null,
    po_number: po?.po_number ?? extracted.po_number,
    product_id: product?.id ?? null,
    sku: product?.sku ?? extracted.sku,
    warehouse_code: warehouseCode,
    affected_qty: extracted.affected_qty,
    original_delivery: origDate,
    revised_delivery: revDate,
    delay_days: delayDays,
    reason: extracted.reason,
    requires_confirmation: requiresConfirmation,
    field_confidences: confidences,
    validation_errors: errors,
    status: requiresConfirmation ? "NEEDS_CONFIRMATION" : "ANALYZED",
  };
}

export async function extractAndValidateDisruption(
  db: DbAdapter,
  rawText: string,
): Promise<ValidatedExtractionResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
  const model = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";

  let extracted: RawExtractedFields;
  let mode: "LLM" | "REGEX_FALLBACK" = "REGEX_FALLBACK";

  if (!isDemoMode() && apiKey.length > 0) {
    try {
      extracted = await callGeminiWithRetry(rawText, apiKey, model);
      mode = "LLM";
    } catch {
      extracted = extractDeterministic(rawText);
      mode = "REGEX_FALLBACK";
    }
  } else {
    extracted = extractDeterministic(rawText);
    mode = "REGEX_FALLBACK";
  }

  return validateAgainstDb(db, rawText, extracted, mode);
}
