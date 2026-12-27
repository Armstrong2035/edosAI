import { createHash } from "node:crypto";
import express from "express";
import { MAX_SOURCE_CHARS, MIN_SOURCE_CHARS } from "../behaviour/limits.js";
import { config } from "../config.js";
import { parseVideoId } from "../tools/fetch_youtube_transcript/tool.js";
import type { TOOLS } from "../tools/registry.js";
import { parseTranscript, timeText, timesOf } from "../transcripts/parse.js";
import {
  claimTrial,
  deleteTrialsOlderThan,
  latestTrialOfVideo,
  modelTriesToday,
  saveTrial,
  triesOfVisitorToday,
  type Trial,
  type TrialFindings,
} from "../trials/store.js";
import { requireWorkspace, VISITOR_IP_HEADER } from "./auth.js";
import { workspaceOf } from "./workspace.js";
import { YOUTUBE_STATUS } from "./youtubeErrors.js";

/**
 * The try on the landing page, at /api/try.
 *
 * - POST /api/try: a visitor with no account sends a YouTube link. Edos gets the
 *   transcript, finds the ideas, keeps them as a try, and returns them with the
 *   token of the try.
 * - POST /api/try/:token/claim: a signed-in person copies the try into the
 *   workspace as a transcript. The app sends this after "Create account".
 *
 * The try has limits for each visitor and for each day (tryIt in src/app.config.ts).
 * At the daily limit, or with ENABLE_TRY off, the answer is 503 with the code
 * "try_closed", and the landing page sends the visitor to "Create account" with the link.
 */

/** The two tools that a try uses. The app gives TOOLS. A test gives tools that use no network. */
export type TryTools = Pick<typeof TOOLS, "fetch_youtube_transcript" | "find_arcs">;

type Found = { ok: true; found: TrialFindings } | { ok: false; status: number; code: string; error: string };

/**
 * A hash of the IP address of the visitor, for the limit of each visitor. The
 * first X-Forwarded-For address is the fallback. A client can fake that header,
 * so this limit is only fair use. The daily limit of model calls limits the cost.
 */
function visitorOf(req: express.Request): string {
  const address =
    req.get(VISITOR_IP_HEADER)?.trim() ||
    req.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "unknown";
  return createHash("sha256").update(`${config.auth.secret}:${address}`).digest("hex").slice(0, 32);
}

/** What the landing page shows of a try: the title, and the times, title and central idea of each idea. */
function trialOut(trial: Trial) {
  return {
    token: trial.token,
    title: trial.title,
    ideas: trial.arcs.map((arc) => ({
      title: arc.title,
      central_idea: arc.central_idea,
      time_text: timeText(timesOf(trial.segments, arc.primary)),
    })),
  };
}

export function createTryApi(tools: TryTools): express.Router {
  const tryApi = express.Router();

  /**
   * The finds that run now, by video id. When many visitors paste the same video at
   * once, for example from an ad, the first visitor starts the model call and the
   * others wait for it.
   */
  const running = new Map<string, Promise<Found>>();

  async function find(link: string): Promise<Found> {
    const fetched = await tools.fetch_youtube_transcript({ link });
    if (!fetched.ok) {
      const { code, message } = fetched.error;
      return { ok: false, status: YOUTUBE_STATUS[code], code, error: code === "failed" ? `The transcript fetch failed. ${message}` : message };
    }
    const { videoId, title, text } = fetched.transcript;
    const chars = text.trim().length;
    if (chars < MIN_SOURCE_CHARS) {
      return { ok: false, status: 422, code: "too_short", error: `the captions of this video are too short. Edos needs at least ${MIN_SOURCE_CHARS} characters` };
    }
    if (chars > MAX_SOURCE_CHARS) {
      return { ok: false, status: 422, code: "too_long", error: `the captions of this video are too long. Edos takes at most ${MAX_SOURCE_CHARS} characters` };
    }
    const parsed = parseTranscript(text);
    if (parsed.segments.length === 0) return { ok: false, status: 422, code: "too_short", error: "the captions of this video have no text" };
    const arcs = await tools.find_arcs({ segments: parsed.segments });
    if (!arcs.ok) return { ok: false, status: 502, code: "failed", error: arcs.error.message };
    return {
      ok: true,
      found: { videoId, title, text, timed: parsed.timed, segments: parsed.segments, sections: arcs.sections, arcs: arcs.arcs },
    };
  }

  tryApi.post("/", async (req, res, next) => {
    try {
      const closed = { error: "the try is closed for now. Create an account to find the ideas of your talk", code: "try_closed" };
      if (!config.tryIt.enabled) {
        res.status(503).json(closed);
        return;
      }
      const visitor = visitorOf(req);
      if (triesOfVisitorToday(visitor) >= config.tryIt.perVisitorPerDay) {
        res.status(429).json({ error: "you used the free tries for today. Create an account to go on", code: "try_limit" });
        return;
      }
      const link = typeof (req.body as { url?: unknown }).url === "string" ? (req.body as { url: string }).url.trim() : "";
      const videoId = parseVideoId(link);
      if (!videoId) {
        res.status(400).json({ error: "send the link of one YouTube video", code: "bad_link" });
        return;
      }
      deleteTrialsOlderThan(config.tryIt.keepDays);

      // A video that another visitor tried uses the ideas of that try. It costs no model call.
      const earlier = latestTrialOfVideo(videoId);
      if (earlier) {
        res.json(trialOut(saveTrial(visitor, earlier, true)));
        return;
      }

      let pending = running.get(videoId);
      const first = !pending;
      if (!pending) {
        if (modelTriesToday() >= config.tryIt.modelCallsPerDay) {
          res.status(503).json(closed);
          return;
        }
        pending = find(link).finally(() => running.delete(videoId));
        running.set(videoId, pending);
      }
      const result = await pending;
      if (!result.ok) {
        res.status(result.status).json({ error: result.error, code: result.code });
        return;
      }
      res.json(trialOut(saveTrial(visitor, result.found, !first)));
    } catch (err) {
      next(err);
    }
  });

  tryApi.post("/:token/claim", requireWorkspace, (req, res) => {
    const claim = claimTrial(String(req.params.token), workspaceOf(res));
    if (!claim.ok) {
      res
        .status(claim.reason === "taken" ? 409 : 404)
        .json(
          claim.reason === "taken"
            ? { error: "another account already has the ideas of this try" }
            : { error: `Edos keeps a try for ${config.tryIt.keepDays} days, and this one is gone. Paste the link again` },
        );
      return;
    }
    res.status(claim.created ? 201 : 200).json({ id: claim.sourceId });
  });

  return tryApi;
}
