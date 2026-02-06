import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { api } from "./_generated/api";

const http = httpRouter();

function isAuthed(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const token = auth.replace("Bearer ", "");
  return process.env.MISSION_CONTROL_TOKEN && token === process.env.MISSION_CONTROL_TOKEN;
}

http.route({
  path: "/mail",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    if (!isAuthed(req)) return new Response("Unauthorized", { status: 401 });

    const { toAgentId, fromAgentId, cycleId, subject, body, correlationId } = await req.json();

    const id = await ctx.runMutation(api.mailbox.send, {
      toAgentId,
      fromAgentId,
      cycleId,
      subject,
      body,
      correlationId,
    });

    return new Response(JSON.stringify({ ok: true, id }), {
      headers: { "content-type": "application/json" },
    });
  }),
});

export default http;
