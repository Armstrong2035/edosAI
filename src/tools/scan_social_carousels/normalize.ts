import type { ScrapedSocialPost, SocialMetrics, SocialPlatform } from "../../types.js";

/**
 * Normalizes raw items from Apify TikTok, Instagram, and YouTube actors into
 * one ScrapedSocialPost shape, and strips pasted URLs down to clean handles.
 */

export function cleanHandle(raw: string, platform: SocialPlatform): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.includes("://") || trimmed.includes(".com/")) {
    try {
      const u = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
      const parts = u.pathname.split("/").filter(Boolean);
      if (platform === "youtube") {
        if (parts[0]?.startsWith("@")) return parts[0].slice(1);
        if ((parts[0] === "channel" || parts[0] === "c" || parts[0] === "user") && parts[1]) return parts[1];
      }
      const first = parts[0] ?? "";
      return first.replace(/^@/, "").trim();
    } catch {
      // fall through
    }
  }
  return trimmed.replace(/^[@#]/, "").split(/[/?#]/)[0]!.trim();
}

/** Parses integers or shorthand counts like "1.4K" and "2.3M". */
export function parseCount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value < 0 ? 0 : Math.round(value);
  if (typeof value !== "string") return null;
  const clean = value.replace(/,/g, "").trim();
  const m = clean.match(/^(\d+(?:\.\d+)?)\s*([kmb])?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  const mult = m[2]?.toLowerCase() === "k" ? 1_000 : m[2]?.toLowerCase() === "m" ? 1_000_000 : m[2]?.toLowerCase() === "b" ? 1_000_000_000 : 1;
  return Math.round(num * mult);
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function uniqueUrls(list: unknown[]): string[] {
  const seen = new Set<string>();
  for (const item of list) {
    const u = typeof item === "string" ? item.trim() : "";
    if (u.startsWith("http://") || u.startsWith("https://")) seen.add(u);
  }
  return [...seen];
}

export function normalizeTikTokItem(raw: Record<string, unknown>): ScrapedSocialPost | null {
  const slides: string[] = [];
  if (Array.isArray(raw.slideshowImageLinks)) {
    for (const link of raw.slideshowImageLinks) {
      if (typeof link === "string") slides.push(link);
      else if (link && typeof link === "object") {
        const l = link as { downloadLink?: unknown; tiktokLink?: unknown; url?: unknown };
        slides.push(str(l.downloadLink) || str(l.tiktokLink) || str(l.url));
      }
    }
  }
  const imagePost = raw.imagePost as { images?: unknown[] } | undefined;
  if (Array.isArray(imagePost?.images)) {
    for (const img of imagePost.images) {
      if (typeof img === "string") slides.push(img);
      else if (img && typeof img === "object") {
        const o = img as { imageURL?: { urlList?: unknown[] }; displayImage?: { urlList?: unknown[] }; url?: unknown };
        const first = o.imageURL?.urlList?.[0] ?? o.displayImage?.urlList?.[0] ?? o.url;
        slides.push(str(first));
      }
    }
  }
  if (Array.isArray(raw.images)) slides.push(...raw.images.map(str));

  const slideUrls = uniqueUrls(slides);
  if (slideUrls.length < 2) return null;

  const authorMeta = (raw.authorMeta ?? raw.author ?? {}) as Record<string, unknown>;
  const handle = str(authorMeta.name) || str(authorMeta.uniqueId) || str(raw.authorHandle) || "unknown";
  const id = str(raw.id) || str(raw.postId) || slideUrls[0]!;
  const url = str(raw.webVideoUrl) || str(raw.url) || `https://www.tiktok.com/@${handle}/photo/${id}`;
  const caption = str(raw.text) || str(raw.desc) || str(raw.caption);

  const metrics: SocialMetrics = {
    views: parseCount(raw.playCount ?? raw.viewCount),
    likes: parseCount(raw.diggCount ?? raw.likeCount ?? raw.likes) ?? 0,
    comments: parseCount(raw.commentCount ?? raw.comments) ?? 0,
    shares: parseCount(raw.shareCount ?? raw.shares),
    saves: parseCount(raw.collectCount ?? raw.saveCount ?? raw.saves),
  };

  return {
    platform: "tiktok",
    kind: "carousel",
    externalId: id,
    url,
    authorHandle: handle,
    authorFollowers: parseCount(authorMeta.fans ?? authorMeta.followers),
    title: caption.split("\n")[0]?.slice(0, 120) || `TikTok carousel by @${handle}`,
    caption,
    publishedAt: str(raw.createTimeISO) || null,
    slideUrls,
    metrics,
  };
}

export function normalizeInstagramItem(raw: Record<string, unknown>): ScrapedSocialPost | null {
  const slides: string[] = [];
  if (Array.isArray(raw.childPosts)) {
    for (const child of raw.childPosts) {
      if (child && typeof child === "object") {
        const c = child as { displayUrl?: unknown; images?: unknown[] };
        slides.push(str(c.displayUrl) || str(c.images?.[0]));
      }
    }
  }
  if (Array.isArray(raw.images)) slides.push(...raw.images.map(str));

  const slideUrls = uniqueUrls(slides);
  const type = str(raw.type).toLowerCase();
  if (slideUrls.length < 2 && type !== "sidecar") return null;
  if (slideUrls.length === 0 && str(raw.displayUrl)) slideUrls.push(str(raw.displayUrl));
  if (slideUrls.length < 2) return null;

  const shortCode = str(raw.shortCode) || str(raw.code);
  const id = str(raw.id) || shortCode || slideUrls[0]!;
  const handle = str(raw.ownerUsername) || str((raw.owner as Record<string, unknown> | undefined)?.username) || "unknown";
  const caption = str(raw.caption);

  return {
    platform: "instagram",
    kind: "carousel",
    externalId: id,
    url: str(raw.url) || (shortCode ? `https://www.instagram.com/p/${shortCode}/` : `https://www.instagram.com/${handle}/`),
    authorHandle: handle,
    authorFollowers: parseCount(raw.ownerFollowersCount),
    title: caption.split("\n")[0]?.slice(0, 120) || `Instagram carousel by @${handle}`,
    caption,
    publishedAt: str(raw.timestamp) || null,
    slideUrls,
    metrics: {
      views: parseCount(raw.videoViewCount ?? raw.playCount),
      likes: parseCount(raw.likesCount ?? raw.likes) ?? 0,
      comments: parseCount(raw.commentsCount ?? raw.comments) ?? 0,
      shares: null,
      saves: null,
    },
  };
}

export function normalizeYoutubeCommunityItem(raw: Record<string, unknown>): ScrapedSocialPost | null {
  const rawImages: unknown[] = [];
  if (Array.isArray(raw.images)) rawImages.push(...raw.images);
  if (Array.isArray(raw.imageUrls)) rawImages.push(...raw.imageUrls);
  if (Array.isArray(raw.attachments)) rawImages.push(...raw.attachments);

  const slideUrls = uniqueUrls(
    rawImages.map((img) =>
      typeof img === "string" ? img : img && typeof img === "object" ? str((img as { url?: unknown }).url) : "",
    ),
  );
  if (slideUrls.length === 0) return null;

  const id = str(raw.postId) || str(raw.id) || slideUrls[0]!;
  const handle =
    cleanHandle(str(raw.channelHandle) || str(raw.authorUrl) || str(raw.channelUrl), "youtube") ||
    str(raw.channelName) ||
    str(raw.author) ||
    "unknown";
  const text = str(raw.text) || str(raw.content) || str(raw.postText);

  return {
    platform: "youtube",
    kind: "carousel",
    externalId: `community:${id}`,
    url: str(raw.url) || str(raw.postUrl) || `https://www.youtube.com/post/${id}`,
    authorHandle: handle,
    authorFollowers: parseCount(raw.subscriberCount ?? raw.subscribers),
    title: text.split("\n")[0]?.slice(0, 120) || `YouTube Community post by ${handle}`,
    caption: text,
    publishedAt: str(raw.publishedAt) || str(raw.date) || null,
    slideUrls,
    metrics: {
      views: null,
      likes: parseCount(raw.likes ?? raw.likeCount ?? raw.voteCount) ?? 0,
      comments: parseCount(raw.comments ?? raw.commentCount ?? raw.replyCount) ?? 0,
      shares: null,
      saves: null,
    },
  };
}

export function normalizeYoutubeVideoItem(raw: Record<string, unknown>): ScrapedSocialPost | null {
  const id = str(raw.id) || str(raw.videoId);
  const title = str(raw.title);
  if (!id && !title) return null;

  const handle =
    cleanHandle(str(raw.channelUsername) || str(raw.channelUrl), "youtube") || str(raw.channelName) || "unknown";
  const thumb = str(raw.thumbnailUrl) || (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "");
  const desc = str(raw.text) || str(raw.description);

  return {
    platform: "youtube",
    kind: "video",
    externalId: `video:${id || title}`,
    url: str(raw.url) || (id ? `https://www.youtube.com/watch?v=${id}` : `https://www.youtube.com/@${handle}`),
    authorHandle: handle,
    authorFollowers: parseCount(raw.numberOfSubscribers ?? raw.subscribers),
    title: title || desc.slice(0, 120),
    caption: title && desc ? `${title}\n\n${desc}` : title || desc,
    publishedAt: str(raw.date) || null,
    slideUrls: thumb ? [thumb] : [],
    metrics: {
      views: parseCount(raw.viewCount ?? raw.views),
      likes: parseCount(raw.likes ?? raw.likeCount) ?? 0,
      comments: parseCount(raw.commentsCount ?? raw.comments) ?? 0,
      shares: null,
      saves: null,
    },
  };
}

export function dedupePosts(posts: ScrapedSocialPost[]): ScrapedSocialPost[] {
  const seen = new Set<string>();
  const out: ScrapedSocialPost[] = [];
  for (const post of posts) {
    const key = `${post.platform}:${post.externalId || post.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(post);
  }
  return out;
}

/** True for a real calendar date in the form YYYY-MM-DD. */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/**
 * Drops the posts from before `newerThan` (YYYY-MM-DD, UTC). An actor can
 * return a pinned post that is older than the date, and some actors cannot
 * stop at a date at all. A post with no date stays, because nothing shows that it is old.
 */
export function keepNewerThan(posts: ScrapedSocialPost[], newerThan: string): ScrapedSocialPost[] {
  const limit = Date.parse(`${newerThan}T00:00:00Z`);
  return posts.filter((post) => {
    const published = post.publishedAt ? Date.parse(post.publishedAt) : Number.NaN;
    return Number.isNaN(published) || published >= limit;
  });
}
