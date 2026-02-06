import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { api } from "./_generated/api";

/**
 * Updated cycles.ts for agent-to-next handoff model
 * - Keep: create (creates cycle + metrics row + event; stage starts at "question")
 * - Keep: setStatus (used rarely, mostly by Alfred/system)
 * - Keep: getBySlug, listRecent, validateCycleConsistency
 * - Change: createWithDefaultTasks -> createWithInitialTask (ONLY creates the first task)
 *
 * IMPORTANT:
 * - This assumes tasks.ts contains lease-based pickup (takeNextByAssignee)
 * - And agents will use tasks:completeAndHandoff to advance stage + create next task
 */

export const create = mutation({
  args: {
    slug: v.string(),
    title: v.string(),
    rootPath: v.string(),
    createdByAgentId: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    const existing = await ctx.db
      .query("cycles")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();

    if (existing) {
      throw new Error(`cycle slug already exists: ${args.slug}`);
    }

    const cycleId = await ctx.db.insert("cycles", {
      slug: args.slug,
      title: args.title,
      status: "active",
      stage: "question",
      rootPath: args.rootPath,
      createdAt: now,
      updatedAt: now,
    });

    // ensure metrics row exists
    await ctx.db.insert("metrics", {
      cycleId,
      updatedAt: now,
    });

    // initial event
    await ctx.runMutation(api.events.append, {
      cycleId,
      agentId: args.createdByAgentId,
      type: "cycle_created",
      summary: `Created cycle: ${args.title}`,
      payload: { slug: args.slug, rootPath: args.rootPath },
    });

    return cycleId;
  },
});

export const setStatus = mutation({
  args: {
    cycleId: v.id("cycles"),
    status: v.string(),
    stage: v.optional(v.string()),
    agentId: v.string(),
  },
  handler: async (ctx, { cycleId, status, stage, agentId }) => {
    const now = Date.now();
    await ctx.db.patch(cycleId, { status, stage, updatedAt: now });

    await ctx.db
      .query("metrics")
      .withIndex("by_cycle", (q) => q.eq("cycleId", cycleId))
      .first()
      .then(async (m) => {
        if (m) await ctx.db.patch(m._id, { updatedAt: now });
      });

    await ctx.db.insert("events", {
      cycleId,
      agentId,
      type: "cycle_status_updated",
      summary: `Cycle set to ${status}${stage ? ` (${stage})` : ""}`,
      payload: { status, stage },
      createdAt: now,
    });

    return true;
  },
});

export const getBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    return await ctx.db
      .query("cycles")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();
  },
});

export const listRecent = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) => {
    const n = Math.min(Math.max(limit ?? 20, 1), 100);
    const all = await ctx.db.query("cycles").collect();
    return all.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, n);
  },
});

// Validate cycle consistency - ensures idea status matches cycle status
export const validateCycleConsistency = query({
  args: { cycleId: v.id("cycles") },
  handler: async (ctx, { cycleId }) => {
    const cycle = await ctx.db.get(cycleId);
    if (!cycle) {
      return { valid: false, issues: ["Cycle not found"] };
    }

    const issues: string[] = [];

    // Check 1: If cycle is archived, there should be no hypothesis idea pointing to it
    if (cycle.status === "archived") {
      const ideas = await ctx.db.query("researchIdeas").collect();
      const matchingHypothesis = ideas.find(
        (i) => i.status === "hypothesis" && i.cycleId === cycleId
      );
      if (matchingHypothesis) {
        issues.push(
          `Orphan hypothesis: idea "${matchingHypothesis.title}" still references archived cycle`
        );
      }
    }

    // Check 2: If cycle is active, there should be exactly one hypothesis idea pointing to it
    if (cycle.status === "active") {
      const ideas = await ctx.db.query("researchIdeas").collect();
      const matchingHypothesis = ideas.filter(
        (i) => i.status === "hypothesis" && i.cycleId === cycleId
      );
      if (matchingHypothesis.length === 0) {
        issues.push("Active cycle has no hypothesis idea - cycle may be orphaned");
      } else if (matchingHypothesis.length > 1) {
        issues.push(
          `Active cycle has ${matchingHypothesis.length} hypothesis ideas - should be exactly 1`
        );
      }
    }

    // Check 3: Verify tasks belong to this cycle (cheap count + sanity)
    const tasks = await ctx.db
      .query("phaseTasks")
      .withIndex("by_cycle_status", (q) => q.eq("cycleId", cycleId))
      .collect();

    return {
      valid: issues.length === 0,
      issues,
      cycleStatus: cycle.status,
      taskCount: tasks.length,
    };
  },
});

/**
 * Creates a cycle AND the first task only.
 * This matches the agent-to-next handoff model:
 * - One task exists at any time as the "next action"
 * - Completion creates the subsequent task
 */
export const createWithInitialTask = mutation({
  args: {
    slug: v.string(),
    title: v.string(),
    rootPath: v.string(),
    createdByAgentId: v.string(),
    // optional override
    initialPhase: v.optional(v.string()),
    initialAssignee: v.optional(v.string()),
    initialPriority: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    const existing = await ctx.db
      .query("cycles")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();

    if (existing) {
      throw new Error(`cycle slug already exists: ${args.slug}`);
    }

    const initialPhase = args.initialPhase ?? "question";
    const initialAssignee = args.initialAssignee ?? "lucius";
    const initialPriority = args.initialPriority ?? 1;

    const cycleId = await ctx.db.insert("cycles", {
      slug: args.slug,
      title: args.title,
      status: "active",
      stage: initialPhase,
      rootPath: args.rootPath,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("metrics", { cycleId, updatedAt: now });

    const taskId = await ctx.db.insert("phaseTasks", {
      cycleId,
      phase: initialPhase,
      status: "todo",
      assignedAgentId: initialAssignee,
      priority: initialPriority,
      dependsOn: undefined,
      artifactPointers: undefined,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.runMutation(api.events.append, {
      cycleId,
      taskId,
      agentId: args.createdByAgentId,
      type: "cycle_created",
      summary: `Created cycle: ${args.title} (initial task: ${initialPhase})`,
      payload: {
        slug: args.slug,
        rootPath: args.rootPath,
        initialPhase,
        initialAssignee,
      },
    });

    return { cycleId, taskId };
  },
});
