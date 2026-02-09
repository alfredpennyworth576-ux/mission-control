/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as adminAuth from "../adminAuth.js";
import type * as adminTasks from "../adminTasks.js";
import type * as agents from "../agents.js";
import type * as brainTwoActions from "../brainTwoActions.js";
import type * as brainTwoTasks from "../brainTwoTasks.js";
import type * as cleanup from "../cleanup.js";
import type * as comments from "../comments.js";
import type * as cycles from "../cycles.js";
import type * as events from "../events.js";
import type * as http from "../http.js";
import type * as mailbox from "../mailbox.js";
import type * as metrics from "../metrics.js";
import type * as nightfall from "../nightfall.js";
import type * as notifications from "../notifications.js";
import type * as researchIdeas from "../researchIdeas.js";
import type * as tasks from "../tasks.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  adminAuth: typeof adminAuth;
  adminTasks: typeof adminTasks;
  agents: typeof agents;
  brainTwoActions: typeof brainTwoActions;
  brainTwoTasks: typeof brainTwoTasks;
  cleanup: typeof cleanup;
  comments: typeof comments;
  cycles: typeof cycles;
  events: typeof events;
  http: typeof http;
  mailbox: typeof mailbox;
  metrics: typeof metrics;
  nightfall: typeof nightfall;
  notifications: typeof notifications;
  researchIdeas: typeof researchIdeas;
  tasks: typeof tasks;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
