import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const send = mutation({
  args: {
    toAgentId: v.string(),
    fromAgentId: v.string(),
    cycleId: v.optional(v.id("cycles")),
    subject: v.optional(v.string()),
    body: v.string(),
    correlationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    return await ctx.db.insert("mailbox", {
      toAgentId: args.toAgentId,
      fromAgentId: args.fromAgentId,
      cycleId: args.cycleId,
      subject: args.subject,
      body: args.body,
      status: "new",
      correlationId: args.correlationId,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const listNew = query({
  args: { toAgentId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, { toAgentId, limit }) => {
    const n = Math.min(Math.max(limit ?? 10, 1), 50);
    const items = await ctx.db
      .query("mailbox")
      .withIndex("by_to_status_time", (q) =>
        q.eq("toAgentId", toAgentId).eq("status", "new")
      )
      .collect();

    return items.sort((a, b) => a.createdAt - b.createdAt).slice(0, n);
  },
});

export const claim = mutation({
  args: { messageId: v.id("mailbox"), agentId: v.string() },
  handler: async (ctx, { messageId, agentId }) => {
    const msg = await ctx.db.get(messageId);
    if (!msg) throw new Error("message not found");
    if (msg.toAgentId !== agentId) throw new Error("not addressed to this agent");
    if (msg.status !== "new") return { ok: false, reason: "already handled" };

    await ctx.db.patch(messageId, { status: "claimed", updatedAt: Date.now() });
    return { ok: true };
  },
});

export const complete = mutation({
  args: { messageId: v.id("mailbox"), agentId: v.string() },
  handler: async (ctx, { messageId, agentId }) => {
    const msg = await ctx.db.get(messageId);
    if (!msg) throw new Error("message not found");
    if (msg.toAgentId !== agentId) throw new Error("not addressed to this agent");

    await ctx.db.patch(messageId, { status: "done", updatedAt: Date.now() });
    return { ok: true };
  },
});
