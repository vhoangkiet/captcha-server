export type OrderStatus = "pending" | "paid" | "expired" | "cancelled" | "refunded";

export interface Order {
  id: string;
  code: string;
  userId: string;
  planId: string;
  amountVnd: number;
  status: OrderStatus;
  paymentMethod: string;
  paymentRef: string | null;
  paymentSnapshot: string | null;
  note: string | null;
  createdAt: number;
  expiresAt: number;
  paidAt: number | null;
  confirmedBy: string | null;
}

export interface OrderRepository {
  getById(id: string): Promise<Order | null>;
  getByCode(code: string): Promise<Order | null>;
  listByUser(userId: string, page: number, pageSize: number): Promise<{ items: Order[]; total: number }>;
  list(opts: { status?: string; q?: string; page?: number; pageSize?: number }): Promise<{ items: Order[]; total: number }>;
  create(order: Order): Promise<void>;
  update(order: Order): Promise<void>;
}
