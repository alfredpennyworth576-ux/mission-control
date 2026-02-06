import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

// Register or update agent presence
export const upsertPresence = mutation({
  args: {
    agentId: v.string(),
    displayName: v.string(),
    role: v.optional(v.string()),
    status: v.string(),  // "active" | "idle" | "working" | "blocked"
    currentCycleId: v.optional(v.id("cycles")),
    currentTaskId: v.optional(v.id("phaseTasks")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    
    const existing = await ctx.db
      .query("agents")
      .withIndex("by_agentId", (q) => q.eq("agentId", args.agentId))
      .first();
    
    if (existing) {
      await ctx.db.patch(existing._id, {
        status: args.status,
        currentCycleId: args.currentCycleId,
        currentTaskId: args.currentTaskId,
        lastSeenAt: now,
        updatedAt: now,
      });
      
      await ctx.db.insert("events", {
        agentId: "system",
        type: "agent_status_updated",
        summary: `${args.displayName} is now ${args.status}`,
        payload: { 
          agentId: args.agentId, 
          status: args.status,
          displayName: args.displayName 
        },
        createdAt: now,
      });
      
      return { updated: true, agentId: existing._id };
    } else {
      const agentId = await ctx.db.insert("agents", {
        agentId: args.agentId,
        displayName: args.displayName,
        role: args.role,
        status: args.status,
        currentCycleId: args.currentCycleId,
        currentTaskId: args.currentTaskId,
        lastSeenAt: now,
        updatedAt: now,
      });
      
      await ctx.db.insert("events", {
        agentId: "system",
        type: "agent_registered",
        summary: `${args.displayName} joined the system`,
        payload: { 
          agentId: args.agentId, 
          displayName: args.displayName,
          role: args.role 
        },
        createdAt: now,
      });
      
      return { created: true, agentId };
    }
  },
});

// List all agents with status
export const list = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("agents").collect();
  },
});

// Get specific agent
export const getByAgentId = query({
  args: { agentId: v.string() },
  handler: async (ctx, { agentId }) => {
    return await ctx.db
      .query("agents")
      .withIndex("by_agentId", (q) => q.eq("agentId", agentId))
      .first();
  },
});

// Update agent's current task
export const updateTask = mutation({
  args: {
    agentId: v.string(),
    taskId: v.optional(v.id("phaseTasks")),
    cycleId: v.optional(v.id("cycles")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const agent = await ctx.db
      .query("agents")
      .withIndex("by_agentId", (q) => q.eq("agentId", args.agentId))
      .first();
    
    if (agent) {
      await ctx.db.patch(agent._id, {
        currentTaskId: args.taskId,
        currentCycleId: args.cycleId,
        updatedAt: now,
      });
      return { updated: true };
    }
    return { updated: false };
  },
});
