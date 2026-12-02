import "server-only";
import { generatorConfigured } from "./generate-draft";
import { writeDraftFor } from "./idea-draft";
import { problemStatus } from "./problems";
import { rankIdeas } from "./rank";
import { pacificToday } from "./schedule";
import { readDb } from "./store";

// Pre-writes the full email for the best-ranked unused ideas without a draft,
// so the drafts are already waiting when Frances opens the list. Runs them
// side by side to stay inside the 5-minute limit.
export async function draftTopIdeas(count: number): Promise<{ written: number; failed: string[] } | string> {
  if (!generatorConfigured()) return "Claude not connected";
  const db = await readDb();
  const items = db.problems.map((p) => ({ p, stage: problemStatus(p, db.issues).stage }));
  const ranks = rankIdeas(items, Number(pacificToday().slice(5, 7)), db.issues);
  const todo = items
    .filter(({ p, stage }) => stage === null && !p.draft)
    .sort((a, b) => (ranks.get(a.p.id)?.rank ?? 1e9) - (ranks.get(b.p.id)?.rank ?? 1e9))
    .slice(0, count);
  const results = await Promise.allSettled(todo.map(({ p }) => writeDraftFor(p.id, "Weekly auto-draft")));
  return {
    written: results.filter((r) => r.status === "fulfilled").length,
    failed: results.flatMap((r, i) => (r.status === "rejected" ? [`${todo[i].p.title}: ${String(r.reason)}`] : [])),
  };
}
