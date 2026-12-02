import { cookies } from "next/headers";
import Link from "next/link";
import { decide } from "./actions";
import { Countdown } from "./countdown";
import { EmailPreviewButton } from "./email-preview";
import { TimezonePicker } from "./timezone-picker";
import { describeIssue } from "@/lib/describe";
import { bodyHtml, marginPx } from "@/lib/richtext";
import { TZ_COOKIE, dateTime, viewerTz } from "@/lib/timezone";
import { currentUser } from "@/lib/auth";
import { accounts } from "@/lib/accounts";
import { deadlines, formatDate, formatPacific, nextWednesday, pacificToday, timingAlert } from "@/lib/schedule";
import { readDb } from "@/lib/store";
import { STAGES, type Issue, type Problem, type Role, type User } from "@/lib/types";
import { AlertBox, ErrorBox, Notice, STAGE_THEME, StageBadge } from "./ui";

// What's waiting on each person, and what they need to do about it.
function todoFor(role: Role, issues: Issue[], now = Date.now()): { issue: Issue; action: string }[] {
  return issues.flatMap((i) => {
    if (role === "operator") {
      if (i.stage === "DRAFT") return [{ issue: i, action: "Finish writing it and submit it for review." }];
      if (i.stage === "CHANGES_REQUESTED") return [{ issue: i, action: "Make Growth Impact Group’s changes and resubmit." }];
      if (i.stage === "APPROVED" && !i.scheduledFor) return [{ issue: i, action: "Approved. Schedule the send." }];
      if (i.stage === "APPROVED" && new Date(i.scheduledFor!).getTime() < now) return [{ issue: i, action: "Its send time has passed. Mark it as sent." }];
      return [];
    }
    // The review team: the Review Agent scores it, then Grace approves it.
    if (i.stage !== "READY_FOR_REVIEW") return [];
    return [
      {
        issue: i,
        action: i.scorecard
          ? "Growth Impact Group: read it, then approve it or ask for changes."
          : "Review Agent: post the scorecard. Growth Impact Group: read it, then approve it or ask for changes.",
      },
    ];
  });
}

export const metadata = { title: "CBI Newsletter System" };

// Group names for the pipeline tabs, left to right in workflow order.
const TAB_LABEL: Record<(typeof STAGES)[number], string> = {
  DRAFT: "Drafts being written",
  READY_FOR_REVIEW: "Waiting for review",
  CHANGES_REQUESTED: "Needs changes",
  APPROVED: "Approved",
  SENT: "Sent",
  HELD: "On hold",
};

// Section headings: twice the body text size.
const SECTION = "text-[2rem] leading-tight font-bold tracking-tight";

// Days until the email launches (its Wednesday send), colored by how close it is.
function countdown(issueDate: string): { label: string; className: string } {
  const [y, m, d] = issueDate.split("-").map(Number);
  const [ty, tm, td] = pacificToday().split("-").map(Number);
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
  if (days < 0) return { label: `Launch date passed ${-days} day${days === -1 ? "" : "s"} ago`, className: "bg-rose-700 text-white" };
  if (days === 0) return { label: "Launches today", className: "bg-rose-600 text-white" };
  if (days === 1) return { label: "1 day to launch", className: "bg-rose-600 text-white" };
  if (days <= 3) return { label: `${days} days to launch`, className: "bg-amber-500 text-white" };
  if (days <= 7) return { label: `${days} days to launch`, className: "bg-amber-100 text-amber-900 ring-1 ring-amber-300" };
  return { label: `${days} days to launch`, className: "bg-slate-100 text-slate-700 ring-1 ring-slate-300" };
}

// "Wednesday, November 25"
function longDate(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(Date.UTC(y, m - 1, d)));
}

// Where an email stands, in plain words.
function statusLine(i: Issue): string {
  switch (i.stage) {
    case "DRAFT":
      return "Still being written, not ready for approval yet";
    case "READY_FOR_REVIEW":
      return i.scorecard ? "Waiting for review: the Review Agent is done, waiting for Growth Impact Group" : "Waiting for review by the Review Agent and Growth Impact Group";
    case "CHANGES_REQUESTED":
      return "Sent back for changes";
    case "APPROVED":
      return i.scheduledFor ? `Approved, scheduled for ${formatPacific(new Date(i.scheduledFor))}` : "Approved, needs to be scheduled";
    case "SENT":
      return "Sent";
    case "HELD":
      return "On hold, won’t send";
  }
}

