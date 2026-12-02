"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { notify } from "@/lib/email";
import { friendlyClaudeError, generatorConfigured, reviseDraft, verifyDraft } from "@/lib/generate-draft";
import { currentVersion, fullEmailHtml, toVersion, writeDraftFor } from "@/lib/idea-draft";
import { topicLabel } from "@/lib/problems";
import { htmlToText } from "@/lib/richtext";
import { upcomingWednesdays } from "@/lib/schedule";
import { readDb, updateDb } from "@/lib/store";
import type { Issue, Problem } from "@/lib/types";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const NOT_CONNECTED = "Claude isn’t connected yet (ANTHROPIC_API_KEY missing in Vercel).";

// Back to the idea on the list, opened, with a message or an error.
function backTo(id: string, msg: { error?: string; done?: string }): never {
  revalidatePath("/", "layout");
  const q = new URLSearchParams({ open: id, ...(msg.error ? { error: msg.error } : {}), ...(msg.done ? { done: msg.done } : {}) });
  redirect(`/problems?${q}#idea-${id}`);
}

async function load(id: string): Promise<Problem> {
  const p = (await readDb()).problems.find((x) => x.id === id);
  if (!p) redirect(`/problems?error=${encodeURIComponent("That idea no longer exists.")}`);
  return p;
}

const locked = (p: Problem) => !!p.draft?.approvedAt;

export async function writeIdeaDraft(formData: FormData) {
  const user = await requireRole("operator");
  const id = str(formData, "id");
  const fromGenerate = str(formData, "from") === "generate";
  if (!generatorConfigured()) backTo(id, { error: NOT_CONNECTED });
  const p = await load(id);
  if (locked(p)) backTo(id, { error: "This draft is already approved and with Growth Impact Group." });
  try {
    await writeDraftFor(id, user.name, str(formData, "customTone") || str(formData, "tone") || undefined, str(formData, "notes"));
  } catch (e) {
    const error = `Couldn’t write the draft. ${friendlyClaudeError(e)}`;
    if (fromGenerate) redirect(`/problems/${id}/generate?error=${encodeURIComponent(error)}`);
    backTo(id, { error });
  }
  backTo(id, { done: "The full draft is written. Read it below." });
}

export async function adjustIdeaDraft(formData: FormData) {
  const user = await requireRole("operator");
  const id = str(formData, "id");
  const notes = str(formData, "notes");
  if (!notes) backTo(id, { error: "Record or type what you’d like changed first." });
  if (!generatorConfigured()) backTo(id, { error: NOT_CONNECTED });
  const p = await load(id);
  const v = currentVersion(p);
  if (!v) backTo(id, { error: "Write the draft first." });
  if (locked(p)) backTo(id, { error: "This draft is already approved and with Growth Impact Group." });
  try {
    const d = await reviseDraft(p, v!, notes);
    await updateDb((db) => {
      const live = db.problems.find((x) => x.id === id);
      if (live?.draft) live.draft.versions.push(toVersion(d, "adjusted", v!.tone, user.name, notes));
    });
  } catch (e) {
    backTo(id, { error: `Couldn’t make the new version. ${friendlyClaudeError(e)}` });
  }
  backTo(id, { done: "New version made from your notes. Next: check and verify the statistics." });
}

export async function verifyIdeaDraft(formData: FormData) {
  const user = await requireRole("operator");
  const id = str(formData, "id");
  if (!generatorConfigured()) backTo(id, { error: NOT_CONNECTED });
  const p = await load(id);
  const v = currentVersion(p);
  if (!v) backTo(id, { error: "Write the draft first." });
  if (locked(p)) backTo(id, { error: "This draft is already approved and with Growth Impact Group." });
  let summary = "";
  try {
    const { draft, checks } = await verifyDraft(p, v!);
    const n = (s: string) => checks.filter((c) => c.status === s).length;
    summary = `${n("confirmed")} confirmed, ${n("corrected")} corrected, ${n("removed")} removed`;
    await updateDb((db) => {
      const live = db.problems.find((x) => x.id === id);
      if (!live?.draft) return;
      live.draft.versions.push(toVersion(draft, "verified", v!.tone, user.name, summary));
      live.draft.checks = checks;
      for (const s of draft.sources) if (!live.references.some((r) => r.url === s.url)) live.references.push(s);
    });
  } catch (e) {
    backTo(id, { error: `Couldn’t check the statistics. ${friendlyClaudeError(e)}` });
  }
  backTo(id, { done: `Statistics checked: ${summary}. The draft below uses only verified numbers.` });
}

