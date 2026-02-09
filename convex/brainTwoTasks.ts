import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

// Create a new brain_two processing task
export const create = mutation({
  args: {
    files: v.array(v.string()),
    domain: v.string(),
    scope: v.string(),
    sectionKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const sessionId = crypto.randomUUID();
    const now = Date.now();

    const taskId = await ctx.db.insert("brainTwoTasks", {
      sessionId,
      status: "pending",
      files: args.files,
      domain: args.domain,
      scope: args.scope,
      sectionKey: args.sectionKey,
      progress: 0,
      processedFiles: 0,
      createdAt: now,
      updatedAt: now,
    });

    return { sessionId, taskId };
  },
});

// Get task by session ID
export const getBySessionId = query({
  args: { sessionId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("brainTwoTasks")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", args.sessionId))
      .first();
  },
});

// Update task progress
export const updateProgress = mutation({
  args: {
    sessionId: v.string(),
    status: v.optional(v.string()),
    progress: v.optional(v.number()),
    currentFile: v.optional(v.string()),
    processedFiles: v.optional(v.number()),
    notesCreated: v.optional(v.number()),
    notesUpdated: v.optional(v.number()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db
      .query("brainTwoTasks")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", args.sessionId))
      .first();

    if (!task) {
      throw new Error("Task not found");
    }

    const now = Date.now();
    const updates: any = { updatedAt: now };

    if (args.status) updates.status = args.status;
    if (args.progress !== undefined) updates.progress = args.progress;
    if (args.currentFile) updates.currentFile = args.currentFile;
    if (args.processedFiles !== undefined) updates.processedFiles = args.processedFiles;
    if (args.notesCreated !== undefined) updates.notesCreated = args.notesCreated;
    if (args.notesUpdated !== undefined) updates.notesUpdated = args.notesUpdated;
    if (args.error) updates.error = args.error;

    if (args.status === "processing" && !task.startedAt) {
      updates.startedAt = now;
    }

    if (args.status === "completed" || args.status === "failed") {
      updates.completedAt = now;
    }

    await ctx.db.patch(task._id, updates);
    return task;
  },
});

// List pending tasks (for cron job)
export const listPending = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("brainTwoTasks")
      .withIndex("by_status_created", (q) => q.eq("status", "pending"))
      .collect();
  },
});

// Mark task as failed
export const markFailed = mutation({
  args: {
    sessionId: v.string(),
    error: v.string(),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db
      .query("brainTwoTasks")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", args.sessionId))
      .first();

    if (!task) return null;

    await ctx.db.patch(task._id, {
      status: "failed",
      error: args.error,
      completedAt: Date.now(),
      updatedAt: Date.now(),
    });

    return task;
  },
});