export default async function PipelinePage({ searchParams }: PageProps<"/">) {
  const [user, db, params] = await Promise.all([currentUser(), readDb(), searchParams]);
  // Grace gets a page with only what needs her approval.
  if (user.role === "approver") return <ApproverHome issues={db.issues} problems={db.problems} params={params} />;
  const issues = [...db.issues].sort((a, b) => b.number - a.number);
  const active = STAGES.find((s) => s.toLowerCase() === params.stage) ?? null;
  const shown = active ? issues.filter((i) => i.stage === active) : issues;
  // The soonest email that hasn't gone out yet.
  const today = pacificToday();
  const upcoming = [...issues]
    .filter((i) => i.issueDate >= today && i.stage !== "SENT" && i.stage !== "HELD")
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate))[0];
  const nextDate = nextWednesday();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-bold tracking-tight">CBI Newsletter System</h1>
          <p className="mt-1 max-w-2xl text-base text-slate-700">
            Where The Pack Leader, CBI K9’s weekly Wednesday email, gets written, reviewed, approved by Growth Impact Group and scheduled to send.
          </p>
        </div>
        {user.role === "operator" && (
          <Link href="/issues/new" className="btn-primary">
            + Start a new email
          </Link>
        )}
      </div>

      <section className={`card ${upcoming ? `border-l-8 ${STAGE_THEME[upcoming.stage].border}` : ""}`}>
        <h2 className={SECTION}>Upcoming newsletter to be uploaded</h2>
        {upcoming ? (
          <div className="mt-3 space-y-3">
            <p className="text-lg font-bold text-slate-800">
              {upcoming.stage === "APPROVED" ? "Next email to go out" : "Next email to be approved"} · goes out {formatDate(upcoming.issueDate)}, 10:00 am Pacific
            </p>
            <Countdown target={(upcoming.scheduledFor ? new Date(upcoming.scheduledFor) : deadlines(upcoming.issueDate).sendAt).toISOString()} />
            <Link href={`/issues/${upcoming.id}`} className="block text-2xl leading-snug hover:underline">
              <span className="font-bold text-slate-500">Subject line:</span> <span className="font-bold">{upcoming.subject || "No subject line yet"}</span>
            </Link>
            <div className="flex flex-wrap items-center gap-3">
              <StageBadge stage={upcoming.stage} />
              <span className="text-base font-semibold text-slate-800">{statusLine(upcoming)}</span>
            </div>
            {timingAlert(upcoming) && <AlertBox alert={timingAlert(upcoming)!} />}
          </div>
        ) : (
          <p className="mt-2 text-base text-slate-600">
            Nothing is planned yet. The next send is Wednesday, {formatDate(nextDate)}.
            {user.role === "operator" && (
              <>
                {" "}
                <Link href="/problems" className="font-semibold text-indigo-600 hover:underline">
                  Pick a subject line idea
                </Link>{" "}
                to start it.
              </>
            )}
          </p>
        )}
      </section>

      <TodoLists user={user} issues={issues} tab={typeof params.todo === "string" ? params.todo : undefined} stage={typeof params.stage === "string" ? params.stage : undefined} />

      <section className="card p-0">
        <div className="px-5 pt-5">
          <h2 className={SECTION}>Emails and broadcasts to be approved</h2>
          <p className="mt-1 text-base text-slate-600">
            Every newsletter, grouped by where it is: from draft, to review, to approved and sent. Pick a group to see only those emails.
          </p>
        </div>
        {/* Tabs are links (?stage=…), so a tab can be bookmarked or shared. */}
        <nav aria-label="Issues by stage" className="flex gap-1 overflow-x-auto border-b border-slate-200 px-3 pt-3">
          {STAGES.map((stage) => (
            <Tab
              key={stage}
              href={`/?stage=${stage.toLowerCase()}`}
              active={active === stage}
              label={TAB_LABEL[stage]}
              count={issues.filter((i) => i.stage === stage).length}
              dot={STAGE_THEME[stage].dot}
              activeClass={STAGE_THEME[stage].tab}
            />
          ))}
          <Tab href="/" active={!active} label="All emails" count={issues.length} activeClass="border-indigo-600 bg-indigo-50 text-indigo-800" />
        </nav>

        <div className="p-4">
          {shown.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">{active ? `Nothing in “${TAB_LABEL[active]}” right now.` : "No emails yet."}</p>
          ) : (
            <ul className="space-y-3">
              {shown.map((i) => (
                <li key={i.id}>
                  <IssueCard issue={i} showStage={!active} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function Tab({ href, active, label, count, dot, activeClass }: { href: string; active: boolean; label: string; count: number; dot?: string; activeClass: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`-mb-px flex shrink-0 items-center gap-2 rounded-t-md border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap ${
        active ? activeClass : "border-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-800"
      }`}
    >
      {dot && <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />}
      {label}
      <span className={`rounded-full px-1.5 text-xs ${active ? "bg-white/80" : "bg-slate-100"}`}>{count}</span>
    </Link>
  );
}

function IssueCard({ issue, showStage }: { issue: Issue; showStage: boolean }) {
  return (
    <div className={`rounded-lg border border-l-4 border-slate-200 bg-white p-4 text-sm shadow-sm ${STAGE_THEME[issue.stage].border}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/issues/${issue.id}`} className="font-bold text-slate-900 hover:underline">
          Pack Leader #{issue.number}
        </Link>
        {showStage && <StageBadge stage={issue.stage} />}
        <span className="text-sm text-slate-500">Goes out {formatDate(issue.issueDate)}</span>
      </div>
      <div className="mt-1.5 text-lg leading-snug">
        <span className="font-bold text-slate-500">Subject line:</span> <span className="font-bold text-slate-900">{issue.subject || "No subject line yet"}</span>
      </div>
      <div className="mt-1 text-base text-slate-600">{statusLine(issue)}</div>
      <EmailToggle issue={issue} />
    </div>
  );
}

// Opens up to show the email itself: subject, preview text and the whole body,
// with the inbox-style preview and a link to the full draft.
function EmailToggle({ issue }: { issue: Issue }) {
  const html = bodyHtml(issue);
  const hasBody = !!issue.body.trim() || !!issue.bodyHtml?.replace(/<[^>]+>/g, "").trim();
  const preview = issue.preheader || issue.body.split("\n").find((l) => l.trim() && !l.trim().startsWith("[")) || "";
  return (
    <details className="group mt-3 rounded-lg ring-1 ring-slate-200">
      <summary className="cursor-pointer list-none px-4 py-2.5 text-base font-semibold text-indigo-700 hover:bg-indigo-50 [&::-webkit-details-marker]:hidden">
        <span className="inline-block transition group-open:rotate-90">▶</span> <span className="group-open:hidden">Show the email</span>
        <span className="hidden group-open:inline">Hide the email</span>
      </summary>
      <div className="space-y-3 border-t border-slate-200 p-4">
        <div className="rounded-lg bg-slate-50 px-4 py-3 text-base ring-1 ring-slate-200">
          <div>
            <span className="font-bold text-slate-500">From:</span> The Pack Leader by CBI K9
          </div>
          <div className="text-lg">
            <span className="font-bold text-slate-500">Subject:</span> <span className="font-bold">{issue.subject || "No subject line yet"}</span>
          </div>
          {preview && (
            <div className="text-slate-600">
              <span className="font-bold text-slate-500">Preview:</span> {preview}
            </div>
          )}
        </div>
        {hasBody ? (
          <div className="rounded-lg bg-white py-4 ring-1 ring-slate-200" style={{ paddingLeft: marginPx(issue.bodyMargin), paddingRight: marginPx(issue.bodyMargin) }}>
            {/* Sanitized on save (lib/sanitize.ts); older plain-text bodies are escaped. */}
            <div className="email-content" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        ) : (
          <p className="text-base text-slate-500">No email text written yet.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <EmailPreviewButton subject={issue.subject} html={html} margin={issue.bodyMargin} label="Email preview" />
          <Link href={`/issues/${issue.id}`} className="btn-secondary">
            Open the draft
          </Link>
        </div>
      </div>
    </details>
  );
}

// Two tabs: the Operator's to-do and Grace's, so each can see what the other is
// waiting on and follow up. Tabs are links (?todo=…) so they work without scripts.
function TodoLists({ user, issues, tab, stage }: { user: User; issues: Issue[]; tab?: string; stage?: string }) {
  const name = (role: Role, fallback: string) => accounts().find((a) => a.role === role)?.name || fallback;
  // Two lists: the Operator's, and the review team's (Review Agent + Grace).
  const people: { role: Role; label: string; tabLabel: string }[] = [
    { role: "operator", label: name("operator", "Frances"), tabLabel: name("operator", "Frances") },
    { role: "approver", label: "the Growth Impact Group review team", tabLabel: "Growth Impact Group review team" },
  ];
  const mine = user.role === "operator" ? people[0] : people[1];
  const current = people.find((p) => p.role === tab) ?? mine;
  const items = todoFor(current.role, issues);
  const isMine = current === mine;

  return (
    <section className="card p-0">
      <div className="px-5 pt-4">
        <h2 className={SECTION}>Action items to be reviewed by</h2>
        <p className="mt-1 text-base text-slate-600">
          What has to happen next for each email, and who has to do it. Use the Growth Impact Group review team tab to see what you’re waiting on and what to follow up on.
        </p>
      </div>
      <nav aria-label="To-do lists" className="mt-3 flex gap-1 border-b border-slate-200 px-3">
        {people.map((p) => {
          const active = p.role === current.role;
          const count = todoFor(p.role, issues).length;
          const q = new URLSearchParams({ ...(p.role === mine.role ? {} : { todo: p.role }), ...(stage ? { stage } : {}) }).toString();
          const href = q ? `/?${q}` : "/";
          const label = p === mine ? `${p.tabLabel} · you` : p.tabLabel;
          return (
            <Link
              key={p.role}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`-mb-px flex items-center gap-2 rounded-t-md border-b-2 px-4 py-2.5 text-sm font-semibold ${
                active ? "border-indigo-600 bg-indigo-50 text-indigo-900" : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              {label}
              <span className={`rounded-full px-2 text-xs ${count ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-500"}`}>{count}</span>
            </Link>
          );
        })}
      </nav>
      <div className="p-4">
        {items.length === 0 ? (
          <p className="py-6 text-center text-base text-slate-500">
            {isMine ? "Nothing waiting on you right now." : `Nothing waiting on ${current.label} right now.`}
          </p>
        ) : (
          <ul className="space-y-3">
            {items.map(({ issue: i, action }) => {
              const d = deadlines(i.issueDate);
              const due = current.role === "operator" && i.stage !== "APPROVED" ? d.submitBy : current.role !== "operator" ? d.approveBy : null;
              const late = due ? due.getTime() < Date.now() : false;
              const launch = countdown(i.issueDate);
              return (
                <li key={i.id} className={`rounded-lg border border-l-4 border-slate-200 bg-white p-4 ${STAGE_THEME[i.stage].border}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-bold text-slate-900">Launches {longDate(i.issueDate)}</span>
                    <span className={`rounded-full px-3 py-1 text-sm font-bold ${launch.className}`}>{launch.label}</span>
                    <StageBadge stage={i.stage} />
                  </div>
                  <div className="mt-3 text-sm text-slate-600">
                    <span className="font-semibold text-slate-800">Mailing list:</span> The Pack Leader
                  </div>
                  <Link href={`/issues/${i.id}`} className="mt-1 block text-lg leading-snug hover:underline">
                    <span className="font-bold text-slate-500">Subject line:</span> <span className="font-bold">{i.subject || "No subject line yet"}</span>
                  </Link>
                  <p className="mt-1 text-sm text-slate-600">
                    <span className="font-semibold text-slate-800">Where it is:</span> {statusLine(i)}.
                  </p>
                  <p className={`mt-2 text-base font-semibold ${late ? "text-rose-800" : "text-slate-900"}`}>
                    <span className="font-bold">To do:</span> {action}
                  </p>
                  <p className={`mt-0.5 text-sm ${late ? "font-semibold text-rose-700" : "text-slate-500"}`}>
                    {due ? (late ? `Overdue: this step was due ${formatPacific(due)}` : `Due ${formatPacific(due)}`) : null}
                    {i.stage === "READY_FOR_REVIEW" && i.submittedAt ? ` · waiting since ${formatPacific(new Date(i.submittedAt))}` : null}
                    {i.stage === "READY_FOR_REVIEW" && i.scorecard ? ` · Reviewer: ${i.scorecard.verdict} (${i.scorecard.valueScore}/10)` : null}
                  </p>
                  <EmailToggle issue={i} />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

// ---------- Grace's view ----------

async function ApproverHome({ issues, problems, params }: { issues: Issue[]; problems: Problem[]; params: Record<string, string | string[] | undefined> }) {
  const tz = viewerTz((await cookies()).get(TZ_COOKIE)?.value, "approver");
  const waiting = issues.filter((i) => i.stage === "READY_FOR_REVIEW").sort((a, b) => a.issueDate.localeCompare(b.issueDate));
  const both = (d: Date) => (tz.id === "America/Los_Angeles" ? `${dateTime(d, tz.id)} Pacific` : `${dateTime(d, tz.id)} ${tz.label} (${dateTime(d, "America/Los_Angeles")} Pacific)`);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-4xl font-bold tracking-tight">CBI Newsletter and Broadcast Approval Dashboard</h1>
        <p className="mt-1 max-w-2xl text-base text-slate-700">
          Read each email, then approve it or ask for changes. Once you approve, Frances schedules it to send at the target time.
        </p>
        <div className="mt-3">
          <TimezonePicker tz={tz} back="/" />
        </div>
      </div>

      <ErrorBox message={typeof params.error === "string" ? params.error : undefined} />
      {params.decided === "approved" && <Notice>Approved. It’s now on Frances’s list to schedule.</Notice>}
      {params.decided === "changes" && <Notice>Sent back to Frances with your changes.</Notice>}

      <section className="space-y-4">
        <h2 className={SECTION}>What needs your approval</h2>
        {waiting.length === 0 ? (
          <div className="card py-10 text-center text-lg text-slate-600">Nothing needs your approval right now. You’ll get an email when something does.</div>
        ) : (
          waiting.map((i) => {
            const d = deadlines(i.issueDate);
            const launch = countdown(i.issueDate);
            const about = describeIssue(i, problems);
            return (
              <article key={i.id} className="card space-y-4 border-l-8 border-l-amber-500">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-3 py-1 text-sm font-bold ${launch.className}`}>{launch.label}</span>
                  <span className="text-sm text-slate-600">
                    Target send: <span className="font-semibold text-slate-900">{both(d.sendAt)}</span>
                  </span>
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-500">Subject line</div>
                  <div className="text-2xl font-bold leading-snug">{i.subject || "No subject line yet"}</div>
                  {about && <p className="mt-2 text-lg text-slate-700">{about}</p>}
                </div>
                {i.scorecard && (
                  <p className="text-base text-slate-700">
                    <span className="font-semibold">Review Agent:</span> {i.scorecard.verdict} ({i.scorecard.valueScore}/10)
                    {i.scorecard.noteForApprover ? ` · ${i.scorecard.noteForApprover}` : ""}
                  </p>
                )}

                <details className="group rounded-lg ring-1 ring-slate-200">
                  <summary className="cursor-pointer list-none px-4 py-3 text-base font-semibold text-indigo-700 [&::-webkit-details-marker]:hidden">
                    <span className="inline-block transition group-open:rotate-90">▶</span> Click here to read the whole email
                  </summary>
                  <div className="border-t border-slate-200 bg-slate-50 py-5" style={{ paddingLeft: marginPx(i.bodyMargin), paddingRight: marginPx(i.bodyMargin) }}>
                    {/* Sanitized on save (lib/sanitize.ts); older plain-text bodies are escaped. */}
                    <div className="email-content" dangerouslySetInnerHTML={{ __html: bodyHtml(i) }} />
                  </div>
                </details>

                <form action={decide} className="space-y-3 border-t border-slate-200 pt-4">
                  <input type="hidden" name="id" value={i.id} />
                  <input type="hidden" name="returnTo" value="/" />
                  <label className="flex items-start gap-2 text-base">
                    <input type="checkbox" name="confirm" value="yes" className="mt-1.5 h-4 w-4" />
                    I’ve read the whole email.
                  </label>
                  <div className="flex flex-wrap gap-3">
                    <button name="kind" value="APPROVED" className="btn-success px-6 py-3 text-base">
                      Approve, ready to send
                    </button>
                  </div>
                  <details className="group">
                    <summary className="cursor-pointer list-none text-base font-semibold text-slate-700 [&::-webkit-details-marker]:hidden">
                      <span className="inline-block transition group-open:rotate-90">▶</span> Make changes instead
                    </summary>
                    <div className="mt-2 space-y-2">
                      <textarea name="notes" rows={3} className="input" placeholder="What should Frances change?" />
                      <button name="kind" value="CHANGES" className="btn-secondary">
                        Send back for changes
                      </button>
                    </div>
                  </details>
                  <p className="text-sm text-slate-500">
                    Please decide by {both(d.approveBy)}.{" "}
                    <Link href={`/issues/${i.id}`} className="text-indigo-600 hover:underline">
                      Open the full approval page
                    </Link>
                  </p>
                </form>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