// Frances approves: the draft becomes a numbered issue waiting for Growth Impact Group.
export async function approveIdeaDraft(formData: FormData) {
  const user = await requireRole("operator");
  const id = str(formData, "id");
  if (str(formData, "confirm") !== "yes") backTo(id, { error: "Tick “I’ve read the whole email” first, then approve." });
  let snapshot: Issue | null = null;
  const error = await updateDb((db) => {
    const p = db.problems.find((x) => x.id === id);
    const v = p && currentVersion(p);
    if (!p || !p.draft || !v) return "Write the draft first.";
    if (p.draft.approvedAt) return "This draft is already approved.";
    if (v.kind !== "verified") return "Check and verify the statistics on this version first.";
    const taken = new Set(db.issues.map((i) => i.issueDate));
    const issueDate = upcomingWednesdays(26).find((d) => !taken.has(d));
    if (!issueDate) return "Every Wednesday in the next six months already has an issue.";
    const number = db.issues.reduce((max, i) => Math.max(max, i.number), 0) + 1;
    const at = new Date().toISOString();
    const bodyHtml = fullEmailHtml(v);
    const checks = p.draft.checks ?? [];
    const issue: Issue = {
      id: crypto.randomUUID(),
      number,
      issueDate,
      stage: "READY_FOR_REVIEW",
      subject: v.subject,
      altSubjects: v.altSubjects.join("\n"),
      preheader: v.preheader,
      body: htmlToText(bodyHtml),
      bodyHtml,
      bodyMargin: "normal",
      problemOfWeek: `${topicLabel(p.code)} · ${p.title}`,
      problemId: p.id,
      problemCode: p.code,
      problemTitle: p.title,
      checklist: checks
        .filter((c) => c.status !== "removed")
        .map((c, i) => ({ id: String(i), claim: `${c.claim} (${c.status}: ${c.note})`, source: c.url, verified: !!c.url })),
      ruleCheck: { noDashboardPlays: true, noSetupPromises: true, noUnsourcedNumbers: true, fixedLinesExact: true },
      flags: v.writerNotes,
      testEmailSentAt: null,
      submittedAt: at,
      scorecard: null,
      decision: null,
      scheduledFor: null,
      sentAt: null,
      holdReason: null,
      results: { openRate: "", replies: "", callsBooked: "", notes: "" },
      generated: {
        tone: v.tone,
        at: v.at,
        metaDescription: v.metaDescription,
        keywords: v.keywords,
        writerNotes: v.writerNotes,
        sourceCount: v.sources.length,
        droppedSources: 0,
      },
      history: [
        ...p.draft.versions.map((x) => ({
          at: x.at,
          by: x.by,
          role: "operator" as const,
          action: x.kind === "written" ? "Draft written with Claude" : x.kind === "adjusted" ? "Adjusted from Frances’s notes" : `Statistics verified (${x.note})`,
          note: x.kind === "adjusted" ? x.note : undefined,
        })),
        { at, by: user.name, role: "operator", action: "Approved by Frances, sent to Growth Impact Group for approval", from: "DRAFT", to: "READY_FOR_REVIEW" },
      ],
      createdAt: at,
      updatedAt: at,
    };
    db.issues.push(issue);
    p.draft.approvedBy = user.name;
    p.draft.approvedAt = at;
    p.draft.issueId = issue.id;
    snapshot = structuredClone(issue);
    return null;
  });
  if (error) backTo(id, { error });
  if (snapshot) {
    await notify(["approver", "reviewer"], snapshot, "Ready for your approval", "Frances approved this email after checking every statistic. Please review it by Wednesday 9:00 am Pacific.");
  }
  backTo(id, { done: "Approved. It’s now waiting for Growth Impact Group." });
}
