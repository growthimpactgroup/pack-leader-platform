import "server-only";
import { generateDraft, suggestTones, TONES, type GeneratedDraft } from "./generate-draft";
import { sanitizeEmailHtml } from "./sanitize";
import { readDb, updateDb } from "./store";
import type { DraftVersion, Issue, Problem } from "./types";

// Shared by the ideas page and the weekly cron: writes the full email for an idea.

export const currentVersion = (p: Problem): DraftVersion | undefined => p.draft?.versions.at(-1);

export function defaultTone(p: Problem): string {
  const id = suggestTones(p)[0]?.id ?? "friendly";
  const t = TONES.find((x) => x.id === id)!;
  return `${t.label}: ${t.hint}`;
}

export function toVersion(d: GeneratedDraft, kind: DraftVersion["kind"], tone: string, by: string, note?: string): DraftVersion {
  return {
    subject: d.subject,
    altSubjects: d.altSubjects,
    preheader: d.preheader,
    openingLine: d.openingLine,
    bodyHtml: sanitizeEmailHtml(d.bodyHtml),
    sources: d.sources,
    metaDescription: d.metaDescription,
    keywords: d.keywords,
    writerNotes: d.writerNotes,
    kind,
    note,
    tone,
    at: new Date().toISOString(),
    by,
  };
}

// The whole email, start to finish, with the manual's fixed lines.
export function fullEmailHtml(v: DraftVersion): string {
  return sanitizeEmailHtml(
    `<p>${escape(v.openingLine || "[OPENING LINE]")}</p>` +
      v.bodyHtml +
      `<p>This is one of the problems the CBI dashboard was built to solve.</p>` +
      `<p>- The CBI K9 team</p>` +
      `<p>P.S. Not a CBI client yet? Book a 15-minute call: [BOOKING LINK]</p>`,
  );
}
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function writeDraftFor(id: string, by: string, tone?: string, notes = ""): Promise<void> {
  const p = (await readDb()).problems.find((x) => x.id === id);
  if (!p) throw new Error("That idea no longer exists.");
  const useTone = tone || defaultTone(p);
  const d = await generateDraft(p, useTone, notes);
  await updateDb((db) => {
    const live = db.problems.find((x) => x.id === id);
    if (!live) return;
    for (const s of d.sources) if (!live.references.some((r) => r.url === s.url)) live.references.push(s);
    live.draft = { versions: [toVersion(d, "written", useTone, by)] };
    live.updatedAt = new Date().toISOString();
  });
}

// The step-by-step tracker shown on each idea, like a delivery progress bar.
export type Step = { label: string; detail?: string; state: "done" | "current" | "todo" | "problem" };

export function draftSteps(p: Problem, issues: Issue[]): Step[] {
  const d = p.draft;
  const v = d?.versions.at(-1);
  const issue = d?.issueId ? issues.find((i) => i.id === d.issueId) : undefined;
  const adjusted = d?.versions.some((x) => x.kind === "adjusted");
  const verified = v?.kind === "verified";
  const approvedByFrances = !!d?.approvedAt && !!issue;
  const gig = issue?.stage;
  const gigDone = gig === "APPROVED" || gig === "SENT";
  const steps: Step[] = [
    { label: "Draft written", state: v ? "done" : "current" },
    { label: "Adjustments", detail: adjusted ? "Done" : "Optional", state: adjusted || verified || approvedByFrances ? "done" : v ? "current" : "todo" },
    { label: "Statistics verified", state: verified || approvedByFrances ? "done" : v ? (adjusted ? "current" : "todo") : "todo" },
    { label: "Approved by Frances", state: approvedByFrances ? "done" : verified ? "current" : "todo" },
    {
      label: "Growth Impact Group approval",
      detail: gig === "CHANGES_REQUESTED" ? "Asked for changes" : gig === "HELD" ? "On hold" : undefined,
      state: gigDone ? "done" : gig === "CHANGES_REQUESTED" || gig === "HELD" ? "problem" : approvedByFrances ? "current" : "todo",
    },
    { label: gig === "SENT" ? "Sent" : "Ready to go", state: gigDone ? "done" : "todo" },
  ];
  return steps;
}
