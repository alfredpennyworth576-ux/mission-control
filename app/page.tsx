"use client";

import { useMemo, useState } from "react";
import { ConvexProvider, ConvexReactClient, useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";

const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

function slugify(input: string) {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function HomeInner() {
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);

  const cycles = useQuery(api.cycles.listRecent, { limit: 25 });

  const selected = useMemo(() => {
    if (!cycles || !selectedCycleId) return null;
    return cycles.find((c) => c._id === selectedCycleId) ?? null;
  }, [cycles, selectedCycleId]);

  const tasks = useQuery(
    api.tasks.listByCycle,
    selected ? { cycleId: selected._id } : "skip"
  );

  const events = useQuery(
    api.events.listByCycle,
    selected ? { cycleId: selected._id, limit: 120 } : "skip"
  );

  const metrics = useQuery(
    api.metrics.getLatest,
    selected ? { cycleId: selected._id } : "skip"
  );

  const createCycle = useMutation(api.cycles.createWithInitialTask);
  const setTaskStatus = useMutation(api.tasks.setStatus);
  const recordPresence = useMutation(api.agents.upsertPresence);

  const autoRootPath = useMemo(() => {
    const s = slugify(slug || title);
    return s ? `/home/ubuntu/clawd/research/${s}` : "/home/ubuntu/clawd/research/<slug>";
  }, [slug, title]);

  return (
    <main style={{ padding: 24, maxWidth: 1100, margin: "0 auto" }}>
      <h1 style={{ fontSize: 28, fontWeight: 800 }}>Mission Control</h1>

      <section style={{ marginTop: 16, border: "1px solid #ddd", borderRadius: 12, padding: 14 }}>
        <div style={{ fontWeight: 700, marginBottom: 10 }}>Create research cycle</div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ fontSize: 12, opacity: 0.8 }}>Title</span>
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (!slug) setSlug(slugify(e.target.value));
              }}
              placeholder="Example: AI for chest x-ray triage"
              style={{ padding: 10, border: "1px solid #ccc", borderRadius: 10 }}
            />
          </label>

          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ fontSize: 12, opacity: 0.8 }}>Slug</span>
            <input
              value={slug}
              onChange={(e) => setSlug(slugify(e.target.value))}
              placeholder="ai-chest-xray-triage"
              style={{ padding: 10, border: "1px solid #ccc", borderRadius: 10 }}
            />
          </label>
        </div>

        <div style={{ marginTop: 10, fontSize: 12, opacity: 0.85 }}>
          Root path (local artifacts): <code>{autoRootPath}</code>
        </div>

        <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button
            onClick={async () => {
              const s = slugify(slug || title);
              if (!s || !title.trim()) return;

              const id = await createCycle({
                slug: s,
                title: title.trim(),
                rootPath: `/home/ubuntu/clawd/research/${s}`,
                createdByAgentId: "main",
              });

              setSelectedCycleId(String(id));
              setTitle("");
              setSlug("");
            }}
            style={{ padding: "10px 14px", borderRadius: 10, border: "1px solid #ccc" }}
          >
            Create cycle + default phases
          </button>

          <button
            onClick={() =>
              recordPresence({
                agentId: "main",
                displayName: "Alfred",
                role: "orchestrator",
                status: "working",
                currentCycleId: selected ? selected._id : undefined,
                currentTaskId: undefined,
              })
            }
            style={{ padding: "10px 14px", borderRadius: 10, border: "1px solid #ccc" }}
          >
            Mark Alfred working
          </button>

          <button
            onClick={() =>
              recordPresence({
                agentId: "lucius",
                displayName: "Lucius",
                role: "research",
                status: "working",
                currentCycleId: selected ? selected._id : undefined,
                currentTaskId: undefined,
              })
            }
            style={{ padding: "10px 14px", borderRadius: 10, border: "1px solid #ccc" }}
          >
            Mark Lucius working
          </button>
        </div>
      </section>

      <section style={{ marginTop: 18, display: "grid", gridTemplateColumns: "360px 1fr", gap: 14 }}>
        <div style={{ border: "1px solid #ddd", borderRadius: 12, padding: 14 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Cycles</div>
          <div style={{ display: "grid", gap: 8 }}>
            {(cycles ?? []).map((c) => (
              <button
                key={c._id}
                onClick={() => setSelectedCycleId(c._id)}
                style={{
                  textAlign: "left",
                  padding: 10,
                  borderRadius: 10,
                  border: "1px solid #ddd",
                  background: selectedCycleId === c._id ? "#f3f3f3" : "white",
                }}
              >
                <div style={{ fontWeight: 700 }}>{c.title}</div>
                <div style={{ fontSize: 12, opacity: 0.75 }}>
                  {c.slug} • {c.status} • stage {c.stage ?? "n/a"}
                </div>
              </button>
            ))}
            {!cycles?.length && <div style={{ fontSize: 12, opacity: 0.7 }}>No cycles yet.</div>}
          </div>
        </div>

        <div style={{ display: "grid", gap: 14 }}>
          <div style={{ border: "1px solid #ddd", borderRadius: 12, padding: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>Selected cycle</div>
            {!selected && <div style={{ fontSize: 12, opacity: 0.7 }}>Select a cycle.</div>}
            {selected && (
              <div style={{ display: "grid", gap: 6 }}>
                <div style={{ fontWeight: 800, fontSize: 18 }}>{selected.title}</div>
                <div style={{ fontSize: 12, opacity: 0.8 }}>
                  slug <code>{selected.slug}</code>
                </div>
                <div style={{ fontSize: 12, opacity: 0.8 }}>
                  rootPath <code>{selected.rootPath}</code>
                </div>
                <div style={{ fontSize: 12, opacity: 0.8 }}>
                  RS {metrics?.RS_latest?.toFixed?.(3) ?? "n/a"} • QE{" "}
                  {metrics?.QE_latest?.toFixed?.(3) ?? "n/a"}
                </div>
              </div>
            )}
          </div>

          <div style={{ border: "1px solid #ddd", borderRadius: 12, padding: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Phase tasks</div>
            {!selected && <div style={{ fontSize: 12, opacity: 0.7 }}>Select a cycle.</div>}
            {selected && (
              <div style={{ display: "grid", gap: 10 }}>
                {(tasks ?? []).map((t) => (
                  <div
                    key={t._id}
                    style={{ border: "1px solid #eee", borderRadius: 12, padding: 12 }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                      <div>
                        <div style={{ fontWeight: 800 }}>{t.phase}</div>
                        <div style={{ fontSize: 12, opacity: 0.75 }}>
                          status {t.status} • priority {t.priority} • assignee{" "}
                          {t.assignedAgentId ?? "unassigned"}
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          onClick={() =>
                            setTaskStatus({
                              taskId: t._id,
                              status: "in_progress",
                              agentId: "main",
                              summary: `Started ${t.phase}`,
                            })
                          }
                          style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #ccc" }}
                        >
                          Start
                        </button>
                        <button
                          onClick={() =>
                            setTaskStatus({
                              taskId: t._id,
                              status: "done",
                              agentId: "main",
                              summary: `Completed ${t.phase}`,
                            })
                          }
                          style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #ccc" }}
                        >
                          Done
                        </button>
                        <button
                          onClick={() =>
                            setTaskStatus({
                              taskId: t._id,
                              status: "blocked",
                              agentId: "main",
                              summary: `Blocked ${t.phase}`,
                            })
                          }
                          style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #ccc" }}
                        >
                          Block
                        </button>
                      </div>
                    </div>

                    {t.artifactPointers?.length ? (
                      <div style={{ marginTop: 10, fontSize: 12 }}>
                        <div style={{ fontWeight: 700, marginBottom: 6 }}>Artifacts</div>
                        <ul style={{ margin: 0, paddingLeft: 18 }}>
                          {t.artifactPointers.map((a, idx) => (
                            <li key={`${a.kind}-${idx}`}>
                              <code>{a.kind}</code> → <code>{a.path}</code>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ))}
                {!tasks?.length && <div style={{ fontSize: 12, opacity: 0.7 }}>No tasks.</div>}
              </div>
            )}
          </div>

          <div style={{ border: "1px solid #ddd", borderRadius: 12, padding: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Activity feed</div>
            {!selected && <div style={{ fontSize: 12, opacity: 0.7 }}>Select a cycle.</div>}
            {selected && (
              <div style={{ display: "grid", gap: 8 }}>
                {(events ?? []).map((e) => (
                  <div
                    key={e._id}
                    style={{ border: "1px solid #eee", borderRadius: 10, padding: 10 }}
                  >
                    <div style={{ fontSize: 12, opacity: 0.7 }}>
                      {new Date(e.createdAt).toLocaleString()} • {e.agentId} • {e.type}
                    </div>
                    <div style={{ fontWeight: 700 }}>{e.summary}</div>
                  </div>
                ))}
                {!events?.length && <div style={{ fontSize: 12, opacity: 0.7 }}>No events.</div>}
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}

export default function Home() {
  return (
    <ConvexProvider client={convex}>
      <HomeInner />
    </ConvexProvider>
  );
}
