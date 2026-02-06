import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const listByTask = query({
  args: { taskId: v.id("phaseTasks") },
  handler: async (ctx, { taskId }) => {
    return await ctx.db
      .query("comments")
      .withIndex("by_task", (q) => q.eq("taskId", taskId))
      .collect();
  },
});

export const add = mutation({
  args: {
    taskId: v.id("phaseTasks"),
    authorAgentId: v.string(),
    body: v.string(),
  },
  handler: async (ctx, { taskId, authorAgentId, body }) => {
    return await ctx.db.insert("comments", {
      taskId,
      authorAgentId,
      body,
      createdAt: Date.now(),
    });
  },
});
