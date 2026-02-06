import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

// Queue a Nightfall WORKING.md update
export const queueWorkingUpdate = mutation({
  args: {
    cycleSlug: v.string(),
    cycleTitle: v.string(),
  },
  handler: async (ctx, { cycleSlug, cycleTitle }) => {
    const now = Date.now();
    
    await ctx.db.insert("nightfallQueue", {
      cycleSlug,
      cycleTitle,
      status: "pending",
      createdAt: now,
    });

    await ctx.db.insert("events", {
      agentId: "alfred",
      type: "nightfall_queued",
      summary: `🌙 Nightfall queued: WORKING.md update for ${cycleSlug}`,
      payload: { cycleSlug, cycleTitle },
      createdAt: now,
    });

    return { queued: true };
  },
});

// Get pending Nightfall updates
export const getPending = query({
  args: {},
  handler: async (ctx) => {
    const pending = await ctx.db
      .query("nightfallQueue")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .collect();
    
    return pending;
  },
});

// Mark Nightfall update as completed
export const markCompleted = mutation({
  args: { id: v.id("nightfallQueue") },
  handler: async (ctx, { id }) => {
    await ctx.db.patch(id, {
      status: "completed",
      executedAt: Date.now(),
    });
    return { completed: true };
  },
});

// Mark Nightfall update as failed
export const markFailed = mutation({
  args: { id: v.id("nightfallQueue"), error: v.string() },
  handler: async (ctx, { id, error }) => {
    await ctx.db.patch(id, {
      status: "failed",
      executedAt: Date.now(),
    });
    
    await ctx.db.insert("events", {
      agentId: "alfred",
      type: "nightfall_failed",
      summary: `❌ Nightfall WORKING.md update failed: ${error}`,
      payload: { nightfallId: id, error },
      createdAt: Date.now(),
    });
    
    return { failed: true };
  },
});
