import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const append = mutation({
  args: {
    cycleId: v.optional(v.id("cycles")),
    taskId: v.optional(v.id("phaseTasks")),
    agentId: v.string(),
    type: v.string(),
    summary: v.string(),
    payload: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    return await ctx.db.insert("events", {
      cycleId: args.cycleId,
      taskId: args.taskId,
      agentId: args.agentId,
      type: args.type,
      summary: args.summary,
      payload: args.payload,
      createdAt: now,
    });
  },
});

export const listByCycle = query({
  args: { cycleId: v.id("cycles"), limit: v.optional(v.number()) },
  handler: async (ctx, { cycleId, limit }) => {
    const n = Math.min(Math.max(limit ?? 100, 1), 500);
    const events = await ctx.db
      .query("events")
      .withIndex("by_cycle_time", (q) => q.eq("cycleId", cycleId))
      .collect();

    return events.sort((a, b) => b.createdAt - a.createdAt).slice(0, n);
  },
});
