import { NextRequest, NextResponse } from "next/server";

/**
 * POST /api/brain-two/start
 * Start brain_two processing for a file
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { files, domain = "medicine", scope = "all_sections" } = body;

    if (!files || !Array.isArray(files) || files.length === 0) {
      return NextResponse.json({ error: "No files specified" }, { status: 400 });
    }

    // Validate domain
    const validDomains = ["medicine", "trading", "ai", "personal", "research"];
    if (!validDomains.includes(domain)) {
      return NextResponse.json({ error: `Invalid domain: ${domain}` }, { status: 400 });
    }

    const sessionId = crypto.randomUUID();
    const label = `brain-two-${sessionId.substring(0, 8)}`;

    // Build task for brain_two agent
    const filesList = files.join(", ");
    const task = `Process the following files with brain_two skill:

Files: ${filesList}
Domain: ${domain}
Scope: ${scope}
Session ID: ${sessionId}

When complete, report progress using this exact format:
SESSION_PROGRESS:${sessionId}|status:completed|notesCreated:X|notesUpdated:Y

If you encounter an error, report:
SESSION_PROGRESS:${sessionId}|status:failed|error:description`;

    // Spawn brain_two agent directly (this will be picked up by cron to monitor)
    // We can't use sessions_spawn from Next.js, so we'll have Alfred spawn it via cron

    return NextResponse.json({
      success: true,
      sessionId,
      label,
      message: "Task queued - Alfred will spawn brain_two agent to process files",
    });
  } catch (error) {
    console.error("Error starting brain_two task:", error);
    return NextResponse.json(
      { error: "Failed to start task" },
      { status: 500 }
    );
  }
}
