// Apply only responses for this attachment. A gap requires a snapshot.
export function receive(previous, reply) {
  if (
    reply.reason ||
    reply.doc !== previous.doc ||
    reply.incarnation !== previous.incarnation ||
    reply.attachment !== previous.attachment ||
    reply.revision < previous.revision ||
    reply.sequence < previous.sequence
  )
    return previous;
  if (reply.rows) return reply;
  if (reply.page !== previous.page || reply.visit !== previous.visit) return null;
  const { delta, ...metadata } = reply;
  if (reply.revision === previous.revision) return { ...previous, ...metadata };
  if (!delta || reply.revision !== previous.revision + 1) return null;
  const rows = new Map(previous.rows.map((r) => [r.id, r]));
  for (const id of delta.removed) rows.delete(id);
  for (const r of delta.changed) rows.set(r.id, r);
  return { ...metadata, rows: delta.order.map((id) => rows.get(id)) };
}
