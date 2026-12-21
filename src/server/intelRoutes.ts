import express from "express";
import {
  INTEL_POSTS_PER_TARGET_DEFAULT,
  INTEL_POSTS_PER_TARGET_MAX,
  INTEL_TOP_OUTLIERS_DEFAULT,
  INTEL_TOP_OUTLIERS_MAX,
} from "../behaviour/limits.js";
import { ArchetypeInputError, createArchetype, parseArchetypeInput } from "../archetypes/store.js";
import { cleanWritingStyle } from "../brands/input.js";
import { config } from "../config.js";
import { setWritingStyle } from "../brands/service.js";
import { writingStyleText } from "../intel/writingStyle.js";
import { readBrandId, sendBrandError } from "./brandRoutes.js";
import { cleanHandle } from "../tools/scan_social_carousels/normalize.js";
import { startStudy } from "../intel/runner.js";
import {
  IntelInputError,
  addWatchlistItem,
  deleteStudy,
  deleteWatchlistItem,
  getStudy,
  isSocialPlatform,
  listPostsForStudy,
  listStudies,
  listWatchlist,
  updateStudy,
  updateWatchlistItem,
} from "../intel/store.js";
import type { IntelPostRecord, IntelStudyRecord, IntelTargetAccount, SocialPlatform } from "../types.js";
import { requireAiAccess } from "../credits/store.js";
import { sendCreditError } from "./creditErrors.js";
import { owned, workspaceOf } from "./workspace.js";

export const intelApi = express.Router();

/** While the ENABLE_RESEARCH switch is off, each Research request gets a 403. */
intelApi.use((_req, res, next) => {
  if (config.enableResearch) return next();
  res.status(403).json({ error: "Research is locked for now." });
});

/** Finds a report of the workspace by the id in the path, or sends a 404. */
function ownedStudy(req: express.Request, res: express.Response): IntelStudyRecord | null {
  return owned(res, getStudy(Number(req.params.id)), "report");
}

/* ---------------------------------------------------------------- watchlist */

intelApi.get("/watchlist", (_req, res) => {
  res.json(listWatchlist(workspaceOf(res)));
});

intelApi.post("/watchlist", (req, res) => {
  try {
    const item = addWatchlistItem(workspaceOf(res), req.body ?? {});
    res.status(201).json(item);
  } catch (err) {
    res.status(err instanceof IntelInputError ? 400 : 500).json({ error: (err as Error).message });
  }
});

intelApi.put("/watchlist/:id", (req, res) => {
  const id = Number(req.params.id);
  const body = (req.body ?? {}) as { active?: unknown; label?: unknown };
  const updated = updateWatchlistItem(workspaceOf(res), id, {
    ...(typeof body.active === "boolean" ? { active: body.active } : {}),
    ...(typeof body.label === "string" ? { label: body.label } : {}),
  });
  if (!updated) {
    res.status(404).json({ error: "watchlist account not found" });
    return;
  }
  res.json(updated);
});

