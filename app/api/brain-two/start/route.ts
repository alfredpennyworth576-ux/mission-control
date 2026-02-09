import { NextRequest, NextResponse } from "next/server";

const CONVEX_URL = process.env.NEXT_PUBLIC_CONVEX_URL || "https://veracious-chihuahua-761.convex.cloud";
const CONVEX_DEPLOYMENT = process.env.CONVEX_DEPLOYMENT || "dev:veracious-chihuahua-761";

/**
 * POST /api/brain-two/process
 * Create a brain_two processing task in Convex (triggers cron to spawn agent)
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { files, domain = "medicine", scope = "all_sections", reRun = false } = body;

    if (!files || !Array.isArray(files) || files.length === 0) {
      return NextResponse.json({ error: "No files specified" }, { status: 400 });
    }

    // Validate domain
    const validDomains = ["medicine", "trading", "ai", "personal", "research"];
    if (!validDomains.includes(domain)) {
      return NextResponse.json({ error: `Invalid domain: ${domain}` }, { status: 400 });
    }

    // Call Convex mutation via fetch
    const response = await fetch(`${CONVEX_URL}/${CONVEX_DEPLOYMENT}/mutation/brainTwoTasks:create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        args: {
          files,
          domain,
          scope,
        },
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      console.error("Convex mutation failed:", error);
      return NextResponse.json({ error: "Failed to create task in Convex", details: error }, { status: 500 });
    }

    const result = await response.json();
    console.log(`Created brain_two task: ${result.sessionId} for ${files.length} files`);

    return NextResponse.json({
      success: true,
      sessionId: result.sessionId,
      status: "pending",
      totalFiles: files.length,
      message: "Task queued - processing will begin shortly",
    });
  } catch (error) {
    console.error("Error creating brain_two task:", error);
    return NextResponse.json(
      { error: "Failed to create task" },
      { status: 500 }
    );
  }
}

/**
 * GET /api/brain-two/process?sessionId=XXX
 * Poll for task status from Convex
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get("sessionId");

    if (!sessionId) {
      return NextResponse.json({ error: "Missing sessionId" }, { status: 400 });
    }

    // Call Convex query via fetch
    const response = await fetch(
      `${CONVEX_URL}/${CONVEX_DEPLOYMENT}/query/brainTwoTasks:getBySessionId?sessionId=${sessionId}`,
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      }
    );

    if (!response.ok) {
      const error = await response.text();
      console.error("Convex query failed:", error);
      return NextResponse.json({ error: "Failed to fetch task status" }, { status: 500 });
    }

    const task = await response.json();

    if (!task) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    // Map Convex task to response format
    const responseBody = {
      sessionId: task.sessionId,
      status: task.status,
      progress: task.progress,
      totalFiles: task.files.length,
      processedFiles: task.processedFiles,
      currentFile: task.currentFile,
      startedAt: task.startedAt ? new Date(task.startedAt).toISOString() : null,
      completedAt: task.completedAt ? new Date(task.completedAt).toISOString() : null,
      error: task.error,
      results: task.notesCreated !== undefined || task.notesUpdated !== undefined
        ? [
            {
              notesCreated: task.notesCreated || 0,
              notesUpdated: task.notesUpdated || 0,
            },
          ]
        : undefined,
    };

    return NextResponse.json(responseBody);
  } catch (error) {
    console.error("Error fetching brain_two status:", error);
    return NextResponse.json({ error: "Status check failed" }, { status: 500 });
  }
}
