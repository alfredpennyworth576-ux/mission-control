import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { api } from "./_generated/api";

export const recordMetric = mutation({
  args: {
    cycleId: v.id("cycles"),
    agentId: v.string(),
    metric: v.string(),        // "RS" | "QE"
    value: v.number(),
    components: v.optional(v.any()),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    // append immutable metric event
    await ctx.db.insert("metricEvents", {
      cycleId: args.cycleId,
      agentId: args.agentId,
      metric: args.metric,
      value: args.value,
      components: args.components,
      reason: args.reason,
      createdAt: now,
    });

    // update latest snapshot
    const metricsRow = await ctx.db
      .query("metrics")
      .withIndex("by_cycle", (q) => q.eq("cycleId", args.cycleId))
      .first();

    if (!metricsRow) {
      // should not happen if cycles.create created it, but keep safe
      await ctx.db.insert("metrics", {
        cycleId: args.cycleId,
        RS_latest: args.metric === "RS" ? args.value : undefined,
        QE_latest: args.metric === "QE" ? args.value : undefined,
        RS_components: args.metric === "RS" ? args.components : undefined,
        QE_components: args.metric === "QE" ? args.components : undefined,
        updatedAt: now,
      });
    } else {
      const patch: any = { updatedAt: now };
      if (args.metric === "RS") {
        patch.RS_latest = args.value;
        patch.RS_components = args.components;
      } else if (args.metric === "QE") {
        patch.QE_latest = args.value;
        patch.QE_components = args.components;
      }
      await ctx.db.patch(metricsRow._id, patch);
    }

    // also write to general events stream for UI activity
    await ctx.runMutation(api.events.append, {
      cycleId: args.cycleId,
      agentId: args.agentId,
      type: "metric_updated",
      summary: `${args.metric} updated to ${args.value.toFixed(3)}`,
      payload: { metric: args.metric, value: args.value, reason: args.reason, components: args.components },
    });
  },
});

export const getLatest = query({
  args: { cycleId: v.id("cycles") },
  handler: async (ctx, { cycleId }) => {
    return await ctx.db
      .query("metrics")
      .withIndex("by_cycle", (q) => q.eq("cycleId", cycleId))
      .first();
  },
});
