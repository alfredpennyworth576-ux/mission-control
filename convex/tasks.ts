import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { api } from "./_generated/api";
import type { Id, Doc } from "./_generated/dataModel";


// 🚨 IMPORTANT:
// Do NOT complete tasks with setStatus.
// All agents MUST use completeAndHandoff.
// Violating this will orphan cycles.


export const debugCycleById = query({
  args: { cycleId: v.id("cycles") },
  handler: async (ctx, { cycleId }) => {
    const cycle = await ctx.db.get(cycleId);
    return {
      found: !!cycle,
      cycle,
    };
  },
});





/**
 * tasks.ts
 *
 * Matches schema.ts exactly:
 * - phaseTasks has indexes: by_cycle_phase, by_assignee_status, by_cycle_status, by_status_leaseExpiry
 * - cycles has stage?: string, status: string
 *
 * Invariants:
 * - Any "work" mutation requires an active lease (in_progress + leaseOwner + not expired).
 * - takeNextByAssignee leases tasks (todo) assigned to agent, whose cycle.stage matches task.phase.
 * - completeAndHandoff: no phase skipping; advances cycle.stage; creates next phase task idempotently.
 * - review loop: Grade S -> finalize task for Robin; A/B/C/F -> revise task for Alfred.
 */

// ---- Phase ownership guardrail ----
// If a phase is listed here, it MUST be assigned to that agentId.
// This prevents silent misroutes like analysis/figures going to Nightwing.
const PHASE_OWNER: Record<string, string> = {
  question: "lucius",
  gap: "lucius",
  lit_review: "lucius",

  methods_intro: "nightwing",

  analysis: "oracle",
  figures: "oracle",

  results_discussion: "nightwing",
  abstract: "nightwing",

  review: "gordon",
  finalize: "robin",
  publish: "robin",

  // Optional terminal phases (if you use them)
  done: "robin",
};

function enforcePhaseOwner(nextPhase: string, nextAssignee?: string | null) {
  // If you leave a phase out of PHASE_OWNER, it’s considered "unrestricted".
  const required = PHASE_OWNER[nextPhase];
  if (!required) return;

  if (!nextAssignee) {
    throw new Error(
      `Invalid handoff: phase "${nextPhase}" must be assigned to "${required}", but nextAssignee was empty.`,
    );
  }

  if (nextAssignee !== required) {
    throw new Error(
      `Invalid handoff: phase "${nextPhase}" must be assigned to "${required}", not "${nextAssignee}".`,
    );
  }
}


const PHASE_ORDER = [
  "question",
  "gap",
  "lit_review",
  "methods_intro",
  "analysis",
  "figures",
  "results_discussion",
  "abstract",
  "review",
  "revise",
  "finalize",
  "publish",
] as const;

type Phase = (typeof PHASE_ORDER)[number];

function isPhase(x: string): x is Phase {
  return (PHASE_ORDER as readonly string[]).includes(x);
}

function phaseIndex(p: string): number {
  return PHASE_ORDER.indexOf(p as Phase);
}

function assertImmediateNextPhase(current: string, next: string) {
  if (!isPhase(current) || !isPhase(next)) throw new Error("Invalid phase");
  const ci = phaseIndex(current);
  const ni = phaseIndex(next);
  if (ci < 0 || ni < 0) throw new Error("Invalid phase ordering");
  if (ni !== ci + 1) throw new Error(`Phase skipping not allowed: ${current} -> ${next}`);
}

function nowMs() {
  return Date.now();
}

function isLeaseAvailable(task: any, now: number) {
  // Available if not leased, or lease expired.
  return !task.leaseOwner || !task.leaseExpiresAt || task.leaseExpiresAt <= now;
}

function assertActiveLease(task: any, agentId: string) {
  const now = nowMs();
  if (!task) throw new Error("Task not found");
  if (task.status !== "in_progress") throw new Error("Task not in progress");
  if (task.leaseOwner !== agentId) throw new Error("Not lease owner");
  if (!task.leaseExpiresAt || task.leaseExpiresAt <= now) throw new Error("Lease expired");
}

