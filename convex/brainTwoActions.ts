import { v } from "convex/values";
import { internalMutation, query } from "./_generated/server";

// Internal mutation called by brain_two agent to report progress
export const reportProgress = internalMutation({
  args: {
    sessionId: v.string(),
    status: v.optional(v.string()),
    progress: v.optional(v.number()),
    currentFile: v.optional(v.string()),
    processedFiles: v.optional(v.number()),
    notesCreated: v.optional(v.number()),
    notesUpdated: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db
      .query("brainTwoTasks")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", args.sessionId))
      .first();

    if (!task) {
      console.error(`Task not found: ${args.sessionId}`);
      return { success: false, error: "Task not found" };
    }

    const now = Date.now();
    const updates: any = { updatedAt: now };

    if (args.status) updates.status = args.status;
    if (args.progress !== undefined) updates.progress = args.progress;
    if (args.currentFile) updates.currentFile = args.currentFile;
    if (args.processedFiles !== undefined) updates.processedFiles = args.processedFiles;
    if (args.notesCreated !== undefined) updates.notesCreated = args.notesCreated;
    if (args.notesUpdated !== undefined) updates.notesUpdated = args.notesUpdated;

    if (args.status === "processing" && !task.startedAt) {
      updates.startedAt = now;
    }

    if (args.status === "completed" || args.status === "failed") {
      updates.completedAt = now;
    }

    await ctx.db.patch(task._id, updates);
    return { success: true, taskId: task._id };
  },
});
