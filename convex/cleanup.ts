import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

// Get list of archived/completed cycles
export const getStaleCycles = query({
  args: {},
  handler: async (ctx) => {
    const archived = await ctx.db
      .query("cycles")
      .withIndex("by_status_updated", (q) => q.eq("status", "archived"))
      .collect();

    const completed = await ctx.db
      .query("cycles")
      .withIndex("by_status_updated", (q) => q.eq("status", "completed"))
      .collect();

    return {
      archived: archived.map(c => ({ id: c._id, slug: c.slug, title: c.title, updatedAt: c.updatedAt })),
      completed: completed.map(c => ({ id: c._id, slug: c.slug, title: c.title, updatedAt: c.updatedAt })),
      total: archived.length + completed.length,
    };
  },
});

// Delete all data for a specific cycle (tasks, events, metrics, metricEvents)
export const purgeCycleData = mutation({
  args: { cycleId: v.id("cycles") },
  handler: async (ctx, { cycleId }) => {
    // Delete tasks
    const tasks = await ctx.db
      .query("phaseTasks")
      .withIndex("by_cycle_status", (q) => q.eq("cycleId", cycleId))
      .collect();

    for (const task of tasks) {
      await ctx.db.delete(task._id);
    }

    // Delete events
    const events = await ctx.db
      .query("events")
      .withIndex("by_cycle_time", (q) => q.eq("cycleId", cycleId))
      .collect();

    for (const event of events) {
      await ctx.db.delete(event._id);
    }

    // Delete metrics
    const metrics = await ctx.db
      .query("metrics")
      .withIndex("by_cycle", (q) => q.eq("cycleId", cycleId))
      .collect();

    for (const metric of metrics) {
      await ctx.db.delete(metric._id);
    }

    // Delete metric events
    const metricEvents = await ctx.db
      .query("metricEvents")
      .withIndex("by_cycle_metric_time", (q) => q.eq("cycleId", cycleId))
      .collect();

    for (const event of metricEvents) {
      await ctx.db.delete(event._id);
    }

    return {
      tasks: tasks.length,
      events: events.length,
      metrics: metrics.length,
      metricEvents: metricEvents.length,
    };
  },
});

// Purge all archived/completed cycles data
export const purgeAllStaleCycles = mutation({
  args: {},
  handler: async (ctx) => {
    const archived = await ctx.db
      .query("cycles")
      .withIndex("by_status_updated", (q) => q.eq("status", "archived"))
      .collect();

    const completed = await ctx.db
      .query("cycles")
      .withIndex("by_status_updated", (q) => q.eq("status", "completed"))
      .collect();

    const allStale = [...archived, ...completed];

    let totalTasks = 0;
    let totalEvents = 0;
    let totalMetrics = 0;
    let totalMetricEvents = 0;

    for (const cycle of allStale) {
      // Delete tasks
      const tasks = await ctx.db
        .query("phaseTasks")
        .withIndex("by_cycle_status", (q) => q.eq("cycleId", cycle._id))
        .collect();

      for (const task of tasks) {
        await ctx.db.delete(task._id);
      }
      totalTasks += tasks.length;

      // Delete events
      const events = await ctx.db
        .query("events")
        .withIndex("by_cycle_time", (q) => q.eq("cycleId", cycle._id))
        .collect();

      for (const event of events) {
        await ctx.db.delete(event._id);
      }
      totalEvents += events.length;

      // Delete metrics
      const metrics = await ctx.db
        .query("metrics")
        .withIndex("by_cycle", (q) => q.eq("cycleId", cycle._id))
        .collect();

      for (const metric of metrics) {
        await ctx.db.delete(metric._id);
      }
      totalMetrics += metrics.length;

      // Delete metric events
      const metricEvents = await ctx.db
        .query("metricEvents")
        .withIndex("by_cycle_metric_time", (q) => q.eq("cycleId", cycle._id))
        .collect();

      for (const event of metricEvents) {
        await ctx.db.delete(event._id);
      }
      totalMetricEvents += metricEvents.length;
    }

    return {
      cyclesProcessed: allStale.length,
      tasks: totalTasks,
      events: totalEvents,
      metrics: totalMetrics,
      metricEvents: totalMetricEvents,
    };
  },
});