function assertStageGate(cycle: any, task: any) {
  if (!cycle) throw new Error("Cycle not found");
  if (cycle.status !== "active") throw new Error("Cycle not active");
  if (!cycle.stage) throw new Error("Cycle stage missing");
  if (cycle.stage !== task.phase) {
    throw new Error(`Stage gate: cycle.stage=${cycle.stage} does not match task.phase=${task.phase}`);
  }
}

async function depsSatisfied(ctx: any, dependsOn?: any[]) {
  const deps = dependsOn ?? [];
  for (const depId of deps) {
    const dep = await ctx.db.get(depId);
    if (!dep || dep.status !== "done") return false;
  }
  return true;
}

/**
 * Idempotently ensure a (cycleId, phase) task exists and is open.
 * If an open task exists (todo or in_progress), returns it.
 * Otherwise creates a new todo task.
 */
async function ensurePhaseTask(
  ctx: any,
  params: {
    cycleId: Id<"cycles">;
    phase: Phase;
    assignedAgentId?: string;
    priority: number;
    dependsOn?: Id<"phaseTasks">[];
  }
): Promise<Id<"phaseTasks">> {
  const { cycleId, phase, assignedAgentId, priority, dependsOn } = params;
  const now = Date.now();

  const existing = await ctx.db
    .query("phaseTasks")
    .withIndex("by_cycle_phase", (q: any) => q.eq("cycleId", cycleId).eq("phase", phase))
    .collect();

  const open = existing.find((t: Doc<"phaseTasks">) => t.status === "todo" || t.status === "in_progress");
  if (open) return open._id;

  const created: Id<"phaseTasks"> = await ctx.db.insert("phaseTasks", {
    cycleId,
    phase,
    status: "todo",
    assignedAgentId: assignedAgentId ?? undefined,
    priority,
    dependsOn: dependsOn ?? undefined,
    createdAt: now,
    updatedAt: now,
  });

  return created;
}


/**
 * Lease-safe pickup using CURRENT indexes only:
 * - by_assignee_status (assignedAgentId, status)
 *
 * Selection:
 * - status=todo
 * - lease available (unleased or expired)
 * - cycle active AND cycle.stage matches task.phase
 * - deps satisfied
 * - lowest priority, then oldest createdAt
 */
export const takeNextByAssignee = mutation({
  args: {
    assignedAgentId: v.string(),
    leaseMs: v.optional(v.number()),
    includePhases: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { assignedAgentId, leaseMs, includePhases }) => {
    const now = nowMs();
    const ttl = leaseMs ?? 20 * 60 * 1000;

    const candidates = await ctx.db
      .query("phaseTasks")
      .withIndex("by_assignee_status", (q: any) =>
        q.eq("assignedAgentId", assignedAgentId).eq("status", "todo")
      )
      .take(50);

    const filtered = candidates
      .filter((t: any) => isLeaseAvailable(t, now))
      .filter((t: any) => (includePhases?.length ? includePhases.includes(t.phase) : true));

    filtered.sort(
      (a: any, b: any) =>
        (a.priority ?? 999) - (b.priority ?? 999) || (a.createdAt ?? 0) - (b.createdAt ?? 0)
    );

    for (const task of filtered) {
      const cycle = await ctx.db.get(task.cycleId);
      if (!cycle || cycle.status !== "active" || !cycle.stage) continue;
      if (cycle.stage !== task.phase) continue;

      const ok = await depsSatisfied(ctx, task.dependsOn);
      if (!ok) continue;

      // Patch the task into in_progress with a lease.
      // Convex will retry on write conflicts, so concurrent leasers resolve safely.
      await ctx.db.patch(task._id, {
        status: "in_progress",
        leaseOwner: assignedAgentId,
        leaseExpiresAt: now + ttl,
        attempts: (task.attempts ?? 0) + 1,
        lastError: undefined,
        updatedAt: now,
      });

      await ctx.runMutation(api.events.append, {
        cycleId: task.cycleId,
        taskId: task._id,
        agentId: assignedAgentId,
        type: "task_leased",
        summary: `Leased ${task.phase}`,
        payload: { leaseExpiresAt: now + ttl },
      });

      return await ctx.db.get(task._id);
    }

    return null;
  },
});

