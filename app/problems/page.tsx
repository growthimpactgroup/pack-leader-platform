import Link from "next/link";
import { ConfirmButton } from "@/app/confirm-button";
import { createDraftFromProblem, deleteProblem, fillSuggestedPhrases, rateSubjectLinesNow, refreshTrendsNow, uploadProblemsPdf } from "@/app/problem-actions";
import { ratingConfigured } from "@/lib/ai-rating";
import { trendsConfigured, trendsProvider } from "@/lib/trends";
import { formatPacific } from "@/lib/schedule";
import { ErrorBox, Notice, ProblemStatusBadge, STAGE_THEME } from "@/app/ui";
import { currentUser } from "@/lib/auth";
import { problemStatus, splitPhrases, suggestedPhrasesFor, topicLabel } from "@/lib/problems";
import { rankIdeas } from "@/lib/rank";
import { pacificToday } from "@/lib/schedule";
import { STAGES, type Problem, type Stage } from "@/lib/types";
import { readDb } from "@/lib/store";
import { adjustIdeaDraft, approveIdeaDraft, verifyIdeaDraft, writeIdeaDraft } from "@/app/idea-draft-actions";
import { PendingButton } from "@/app/pending-button";
import { currentVersion, draftSteps, fullEmailHtml } from "@/lib/idea-draft";
import { DraftTracker } from "./draft-tracker";
import { VoiceNotes } from "./voice-notes";

export const metadata = { title: "Subject line and content ideas — CBI Newsletter" };
// Writing, adjusting and checking a draft with Claude can take a minute or two.
export const maxDuration = 300;

const VERSION_LABEL = { written: "Written by Claude", adjusted: "Adjusted from your notes", verified: "Statistics verified" } as const;

// One short line on why an idea sits where it does: its strongest points only.
function rankLine(reasons: string[]): string {
  const strong = reasons
    .filter((r) => !/^(Trends:|Past results:|Not used yet|Already|General small-business|Older source|Subject line could)/.test(r))
    .map((r) => r.replace(/^Claude rates the subject line (\d+)\/10:.*$/, "Claude rates the subject line $1/10").replace(/ \(.*?\)$/, (m) => (/\d{4}/.test(m) ? m : "")));
  return (strong.length ? strong.slice(0, 3) : ["Lower on trends, timing and source freshness than the ideas above"]).join(" · ");
}

const TAB_LABEL: Record<Stage, string> = {
  DRAFT: "Drafts being written",
  READY_FOR_REVIEW: "Waiting for review",
  CHANGES_REQUESTED: "Needs changes",
  APPROVED: "Approved",
  SENT: "Sent",
  HELD: "On hold",
};

// Same groups and words as the pipeline on the home page, plus ideas not used yet.
const FILTERS: { value: string; label: string; dot?: string }[] = [
  { value: "new", label: "Not used yet" },
  ...STAGES.map((st) => ({ value: st.toLowerCase(), label: TAB_LABEL[st], dot: STAGE_THEME[st].dot })),
  { value: "", label: "All ideas" },
];