intelApi.delete("/watchlist/:id", (req, res) => {
  if (!deleteWatchlistItem(workspaceOf(res), Number(req.params.id))) {
    res.status(404).json({ error: "watchlist account not found" });
    return;
  }
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ studies */

function postOut(p: IntelPostRecord) {
  return {
    ...p,
    local_slide_urls: p.local_slides.map((rel) => `/storage/${rel}`),
  };
}

function studyBriefOut(s: IntelStudyRecord) {
  return {
    id: s.id,
    title: s.title,
    status: s.status,
    step: s.step,
    platforms: s.config.platforms,
    target_count: s.config.targets.length,
    query_count: s.config.queries.length,
    post_count: s.post_count,
    analyzed_count: s.analyzed_count,
    headline: s.summary?.headline ?? null,
    error: s.error,
    created_at: s.created_at,
    completed_at: s.completed_at,
  };
}

/** Parses lines or comma-separated `platform:handle` / URL entries into targets. */
export function parseExtraTargets(raw: unknown, defaultPlatforms: SocialPlatform[]): IntelTargetAccount[] {
  if (!Array.isArray(raw) && typeof raw !== "string") return [];
  const entries = Array.isArray(raw)
    ? raw
    : raw
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);

  const out: IntelTargetAccount[] = [];
  for (const entry of entries) {
    if (entry && typeof entry === "object") {
      const o = entry as { platform?: unknown; handle?: unknown };
      if (isSocialPlatform(o.platform) && typeof o.handle === "string") {
        const handle = cleanHandle(o.handle, o.platform);
        if (handle) out.push({ platform: o.platform, handle });
      }
      continue;
    }
    if (typeof entry !== "string") continue;
    const lower = entry.toLowerCase();
    let inferred: SocialPlatform | null = null;
    let rest = entry;
    const prefix = entry.match(/^(tiktok|tt|instagram|ig|youtube|yt)\s*:\s*(.+)$/i);
    if (prefix) {
      const tag = prefix[1]!.toLowerCase();
      inferred = tag === "tiktok" || tag === "tt" ? "tiktok" : tag === "instagram" || tag === "ig" ? "instagram" : "youtube";
      rest = prefix[2]!;
    } else if (lower.includes("tiktok.com")) inferred = "tiktok";
    else if (lower.includes("instagram.com")) inferred = "instagram";
    else if (lower.includes("youtube.com") || lower.includes("youtu.be")) inferred = "youtube";

    if (inferred) {
      const handle = cleanHandle(rest, inferred);
      if (handle) out.push({ platform: inferred, handle });
    } else {
      for (const p of defaultPlatforms) {
        const handle = cleanHandle(rest, p);
        if (handle) out.push({ platform: p, handle });
      }
    }
  }
  return out;
}

intelApi.get("/studies", (_req, res) => {
  res.json(listStudies(workspaceOf(res)).map(studyBriefOut));
});

intelApi.post("/studies", (req, res) => {
  const ws = workspaceOf(res);
  // A study calls models but takes no credits, so it needs its own check for a plan.
  try {
    requireAiAccess(ws);
  } catch (err) {
    if (sendCreditError(res, err)) return;
    throw err;
  }
  const body = (req.body ?? {}) as {
    title?: unknown;
    platforms?: unknown;
    use_watchlist?: unknown;
    extra_targets?: unknown;
    queries?: unknown;
    max_per_target?: unknown;
    top_outliers?: unknown;
  };

  const platforms = Array.isArray(body.platforms)
    ? [...new Set(body.platforms.filter(isSocialPlatform))]
    : (["tiktok", "instagram", "youtube"] as SocialPlatform[]);

  if (platforms.length === 0) {
    res.status(400).json({ error: "select at least one platform (tiktok, instagram or youtube)" });
    return;
  }

  const useWatchlist = body.use_watchlist !== false;
  const watchlistTargets: IntelTargetAccount[] = useWatchlist
    ? listWatchlist(ws)
        .filter((w) => w.active && platforms.includes(w.platform))
        .map((w) => ({ platform: w.platform, handle: w.handle }))
    : [];

  const extraTargets = parseExtraTargets(body.extra_targets, platforms).filter((t) => platforms.includes(t.platform));
  const seenTargets = new Set<string>();
  const targets: IntelTargetAccount[] = [];
  for (const t of [...watchlistTargets, ...extraTargets]) {
    const key = `${t.platform}:${t.handle.toLowerCase()}`;
    if (!seenTargets.has(key)) {
      seenTargets.add(key);
      targets.push(t);
    }
  }

  const rawQueries = Array.isArray(body.queries)
    ? body.queries.filter((q): q is string => typeof q === "string")
    : typeof body.queries === "string"
      ? body.queries.split(/[\n,]+/)
      : [];
  const queries = [...new Set(rawQueries.map((q) => q.trim()).filter(Boolean))].slice(0, 15);

  if (targets.length === 0 && queries.length === 0) {
    res.status(400).json({
      error: "add a creator you track, an extra account, or a keyword or hashtag",
    });
    return;
  }

  const maxPerTarget =
    body.max_per_target === undefined
      ? INTEL_POSTS_PER_TARGET_DEFAULT
      : Math.min(INTEL_POSTS_PER_TARGET_MAX, Math.max(2, Math.round(Number(body.max_per_target) || INTEL_POSTS_PER_TARGET_DEFAULT)));

  const topOutliers =
    body.top_outliers === undefined
      ? INTEL_TOP_OUTLIERS_DEFAULT
      : Math.min(INTEL_TOP_OUTLIERS_MAX, Math.max(1, Math.round(Number(body.top_outliers) || INTEL_TOP_OUTLIERS_DEFAULT)));

  const givenTitle = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  const fallbackTitle = queries.length
    ? `Carousel study: ${queries.slice(0, 3).join(", ")}`
    : `Carousel study: ${targets.slice(0, 3).map((t) => `@${t.handle}`).join(", ")}`;

  const study = startStudy(ws, givenTitle || fallbackTitle, {
    platforms,
    useWatchlist,
    targets,
    queries,
    maxPerTarget,
    topOutliers,
  });

  res.status(202).json({ id: study.id });
});

intelApi.get("/studies/:id", (req, res) => {
  const study = ownedStudy(req, res);
  if (!study) return;
  const posts = listPostsForStudy(study.id).map(postOut);
  res.json({ ...study, posts });
});

intelApi.get("/studies/:id/markdown", (req, res) => {
  const study = ownedStudy(req, res);
  if (!study) return;
  if (!study.markdown) {
    res.status(404).json({ error: "the report is not ready yet" });
    return;
  }
  const slug = study.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || `study-${study.id}`;
  res.setHeader("content-type", "text/markdown; charset=utf-8");
  res.setHeader("content-disposition", `attachment; filename="${slug}.md"`);
  res.send(study.markdown);
});

/** Saves one proposed archetype from a study directly into Edos's `archetypes` table. */
intelApi.post("/studies/:id/archetypes/:index/save", (req, res) => {
  const study = ownedStudy(req, res);
  if (!study) return;
  const idx = Number(req.params.index);
  const proposed = study.summary?.proposed_archetypes?.[idx];
  if (!study.summary || !proposed) {
    res.status(404).json({ error: "suggested format not found" });
    return;
  }
  if (proposed.saved_key) {
    res.json({ key: proposed.saved_key, alreadySaved: true });
    return;
  }
  try {
    const fields = parseArchetypeInput({
      name: proposed.name,
      description: proposed.description,
      instruction: proposed.instruction,
      min_slides: proposed.min_slides,
      max_slides: proposed.max_slides,
      steps: null,
    });
    const created = createArchetype(workspaceOf(res), fields);
    const updatedSummary = structuredClone(study.summary);
    updatedSummary.proposed_archetypes[idx]!.saved_key = created.key;
    updateStudy(study.id, { summary: updatedSummary });
    res.status(201).json({ key: created.key, archetype: created });
  } catch (err) {
    res.status(err instanceof ArchetypeInputError ? 400 : 500).json({ error: (err as Error).message });
  }
});

/**
 * Saves the writing style of a report to a brand. It replaces the brand's
 * writing style, and the slide writer follows it for each style of the brand.
 */
intelApi.post("/studies/:id/writing-style/save", (req, res) => {
  const study = ownedStudy(req, res);
  if (!study) return;
  if (!study.writing_style) {
    res.status(404).json({ error: "this report has no writing style" });
    return;
  }
  try {
    const brandId = readBrandId((req.body ?? {}).brand_id);
    if (brandId === null) {
      res.status(400).json({ error: "pick a brand for the writing style" });
      return;
    }
    const text = cleanWritingStyle(writingStyleText(study.writing_style));
    // An empty text clears the style of a brand. A report with no rule and no counts must not do that.
    if (!text) {
      res.status(400).json({ error: "this report found no writing style to save" });
      return;
    }
    const source = `Research report "${study.title}", ${study.created_at.slice(0, 10)}`;
    res.json(setWritingStyle(workspaceOf(res), brandId, text, source));
  } catch (err) {
    sendBrandError(res, err);
  }
});

intelApi.delete("/studies/:id", (req, res) => {
  const study = ownedStudy(req, res);
  if (!study) return;
  deleteStudy(study.id);
  res.status(204).end();
});