/**
 * Extend a lease you already own.
 */
export const heartbeat = mutation({
  args: {
    taskId: v.id("phaseTasks"),
    agentId: v.string(),
    extendMs: v.optional(v.number()),
  },
  handler: async (ctx, { taskId, agentId, extendMs }) => {
    const task = await ctx.db.get(taskId);
    if (!task) throw new Error("Task not found");
    assertActiveLease(task, agentId);

    const now = nowMs();
    const bump = extendMs ?? 10 * 60 * 1000;

    await ctx.db.patch(taskId, {
      leaseExpiresAt: now + bump,
      updatedAt: now,
    });

    await ctx.runMutation(api.events.append, {
      cycleId: task.cycleId,
      taskId,
      agentId,
      type: "lease_heartbeat",
      summary: `Extended lease for ${task.phase}`,
      payload: { leaseExpiresAt: now + bump },
    });

    return { ok: true, leaseExpiresAt: now + bump };
  },
});

/**
 * Reclaim expired leases (maintenance).
 * Uses schema index: by_status_leaseExpiry (status, leaseExpiresAt)
 */
export const reclaimExpiredLeases = mutation({
  args: {
    limit: v.optional(v.number()),
    actorAgentId: v.optional(v.string()),
  },
  handler: async (ctx, { limit, actorAgentId }) => {
    const now = nowMs();
    const lim = limit ?? 50;

    // Pull a bounded window of in_progress tasks, sorted by leaseExpiresAt due to index order.
    const inProgress = await ctx.db
      .query("phaseTasks")
      .withIndex("by_status_leaseExpiry", (q: any) => q.eq("status", "in_progress"))
      .take(lim);

    let reclaimed = 0;

    for (const t of inProgress) {
      if (!t.leaseExpiresAt || t.leaseExpiresAt > now) continue;

      await ctx.db.patch(t._id, {
        status: "todo",
        leaseOwner: undefined,
        leaseExpiresAt: undefined,
        lastError: "lease_expired_reclaimed",
        updatedAt: now,
      });

      reclaimed += 1;

      await ctx.runMutation(api.events.append, {
        cycleId: t.cycleId,
        taskId: t._id,
        agentId: actorAgentId ?? "system",
        type: "lease_reclaimed",
        summary: `Reclaimed expired lease for ${t.phase}`,
        payload: { previousOwner: t.leaseOwner },
      });
    }

    return { reclaimed };
  },
});

/**
 * Create a task explicitly (UI/system use).
 */
export const createPhaseTask = mutation({
  args: {
    cycleId: v.id("cycles"),
    phase: v.string(),
    assignedAgentId: v.optional(v.string()),
    priority: v.number(),
    dependsOn: v.optional(v.array(v.id("phaseTasks"))),
  },
  handler: async (ctx, { cycleId, phase, assignedAgentId, priority, dependsOn }) => {
    if (!isPhase(phase)) throw new Error(`Invalid phase: ${phase}`);
    const now = nowMs();

    const taskId = await ctx.db.insert("phaseTasks", {
      cycleId,
      phase,
      status: "todo",
      assignedAgentId: assignedAgentId ?? undefined,
      priority,
      dependsOn: dependsOn ?? undefined,

      artifactPointers: undefined,
      grade: undefined,

      leaseOwner: undefined,
      leaseExpiresAt: undefined,
      attempts: 0,
      lastError: undefined,

      createdAt: now,
      updatedAt: now,
    });

    await ctx.runMutation(api.events.append, {
      cycleId,
      taskId,
      agentId: "system",
      type: "task_created",
      summary: `Created task ${phase}`,
      payload: { assignedAgentId, priority },
    });

    return { taskId };
  },
});

/**
 * Backward-compatible: list active tasks assigned to an agent (todo + in_progress).
 */