export default async function ProblemBankPage({ searchParams }: PageProps<"/problems">) {
  const [user, db, params] = await Promise.all([currentUser(), readDb(), searchParams]);
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const filter = typeof params.filter === "string" ? params.filter : "";
  const operator = user.role === "operator";

  const all = [...db.problems]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((p) => ({ p, status: problemStatus(p, db.issues) }));
  // Rank every idea; the list is shown best-ranked first.
  const ranks = rankIdeas(all.map(({ p, status }) => ({ p, stage: status.stage })), Number(pacificToday().slice(5, 7)), db.issues);
  const canFill = user.role === "operator" && db.problems.some((p) => !p.searchPhrases?.trim() && suggestedPhrasesFor(p.title));
  const shown = all.filter(({ p, status }) => {
    if (q && !`${topicLabel(p.code)} ${p.title} ${p.overlooked ?? ""} ${p.whyNow ?? ""} ${p.stat ?? ""} ${p.body}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === "new") return status.stage === null;
    if (filter) return status.stage?.toLowerCase() === filter;
    return true;
  });
  // Best-ranked first.
  shown.sort((a, b) => (ranks.get(a.p.id)?.rank ?? 1e9) - (ranks.get(b.p.id)?.rank ?? 1e9));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[2rem] font-bold leading-tight tracking-tight">Email and broadcast subject lines and content ideas</h1>
          <p className="mt-1 max-w-3xl text-base text-slate-700">
            Ideas for upcoming emails to the CBI K9 mailing list. Each one is a subject line and a short preview of what the email would say. Click{" "}
            <span className="font-semibold">Expand</span> to read the full drafted email, then make adjustments by voice, check the statistics, and approve it
            for Growth Impact Group. The list is sorted by rank, so the strongest idea is at the top.
          </p>
        </div>
        {operator && (
          <Link href="/problems/new" className="btn-primary">
            + Add an idea
          </Link>
        )}
      </div>

      <ErrorBox message={typeof params.error === "string" ? params.error : undefined} />
      {params.added && <Notice>Added {String(params.added)} idea{params.added === "1" ? "" : "s"}.</Notice>}
      {params.deleted && <Notice>Idea deleted. Any drafts made from it keep their text.</Notice>}
      {typeof params.refreshed === "string" && <Notice>{params.refreshed}</Notice>}
      {typeof params.done === "string" && <Notice>{params.done}</Notice>}
      <RankingSources problems={db.problems} operator={user.role === "operator"} />
      {params.phrases && <Notice>Filled in search phrases for {String(params.phrases)} idea{params.phrases === "1" ? "" : "s"}.</Notice>}
      {canFill && (
        <form action={fillSuggestedPhrases} className="card flex flex-col gap-3 border-indigo-200 bg-indigo-50 sm:flex-row sm:items-center">
          <div className="flex-1">
            <div className="text-lg font-bold text-indigo-950">Search phrases are ready for the starter ideas</div>
            <p className="text-sm text-indigo-900">
              Each idea can have 2–3 things people search for. They help rank ideas by what’s trending. This only fills ideas that don’t have any yet,
              and you can edit them on each idea.
            </p>
          </div>
          <button className="btn-primary">Fill in suggested search phrases</button>
        </form>
      )}

      {operator && (
        <form action={uploadProblemsPdf} className="card flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex-1">
            <div className="text-lg font-bold">Load a PDF of ideas for possible broadcasts</div>
            <p className="text-sm text-slate-600">
              This is where you load PDFs of ideas for possible emails and broadcasts. Each numbered idea becomes its own entry, and you check them
              before anything is added. Up to 4 MB.
            </p>
          </div>
          <input
            type="file"
            name="pdf"
            accept="application/pdf,.pdf"
            required
            className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-slate-200"
          />
          <button className="btn-secondary">Upload and split</button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <form className="flex gap-2" action="/problems">
          {filter && <input type="hidden" name="filter" value={filter} />}
          <input name="q" defaultValue={q} placeholder="Search subject lines and ideas" className="input w-64" />
          <button className="btn-secondary">Search</button>
        </form>
        <nav className="flex flex-wrap gap-1 text-sm">
          {FILTERS.map((f) => {
            const href = `/problems?${new URLSearchParams({ ...(q ? { q } : {}), ...(f.value ? { filter: f.value } : {}) })}`;
            return (
              <Link
                key={f.value}
                href={href}
                className={`rounded-full px-3 py-1 ${filter === f.value ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {f.dot && <span className={`h-2 w-2 rounded-full ${f.dot}`} />}
                  {f.label}
                </span>
              </Link>
            );
          })}
        </nav>
        <span className="ml-auto text-sm text-slate-500">
          {shown.length} of {all.length}
        </span>
      </div>

      {shown.length === 0 ? (
        <div className="card py-10 text-center text-sm text-slate-500">
          {all.length === 0 ? "No ideas yet. Add one or upload a PDF to start." : "No ideas match."}
        </div>
      ) : (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {shown.map(({ p, status }) => {
            const preview = p.overlooked || p.body || p.stat || "";
            const rank = ranks.get(p.id);
            const v = currentVersion(p);
            const d = p.draft;
            const linked = d?.issueId ? db.issues.find((i) => i.id === d.issueId) : undefined;
            return (
              <li key={p.id} id={`idea-${p.id}`} className={`scroll-mt-24 border-l-4 ${status.stage ? STAGE_THEME[status.stage].border : "border-l-transparent"}`}>
                <details className="group p-4" open={params.open === p.id}>
                  <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                    <div className="flex flex-wrap items-center gap-2">
                      {rank && (
                        <span
                          title={`Score ${rank.score}/100`}
                          className={`rounded-full px-3 py-1 text-sm font-bold ${rank.rank <= 3 ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700 ring-1 ring-slate-300"}`}
                        >
                          Rank #{rank.rank}
                        </span>
                      )}
                      <ProblemStatusBadge label={status.label} stage={status.stage} />
                      {v && !status.stage && <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200">{v.kind === "verified" ? "Draft ready, statistics verified" : "Draft ready"}</span>}
                      <span className="text-sm text-slate-500">{topicLabel(p.code)}</span>
                    </div>
                    {rank && <p className="mt-1.5 text-sm text-indigo-900"><span className="font-bold">Why it’s #{rank.rank}:</span> {rankLine(rank.reasons)}</p>}
                    <div className="mt-3 flex items-start gap-3">
                      <div className="min-w-0 max-w-[62ch] flex-1 rounded-lg bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
                        <div className="text-xl leading-snug">
                          <span className="font-bold text-slate-500">Possible subject line:</span>{" "}
                          <span className="font-bold text-slate-900 group-hover:underline">{v ? v.subject.replace(/^Pack Leader:\s*/, "") : p.title}</span>
                        </div>
                        {preview && <p className="mt-1.5 line-clamp-2 text-base leading-relaxed text-slate-600 group-open:hidden">{v?.preheader || preview}</p>}
                      </div>
                      <span className="mt-2 shrink-0 rounded-lg bg-white px-3 py-1.5 text-sm font-bold text-indigo-700 ring-1 ring-indigo-200 group-hover:bg-indigo-50">
                        <span className="group-open:hidden">Expand ▾</span>
                        <span className="hidden group-open:inline">Close ▴</span>
                      </span>
                    </div>
                  </summary>

                  <div className="mt-5 space-y-5">
                    <DraftTracker steps={draftSteps(p, db.issues)} />

                    {!v ? (
                      <div className="rounded-xl border-2 border-dashed border-slate-300 p-5">
                        <div className="text-lg font-bold">The full email isn’t written yet</div>
                        <p className="mt-1 text-base text-slate-600">
                          Claude writes it start to finish from this idea, using only trusted primary sources, in the suggested tone. Takes 1–2 minutes.
                        </p>
                        {operator ? (
                          <div className="mt-3 flex flex-wrap items-start gap-3">
                            <form action={writeIdeaDraft}>
                              <input type="hidden" name="id" value={p.id} />
                              <PendingButton className="btn-primary" pendingText="Researching and writing the full email. Keep this page open (1–2 minutes).">
                                Write the full email
                              </PendingButton>
                            </form>
                            <Link href={`/problems/${p.id}/generate`} className="btn-secondary">
                              Choose the tone first
                            </Link>
                          </div>
                        ) : (
                          <p className="mt-2 text-sm text-slate-500">Frances writes it from here.</p>
                        )}
                      </div>
                    ) : (
                      <>
                        {/* The whole email, the way it will read in the inbox. */}
                        <div className="max-w-[70ch] overflow-hidden rounded-xl ring-1 ring-slate-300">
                          <div className="space-y-1 border-b border-slate-200 bg-slate-50 px-5 py-3 text-base">
                            <div><span className="font-bold text-slate-500">From:</span> The Pack Leader by CBI K9</div>
                            <div className="text-xl"><span className="font-bold text-slate-500">Subject:</span> <span className="font-bold">{v.subject}</span></div>
                            <div className="text-slate-600"><span className="font-bold text-slate-500">Preview:</span> {v.preheader}</div>
                          </div>
                          <div
                            className="bg-white px-5 py-5 text-lg leading-relaxed text-slate-800 [&_a]:text-indigo-700 [&_a]:underline [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-slate-900 [&_h3]:mb-1 [&_h3]:mt-5 [&_h3]:text-xl [&_h3]:font-bold [&_h3]:text-slate-900 [&_li]:mt-1 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6"
                            dangerouslySetInnerHTML={{ __html: fullEmailHtml(v) }}
                          />
                          <div className="border-t border-slate-200 bg-slate-50 px-5 py-3 text-sm text-slate-600">
                            Version {d!.versions.length} · {VERSION_LABEL[v.kind]} · {formatPacific(new Date(v.at))}
                            {v.kind === "adjusted" && v.note && <div className="mt-1 italic">Your notes: “{v.note}”</div>}
                          </div>
                        </div>

                        {v.sources.length > 0 && (
                          <div className="max-w-[70ch]">
                            <div className="text-sm font-bold uppercase tracking-wide text-slate-500">Sources in this version</div>
                            <ul className="mt-1 space-y-1 text-base">
                              {v.sources.map((r) => (
                                <li key={r.url}>
                                  <a href={r.url} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline">{r.label}</a>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {v.kind === "verified" && d!.checks && d!.checks.length > 0 && (
                          <div className="max-w-[70ch] rounded-lg bg-emerald-50 p-4 ring-1 ring-emerald-200">
                            <div className="font-bold text-emerald-900">Statistics check</div>
                            <ul className="mt-2 space-y-2 text-base">
                              {d!.checks.map((c, k) => (
                                <li key={k} className="flex gap-2">
                                  <span className={`mt-0.5 shrink-0 rounded px-2 py-0.5 text-xs font-bold uppercase ${c.status === "confirmed" ? "bg-emerald-600 text-white" : c.status === "corrected" ? "bg-amber-500 text-white" : "bg-rose-600 text-white"}`}>{c.status}</span>
                                  <span>
                                    <span className="font-semibold">{c.claim}</span> <span className="text-slate-700">{c.note}</span>{" "}
                                    {c.url && <a href={c.url} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline">source</a>}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {d!.approvedAt ? (
                          <div className="max-w-[70ch] rounded-lg bg-indigo-50 p-4 text-base ring-1 ring-indigo-200">
                            <div className="font-bold text-indigo-950">
                              Approved by {d!.approvedBy} on {formatPacific(new Date(d!.approvedAt))}.{" "}
                              {linked?.stage === "READY_FOR_REVIEW" && "Waiting for approval from Growth Impact Group."}
                              {linked?.stage === "APPROVED" && "Approved by Growth Impact Group. Ready to go."}
                              {linked?.stage === "SENT" && "Sent."}
                              {linked?.stage === "CHANGES_REQUESTED" && "Growth Impact Group asked for changes."}
                            </div>
                            {linked?.stage === "CHANGES_REQUESTED" && linked.decision?.notes && <p className="mt-1 text-indigo-900">“{linked.decision.notes}”</p>}
                            {linked && (
                              <Link href={`/issues/${linked.id}`} className="mt-2 inline-block font-semibold text-indigo-700 hover:underline">
                                Open Pack Leader #{linked.number} →
                              </Link>
                            )}
                          </div>
                        ) : (
                          operator && (
                            <div className="grid gap-3 lg:grid-cols-3">
                              <details className="rounded-xl bg-white p-4 ring-1 ring-slate-300 open:ring-2 open:ring-indigo-400 lg:col-span-3 [&[open]>summary]:mb-3">
                                <summary className="cursor-pointer list-none text-lg font-bold [&::-webkit-details-marker]:hidden">
                                  🎙 Make adjustments <span className="text-base font-normal text-slate-600">— record what you’d change and Claude makes a new version</span>
                                </summary>
                                <form action={adjustIdeaDraft} className="space-y-3">
                                  <input type="hidden" name="id" value={p.id} />
                                  <VoiceNotes name="notes" />
                                  <PendingButton className="btn-primary" pendingText="Making a new version from your notes (about a minute).">
                                    Make a new version
                                  </PendingButton>
                                </form>
                              </details>
                              <form action={verifyIdeaDraft} className="rounded-xl bg-white p-4 ring-1 ring-slate-300 lg:col-span-3">
                                <input type="hidden" name="id" value={p.id} />
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                                  <div className="flex-1">
                                    <div className="text-lg font-bold">✓ Check and verify statistics</div>
                                    <p className="text-base text-slate-600">
                                      Claude checks every number against primary sources, fixes or removes any it can’t confirm, and gives you a new version in the same format.
                                    </p>
                                  </div>
                                  <PendingButton className={v.kind === "verified" ? "btn-secondary" : "btn-success"} pendingText="Checking every number against primary sources (1–2 minutes).">
                                    {v.kind === "verified" ? "Check again" : "Check and verify statistics"}
                                  </PendingButton>
                                </div>
                              </form>
                              <form action={approveIdeaDraft} className={`rounded-xl p-4 lg:col-span-3 ${v.kind === "verified" ? "bg-emerald-50 ring-2 ring-emerald-400" : "bg-slate-50 ring-1 ring-slate-200"}`}>
                                <input type="hidden" name="id" value={p.id} />
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                                  <div className="flex-1">
                                    <div className="text-lg font-bold">Approve and send to Growth Impact Group</div>
                                    {v.kind === "verified" ? (
                                      <label className="mt-1 flex items-center gap-2 text-base">
                                        <input type="checkbox" name="confirm" value="yes" className="h-5 w-5" /> I’ve read the whole email and it’s ready
                                      </label>
                                    ) : (
                                      <p className="text-base text-slate-600">Available once the statistics are verified on the latest version.</p>
                                    )}
                                  </div>
                                  <button disabled={v.kind !== "verified"} className="btn-primary disabled:cursor-not-allowed disabled:opacity-40">
                                    Approve as Frances
                                  </button>
                                </div>
                              </form>
                            </div>
                          )
                        )}
                      </>
                    )}

                    {/* Background on the idea, tucked away so the email comes first. */}
                    <details className="max-w-[70ch] rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200">
                      <summary className="cursor-pointer font-bold text-slate-800">About this idea: what owners miss, the number, sources, full ranking</summary>
                      <div className="mt-4 space-y-6 text-lg leading-relaxed">
                        {p.overlooked && <CopyBlock title="What owners miss" text={p.overlooked} />}
                        {p.whyNow && <CopyBlock title="Why they care right now" text={p.whyNow} />}
                        {p.stat && <CopyBlock title="The number" text={p.stat} strong />}
                        {!p.overlooked && !p.whyNow && p.body && <CopyBlock title="The idea" text={p.body} />}
                        {splitPhrases(p.searchPhrases).length > 0 && (
                          <div>
                            <div className="text-sm font-bold uppercase tracking-wide text-slate-500">Search phrases</div>
                            <div className="mt-1 flex flex-wrap gap-2">
                              {splitPhrases(p.searchPhrases).map((ph) => {
                                const c = p.trend?.phrases.find((x) => x.phrase.toLowerCase() === ph.toLowerCase())?.change;
                                return (
                                  <span key={ph} className="rounded-full bg-white px-3 py-1 text-sm text-slate-700 ring-1 ring-slate-300">
                                    {ph}
                                    {typeof c === "number" && (
                                      <span className={`ml-1.5 font-bold ${c >= 15 ? "text-emerald-700" : c <= -15 ? "text-rose-700" : "text-slate-500"}`}>
                                        {c >= 0 ? "▲" : "▼"} {Math.abs(c)}%
                                      </span>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                            {p.trend && <p className="mt-1 text-sm text-slate-500">Google searches in the US, last 4 weeks vs the 8 before. Checked {formatPacific(new Date(p.trend.checkedAt))}.</p>}
                          </div>
                        )}
                        {p.references.length > 0 && (
                          <div>
                            <div className="text-sm font-bold uppercase tracking-wide text-slate-500">Sources for the idea</div>
                            <ul className="space-y-0.5 text-base">
                              {p.references.map((r, k) => (
                                <li key={k}>
                                  {r.url ? (
                                    <a href={r.url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">
                                      {r.label}
                                    </a>
                                  ) : (
                                    r.label
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {p.notes && (
                          <div>
                            <div className="text-sm font-bold uppercase tracking-wide text-slate-500">Notes for whoever writes it</div>
                            <p className="text-slate-600">{p.notes}</p>
                          </div>
                        )}
                        {rank && (
                          <div className="rounded-lg bg-indigo-50 p-4 text-base ring-1 ring-indigo-100">
                            <div className="font-bold text-indigo-900">
                              Why it ranks #{rank.rank} <span className="font-normal text-indigo-700">({rank.score}/100)</span>
                            </div>
                            <ul className="mt-1 list-disc pl-5 text-indigo-900">
                              {rank.reasons.map((r) => (
                                <li key={r}>{r}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {status.issues.length > 0 && <p className="text-sm text-slate-500">Used in: {status.issues.map((i) => `email #${i.number}`).join(", ")}</p>}
                        <div className="flex flex-wrap gap-2">
                          <Link href={`/problems/${p.id}`} className="btn-secondary">
                            {operator ? "Edit this idea" : "Open this idea"}
                          </Link>
                          {operator && (
                            <form action={createDraftFromProblem}>
                              <input type="hidden" name="id" value={p.id} />
                              <button className="btn-secondary">Write it by hand instead</button>
                            </form>
                          )}
                          {(operator || user.role === "approver") && (
                            <form action={deleteProblem}>
                              <input type="hidden" name="id" value={p.id} />
                              <ConfirmButton message={`Delete “${p.title}”? This can't be undone.`} className="btn-danger">
                                Delete this idea
                              </ConfirmButton>
                            </form>
                          )}
                        </div>
                      </div>
                    </details>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Breaks text into one- or two-sentence paragraphs with room to breathe.
function CopyBlock({ title, text, strong }: { title: string; text: string; strong?: boolean }) {
  const sentences = text.match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g) ?? [text];
  const paras: string[] = [];
  for (let i = 0; i < sentences.length; i += 2) paras.push(sentences.slice(i, i + 2).join("").trim());
  return (
    <div>
      <div className="text-sm font-bold uppercase tracking-wide text-slate-500">{title}</div>
      <div className="mt-1 space-y-3">
        {paras.map((t, i) => (
          <p key={i} className={strong ? "font-semibold text-slate-900" : "text-slate-800"}>
            {t}
          </p>
        ))}
      </div>
    </div>
  );
}

// Where the live parts of the ranking stand, with buttons to refresh them now.
function RankingSources({ problems, operator }: { problems: Problem[]; operator: boolean }) {
  const trendsOn = trendsConfigured();
  const ratingOn = ratingConfigured();
  const lastTrend = problems.map((p) => p.trend?.checkedAt).filter(Boolean).sort().pop();
  const rated = problems.filter((p) => p.aiRating && p.aiRating.forTitle === p.title).length;
  const row = (on: boolean, title: string, status: string, offText: string, action: (() => Promise<void>) | null, label: string) => (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div className="flex-1">
        <div className="font-bold">
          <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-full ${on ? "bg-emerald-500" : "bg-slate-300"}`} />
          {title}
        </div>
        <p className="text-sm text-slate-600">{on ? status : offText}</p>
      </div>
      {on && operator && action && (
        <form action={action}>
          <button className="btn-secondary">{label}</button>
        </form>
      )}
    </div>
  );
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-bold">What the ranking uses</h2>
      {row(
        trendsOn,
        "Live search trends",
        `${lastTrend ? `Last checked ${formatPacific(new Date(lastTrend))}. Checks again every Monday.` : "Connected, not checked yet. Checks every Monday, or now."} Source: ${trendsProvider()}.`,
        "Not connected yet. Once the SerpApi key is added in Vercel, this checks Google search interest for each idea’s search phrases every Monday.",
        refreshTrendsNow,
        "Check trends now",
      )}
      {row(
        ratingOn,
        "Claude subject-line ratings",
        `${rated} of ${problems.length} subject lines rated. New and edited ideas are rated automatically.`,
        "Not connected yet. Once GIG’s Anthropic API key is added in Vercel, Claude rates each subject line 1–10 with a one-line reason.",
        rateSubjectLinesNow,
        "Rate subject lines now",
      )}
      <p className="text-sm text-slate-500">Also used: past open rates (after 3 logged sends), how recent the source is, whether it’s about pet care, and the time of year.</p>
    </section>
  );
}
