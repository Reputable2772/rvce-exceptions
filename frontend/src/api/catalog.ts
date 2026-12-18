import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/api/client";

export interface CatalogProduct {
  id: string;
  sku: string;
  name: string;
  unit: string;
  unit_cost_usd: number;
}

export interface CreateSupplierPayload {
  code: string;
  name: string;
  location?: string;
  reliability_score: number;
  expedite_lead_hours?: number | null;
  expedite_surcharge_usd?: number | null;
}

export interface CreateProductPayload {
  sku: string;
  name: string;
  unit: string;
  unit_cost_usd: number;
  warehouse_code: string;
  initial_physical_qty: number;
  safety_buffer_qty: number;
}

export interface CreateOrderPayload {
  order_number: string;
  customer_name: string;
  delivery_location?: string;
  warehouse_code: string;
  sku: string;
  quantity: number;
  delivery_deadline: string;
  priority: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  penalty_usd: number;
}

export interface CreatePurchaseOrderPayload {
  supplier_code: string;
  po_number: string;
  sku: string;
  quantity: number;
  warehouse_code: string;
  expected_delivery: string;
  create_shipment: boolean;
  shipment_code?: string;
  carrier?: string;
}

export interface CatalogCustomer {
  id: string;
  code: string;
  name: string;
  location: string;
  priority_tier: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | string;
}

export interface CreateCustomerPayload {
  code: string;
  name: string;
  location: string;
  priority_tier: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
}

export interface CreateCustomerShipmentPayload {
  order_number: string;
  shipment_code?: string;
  carrier: string;
  expected_arrival?: string;
  status?: "DISPATCHED" | "IN_TRANSIT" | "DELAYED" | "ARRIVED";
}

export function useProductsQuery() {
  return useQuery({
    queryKey: ["catalog", "products"] as const,
    queryFn: async () => {
      const { data } = await apiClient.get<{ products: CatalogProduct[] }>("/products");
      return data.products;
    },
    retry: false,
  });
}

export function useCreateSupplierMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateSupplierPayload) => {
      const { data } = await apiClient.post("/suppliers", payload);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["overview"] });
      void qc.invalidateQueries({ queryKey: ["analytics"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
  });
}

export function useCreateProductMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateProductPayload) => {
      const { data } = await apiClient.post("/products", payload);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["catalog", "products"] });
      void qc.invalidateQueries({ queryKey: ["overview"] });
      void qc.invalidateQueries({ queryKey: ["forecasts"] });
      void qc.invalidateQueries({ queryKey: ["shortage-predictions"] });
      void qc.invalidateQueries({ queryKey: ["restock-recommendations"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
  });
}

export function useCreateOrderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateOrderPayload) => {
      const { data } = await apiClient.post("/orders", payload);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["overview"] });
      void qc.invalidateQueries({ queryKey: ["routes"] });
      void qc.invalidateQueries({ queryKey: ["forecasts"] });
      void qc.invalidateQueries({ queryKey: ["shortage-predictions"] });
      void qc.invalidateQueries({ queryKey: ["restock-recommendations"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
  });
}

export function useFulfillOrderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (orderNumber: string) => {
      const { data } = await apiClient.post<{
        order_number: string;
        status: string;
        allocated_qty: number;
        fulfilled_at: string;
      }>(`/orders/${encodeURIComponent(orderNumber)}/fulfill`);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["overview"] });
      void qc.invalidateQueries({ queryKey: ["analytics"] });
      void qc.invalidateQueries({ queryKey: ["routes"] });
      void qc.invalidateQueries({ queryKey: ["forecasts"] });
      void qc.invalidateQueries({ queryKey: ["shortage-predictions"] });
      void qc.invalidateQueries({ queryKey: ["restock-recommendations"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
  });
}

export function useCreatePurchaseOrderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ supplier_code, ...body }: CreatePurchaseOrderPayload) => {
      const { data } = await apiClient.post<{
        id: string;
        po_number: string;
        supplier_code: string;
        sku: string;
        quantity: number;
        warehouse_code: string;
        expected_delivery: string;
        status: string;
        shipment_code: string | null;
      }>(`/suppliers/${encodeURIComponent(supplier_code)}/purchase-orders`, body);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["overview"] });
      void qc.invalidateQueries({ queryKey: ["tracking"] });
      void qc.invalidateQueries({ queryKey: ["analytics"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
  });
}

export function useCustomersQuery() {
  return useQuery({
    queryKey: ["catalog", "customers"] as const,
    queryFn: async () => {
      const { data } = await apiClient.get<{ customers: CatalogCustomer[] }>("/customers");
      return data.customers;
    },
    retry: false,
  });
}

export function useCreateCustomerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateCustomerPayload) => {
      const { data } = await apiClient.post<CatalogCustomer>("/customers", payload);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["catalog", "customers"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
  });
}

export function useCreateCustomerShipmentMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ order_number, ...body }: CreateCustomerShipmentPayload) => {
      const { data } = await apiClient.post<{
        id: string;
        shipment_code: string;
        order_number: string;
        customer_name: string;
        carrier: string;
        status: string;
        expected_arrival: string;
      }>(`/orders/${encodeURIComponent(order_number)}/shipments`, body);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tracking"] });
      void qc.invalidateQueries({ queryKey: ["overview"] });
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
  });
}