export const listActiveByAssignee = query({
  args: { assignedAgentId: v.string() },
  handler: async (ctx, { assignedAgentId }) => {
    const todo = await ctx.db
      .query("phaseTasks")
      .withIndex("by_assignee_status", (q: any) =>
        q.eq("assignedAgentId", assignedAgentId).eq("status", "todo")
      )
      .collect();

    const inProgress = await ctx.db
      .query("phaseTasks")
      .withIndex("by_assignee_status", (q: any) =>
        q.eq("assignedAgentId", assignedAgentId).eq("status", "in_progress")
      )
      .collect();

    return [...inProgress, ...todo];
  },
});

/**
 * List tasks by cycle (all statuses).
 * Uses schema index: by_cycle_status (cycleId, status)
 */
export const listByCycle = query({
  args: { cycleId: v.id("cycles") },
  handler: async (ctx, { cycleId }) => {
    const statuses = ["todo", "in_progress", "done", "blocked"] as const;
    const buckets = await Promise.all(
      statuses.map((s) =>
        ctx.db
          .query("phaseTasks")
          .withIndex("by_cycle_status", (q: any) => q.eq("cycleId", cycleId).eq("status", s))
          .collect()
      )
    );
    return buckets.flat();
  },
});

/**
 * Assign a task (legacy helper). If setting status=in_progress, also sets a lease.
 */
export const assign = mutation({
  args: {
    taskId: v.id("phaseTasks"),
    agentId: v.string(), // new assignee
    actorAgentId: v.optional(v.string()), // who is making the change (system/ui/agent)
    status: v.optional(v.string()), // optional status transition
    leaseMs: v.optional(v.number()),
  },
  handler: async (ctx, { taskId, agentId, actorAgentId, status, leaseMs }) => {
    const task = await ctx.db.get(taskId);
    if (!task) throw new Error("Task not found");

    const now = nowMs();
    const ttl = leaseMs ?? 20 * 60 * 1000;

    // If currently leased by someone else and not expired, block reassignment (unless system/ui).
    if (
      task.status === "in_progress" &&
      task.leaseOwner &&
      task.leaseOwner !== agentId &&
      task.leaseExpiresAt &&
      task.leaseExpiresAt > now &&
      actorAgentId !== "system" &&
      actorAgentId !== "ui"
    ) {
      throw new Error("Task is leased by another agent");
    }

    const patch: any = {
      assignedAgentId: agentId,
      updatedAt: now,
    };

    if (status) patch.status = status;

    if (status === "in_progress") {
      patch.leaseOwner = agentId;
      patch.leaseExpiresAt = now + ttl;
      patch.attempts = (task.attempts ?? 0) + 1;
      patch.lastError = undefined;
    }

    await ctx.db.patch(taskId, patch);

    await ctx.runMutation(api.events.append, {
      cycleId: task.cycleId,
      taskId,
      agentId: actorAgentId ?? "system",
      type: "task_assigned",
      summary: `Assigned ${task.phase} to ${agentId}${status ? ` (${status})` : ""}`,
      payload: { assignedAgentId: agentId, status: status ?? task.status },
    });

    return await ctx.db.get(taskId);
  },
});

/**
 * Status update:
 * - Sensitive transitions require active lease unless actor is system/ui.
 */
export const setStatus = mutation({
  args: {
    taskId: v.id("phaseTasks"),
    status: v.string(),
    agentId: v.string(), // actor
    summary: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { taskId, status, agentId, summary, error }) => {
    const task = await ctx.db.get(taskId);
    if (!task) throw new Error("Task not found");

    const now = nowMs();

    const sensitive = status === "done" || status === "blocked" || status === "in_progress";
    if (sensitive && agentId !== "system" && agentId !== "ui") {
      assertActiveLease(task, agentId);
    }

    await ctx.db.patch(taskId, {
      status,
      lastError: error ?? task.lastError,
      updatedAt: now,
    });

    await ctx.runMutation(api.events.append, {
      cycleId: task.cycleId,
      taskId,
      agentId,
      type: "task_status",
      summary: summary ?? `Set status to ${status} (${task.phase})`,
      payload: { status, error },
    });

    return await ctx.db.get(taskId);
  },
});

