// Shapes for the Pack Leader approval workflow. Stage names and packet
// sections follow the Operating Manual v2.0 (section 7 and Appendix A5).

export const STAGES = [
  "DRAFT",
  "READY_FOR_REVIEW",
  "CHANGES_REQUESTED",
  "APPROVED",
  "SENT",
  "HELD",
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  DRAFT: "Draft being written",
  READY_FOR_REVIEW: "Waiting for review",
  CHANGES_REQUESTED: "Needs changes",
  APPROVED: "Approved",
  SENT: "Sent",
  HELD: "On hold",
};

// Stages where the Operator can still edit the packet. Approved is locked
// (reopening it needs approval again) and Sent is locked so the archive
// matches what went out.
export const EDITABLE_STAGES: readonly Stage[] = ["DRAFT", "READY_FOR_REVIEW", "CHANGES_REQUESTED", "HELD"];

export type Role = "operator" | "reviewer" | "approver";

export const ROLE_LABEL: Record<Role, string> = {
  operator: "Writes and schedules",
  reviewer: "Reviewer",
  approver: "Gives final approval",
};

export type User = { role: Role; name: string };

export type ChecklistItem = {
  id: string;
  claim: string;
  source: string;
  verified: boolean; // Operator opened and read the source
};

export type RuleCheck = {
  noDashboardPlays: boolean;
  noSetupPromises: boolean;
  noUnsourcedNumbers: boolean;
  fixedLinesExact: boolean;
};

export type Verdict = "PASS" | "FIX" | "BLOCK";

export type Scorecard = {
  verdict: Verdict;
  valueScore: number; // out of 10
  requiredFixes: string;
  noteForApprover: string;
  postedBy: string;
  postedAt: string;
};

export type Decision = {
  kind: "APPROVED" | "CHANGES";
  text: string; // the written record, e.g. "APPROVED — Pack Leader #3 — 2026-11-18 — Grace"
  notes: string;
  by: string;
  at: string;
};

export type SendResults = {
  openRate: string;
  replies: string;
  callsBooked: string;
  notes: string;
};

export type HistoryEvent = {
  at: string;
  by: string;
  role: Role;
  action: string;
  from?: Stage;
  to?: Stage;
  note?: string;
};

export type Issue = {
  id: string;
  number: number;
  issueDate: string; // planned Wednesday, YYYY-MM-DD
  stage: Stage;
  subject: string;
  altSubjects: string;
  body: string; // plain-text copy, used by the checks
  bodyHtml?: string; // formatted body from the editor (absent on older issues)
  bodyMargin?: "narrow" | "normal" | "wide";
  problemOfWeek: string;
  // Link back to the Problem Bank entry this issue was drafted from. The code
  // and title are kept so the link still reads correctly if the problem is deleted.
  problemId?: string;
  problemCode?: string;
  problemTitle?: string;
  preheader?: string; // inbox preview text; falls back to the first line of the body
  // Set when the draft was written by "Generate draft" (lib/generate-draft.ts).
  generated?: { tone: string; at: string; metaDescription: string; keywords: string[]; writerNotes: string; sourceCount: number; droppedSources: number };
  checklist: ChecklistItem[];
  ruleCheck: RuleCheck;
  flags: string;
  testEmailSentAt: string | null;
  submittedAt: string | null;
  scorecard: Scorecard | null;
  decision: Decision | null;
  scheduledFor: string | null; // ISO instant
  scheduledEmailId?: string | null; // demo mode: the Resend email scheduled for that time
  sentAt: string | null;
  holdReason: string | null;
  results: SendResults;
  history: HistoryEvent[];
  createdAt: string;
  updatedAt: string;
};

export type RunLogEntry = {
  id: string;
  date: string;
  issueNumber: number | null;
  stage: string;
  done: string;
  next: string;
  by: string;
};

export type Reference = { label: string; url: string };

// A possible subject for the email list ("Email Topic Ideas" on screen; the
// manual calls this the Problem Bank). Stored as "problems" for older data.
export type TopicContext = {
  overlooked?: string; // what owners aren't paying attention to
  whyNow?: string; // why they care about it right now
  stat?: string; // the one sourced number that backs it up, in one sentence
  searchPhrases?: string; // 2–3 phrases people search for, comma or line separated (for ranking)
};

// Live search interest for an idea's search phrases (lib/trends.ts).
export type TrendCheck = {
  checkedAt: string;
  direction: "rising" | "steady" | "falling" | "no-data";
  change: number | null; // % change, last 4 weeks vs the 8 weeks before
  phrases: { phrase: string; change: number | null }[];
};

// Claude's rating of the subject line (lib/ai-rating.ts).
export type SubjectRating = { score: number; reason: string; forTitle: string; ratedAt: string };

// The finished email drafted for an idea, before it becomes a numbered issue.
// It moves through: written → adjusted (optional) → statistics verified →
// approved by Frances (an issue is created and sent to Growth Impact Group).
export type DraftVersion = {
  subject: string;
  altSubjects: string[];
  preheader: string;
  openingLine: string;
  bodyHtml: string; // main body only; the fixed lines are added around it
  sources: Reference[];
  metaDescription: string;
  keywords: string[];
  writerNotes: string;
  kind: "written" | "adjusted" | "verified";
  note?: string; // the adjustment notes, for "adjusted"
  tone: string;
  at: string;
  by: string;
};

export type StatCheckResult = { claim: string; status: "confirmed" | "corrected" | "removed"; note: string; url: string };

export type IdeaDraft = {
  versions: DraftVersion[]; // oldest first; the last one is current
  checks?: StatCheckResult[]; // from the latest "Check and verify statistics"
  approvedBy?: string; // Frances's approval; set when the issue is created
  approvedAt?: string;
  issueId?: string;
};

export type Problem = TopicContext & {
  draft?: IdeaDraft;
  trend?: TrendCheck;
  aiRating?: SubjectRating;
  id: string;
  code: string; // unique ID, e.g. PB-007 (shown as "Topic 7")
  title: string; // the subject line idea
  body: string; // extra detail (optional)
  references: Reference[];
  notes: string; // extra context for whoever drafts it
  source: string; // "Added by hand" or the PDF it came from
  createdAt: string;
  createdBy: string;
  updatedAt: string;
};

// A PDF that has been split into problems but not yet added to the bank.
export type PendingImport = {
  id: string;
  fileName: string;
  createdAt: string;
  createdBy: string;
  items: (TopicContext & { title: string; body: string; references: Reference[]; notes?: string })[];
  otherLinks?: string[]; // links in the PDF that weren't next to a problem's text
};

export type Db = {
  issues: Issue[];
  runLog: RunLogEntry[];
  problems: Problem[];
  problemSeq: number; // last PB number handed out; never reused, even after a delete
  imports: PendingImport[];
};
