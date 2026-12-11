export class D1WebhookEventRepository {
  constructor(private readonly db: D1Database) {}

  /** Event chỉ được ghi nếu order đã thực sự paid trong cùng batch. */
  prepareInsertForPaidOrder(provider: string, eventId: string, receivedAt: number, detail: string | null, orderId: string): D1PreparedStatement {
    return this.db
      .prepare(
        "INSERT INTO webhook_events (provider, event_id, received_at, detail) " +
          "SELECT ?1,?2,?3,?4 WHERE EXISTS (SELECT 1 FROM orders WHERE id=?5 AND status='paid')",
      )
      .bind(provider, eventId, receivedAt, detail, orderId);
  }
}