/**
 * Artifact pointer write: strictly lease-protected.
 */
export const addArtifactPointer = mutation({
  args: {
    taskId: v.id("phaseTasks"),
    kind: v.string(),
    path: v.string(),
    agentId: v.string(),
  },
  handler: async (ctx, { taskId, kind, path, agentId }) => {
    const task = await ctx.db.get(taskId);
    if (!task) throw new Error("Task not found");
    assertActiveLease(task, agentId);

    const now = nowMs();
    const pointers = task.artifactPointers ?? [];
    const next = [...pointers, { kind, path }];

    await ctx.db.patch(taskId, {
      artifactPointers: next,
      updatedAt: now,
    });

    await ctx.runMutation(api.events.append, {
      cycleId: task.cycleId,
      taskId,
      agentId,
      type: "artifact_attached",
      summary: `Attached artifact (${kind})`,
      payload: { kind, path },
    });

    return { ok: true };
  },
});

/**
 * Core happy-path handoff:
 * - Must hold lease
 * - Must match cycle.stage
 * - Must be immediate next phase (no skipping)
 * - Marks current done, clears lease
 * - Advances cycle.stage
 * - Ensures next task exists (idempotent)
 */
export const completeAndHandoff = mutation({
  args: {
    taskId: v.id("phaseTasks"),
    agentId: v.string(),
    nextPhase: v.string(),
    nextAssignee: v.string(),
    nextPriority: v.optional(v.number()),
    summary: v.optional(v.string()),
  },
  handler: async (ctx, { taskId, agentId, nextPhase, nextAssignee, nextPriority, summary }) => {
    if (!isPhase(nextPhase)) throw new Error(`Invalid nextPhase: ${nextPhase}`);

    const task = await ctx.db.get(taskId);
    if (!task) throw new Error("Task not found");
    assertActiveLease(task, agentId);

    

    const cycle = await ctx.db.get(task.cycleId);
    assertStageGate(cycle, task);

    assertImmediateNextPhase(task.phase, nextPhase);

    assertImmediateNextPhase(task.phase, nextPhase);

// ADD THIS LINE:
    enforcePhaseOwner(nextPhase, nextAssignee);

    const now = nowMs();

    await ctx.db.patch(taskId, {
      status: "done",
      leaseOwner: undefined,
      leaseExpiresAt: undefined,
      updatedAt: now,
    });

    await ctx.runMutation(api.events.append, {
      cycleId: task.cycleId,
      taskId,
      agentId,
      type: "task_completed",
      summary: summary ?? `Completed ${task.phase}`,
      payload: { phase: task.phase },
    });

    await ctx.db.patch(task.cycleId, {
      stage: nextPhase,
      updatedAt: now,
    });

    await ctx.runMutation(api.events.append, {
      cycleId: task.cycleId,
      agentId: "system",
      type: "phase_advanced",
      summary: `Advanced ${task.phase} -> ${nextPhase}`,
      payload: { from: task.phase, to: nextPhase },
    });

    const nextTaskId = await ensurePhaseTask(ctx, {
      cycleId: task.cycleId as Id<"cycles">,
      phase: nextPhase,
      assignedAgentId: nextAssignee,
      priority: nextPriority ?? 3,
      dependsOn: [taskId as Id<"phaseTasks">],
    });
    
    const nextTask = await ctx.db.get(nextTaskId); // now inferred as Doc<"phaseTasks"> | null
    
    if (nextTask && nextTask.status === "todo" && nextTask.assignedAgentId !== nextAssignee) {
      await ctx.db.patch(nextTaskId, { assignedAgentId: nextAssignee, updatedAt: now });
    }
    

    await ctx.runMutation(api.events.append, {
      cycleId: task.cycleId,
      taskId: nextTaskId,
      agentId: "system",
      type: "handoff_created",
      summary: `Handoff to ${nextAssignee} for ${nextPhase}`,
      payload: { nextPhase, nextAssignee, nextTaskId },
    });

    return { ok: true, nextTaskId };
  },
});

/**
 * Gordon review completion with grade.
 * - Must hold lease
 * - Must be stage-gated (cycle.stage === "review")
 * - Grade S -> finalize for Robin
 * - Grade A/B/C/F -> revise for Alfred
 */
export const completeWithGrade = mutation({
  args: {
    taskId: v.id("phaseTasks"),
    grade: v.union(
      v.literal("S"),
      v.literal("A"),
      v.literal("B"),
      v.literal("C"),
      v.literal("F")
    ),
    agentId: v.string(),
    feedback: v.optional(v.string()),
  },
  handler: async (ctx, { taskId, grade, agentId, feedback }) => {
    const task = await ctx.db.get(taskId);
    if (!task) throw new Error("Task not found");
    assertActiveLease(task, agentId);

    const cycle = await ctx.db.get(task.cycleId);
    assertStageGate(cycle, task);

    if (task.phase !== "review") throw new Error("completeWithGrade only valid for review phase");

    const now = nowMs();

    await ctx.db.patch(taskId, {
      status: "done",
      grade,
      leaseOwner: undefined,
      leaseExpiresAt: undefined,
      updatedAt: now,
    });

    await ctx.runMutation(api.events.append, {
      cycleId: task.cycleId,
      taskId,
      agentId,
      type: "review_completed",
      summary: `Review grade: ${grade}`,
      payload: { grade, feedback },
    });

    if (grade === "S") {
      const nextPhase: Phase = "finalize";
      await ctx.db.patch(task.cycleId, { stage: nextPhase, updatedAt: now });

      const finalizeTaskId = await ensurePhaseTask(ctx, {
        cycleId: task.cycleId,
        phase: nextPhase,
        assignedAgentId: "robin",
        priority: 2,
        dependsOn: [taskId],
      });

      await ctx.runMutation(api.events.append, {
        cycleId: task.cycleId,
        taskId: finalizeTaskId,
        agentId: "system",
        type: "handoff_created",
        summary: "Grade S: handing off to Robin for finalize",
        payload: { nextPhase, nextAssignee: "robin", nextTaskId: finalizeTaskId },
      });

      return { ok: true, nextTaskId: finalizeTaskId };
    }

    const nextPhase: Phase = "revise";
    await ctx.db.patch(task.cycleId, { stage: nextPhase, updatedAt: now });

    const reviseTaskId = await ensurePhaseTask(ctx, {
      cycleId: task.cycleId,
      phase: nextPhase,
      assignedAgentId: "alfred",
      priority: grade === "F" ? 1 : 3,
      dependsOn: [taskId],
    });

    await ctx.runMutation(api.events.append, {
      cycleId: task.cycleId,
      taskId: reviseTaskId,
      agentId: "system",
      type: "orchestration_started",
      summary: `Grade ${grade}: handing off to Alfred for revise`,
      payload: { nextPhase, nextAssignee: "alfred", feedback },
    });

    return { ok: true, nextTaskId: reviseTaskId };
  },
});

/**
 * UI progress: compute per-phase done/total from REAL tasks.
 * This is what fixes "Question 2/2" drift permanently.
 */
export const getCycleProgress = query({
  args: { cycleId: v.id("cycles") },
  handler: async (ctx, { cycleId }) => {
    const statuses = ["todo", "in_progress", "done", "blocked"] as const;
    const buckets = await Promise.all(
      statuses.map((s) =>
        ctx.db
          .query("phaseTasks")
          .withIndex("by_cycle_status", (q: any) => q.eq("cycleId", cycleId).eq("status", s))
          .collect()
      )
    );
    const tasks = buckets.flat();

    const byPhase: Record<string, { done: number; total: number }> = {};
    for (const t of tasks) {
      if (!byPhase[t.phase]) byPhase[t.phase] = { done: 0, total: 0 };
      byPhase[t.phase].total += 1;
      if (t.status === "done") byPhase[t.phase].done += 1;
    }

    const totalDone = Object.values(byPhase).reduce((s, x) => s + x.done, 0);
    const totalAll = Object.values(byPhase).reduce((s, x) => s + x.total, 0);

    return { byPhase, totalDone, totalAll };
  },
});
