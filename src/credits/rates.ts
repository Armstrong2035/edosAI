import { isCodeArtMode, isPhotoArtMode, type ArtMode, type TemplateRecord } from "../types.js";

/**
 * Pricing & credit rates for Edos:
 *
 * - There is no free plan and no free trial. Every AI step needs a paid plan (Solo, Creator or Pro),
 *   or staff access (src/accounts/staff.ts).
 * - Standard carousels (Editorial Paper, Dark Editorial, Quote / Post Cards,
 *   Revibe Shapes), splitting talks into ideas, idea rewrites, cover options and
 *   styles read from a picture cost 0 AI
 *   art credits and are included with every plan (Unlimited* with fair-use
 *   ceilings).
 * - AI Art Credits meter only OpenAI image-generation actions: Revibe 3D/2D and
 *   Comic Strip carousels (6 credits), Revibe Photo and Cinematic carousels (10 credits), single AI
 *   slide image / mascot generations (2 credits) and single AI photos or film stills (3 credits).
 *   A photo is made at a higher quality and costs about 4x a cutout.
 * - Manual text edits, brand photo uploads, Revibe Shapes vector re-rolls, and
 *   ZIP downloads are always Free.
 */

/** "free" is the stored id of a workspace with no paid plan. It is not a plan that anyone can choose. */
export type CreditPlanId = "free" | "solo" | "creator" | "pro";

export type CreditAction =
  /** Only in old ledger rows: accounts made before 2026-12-20 got free starter credits. */
  | "starter"
  | "extract_ideas"
  | "refine_idea"
  | "cover_options"
  | "picture_style"
  | "standard_carousel"
  | "premium_carousel"
  | "photo_carousel"
  | "slide_image"
  | "slide_photo"
  | "adjustment";

/**
 * Plan credits roll over each month while the plan renews. When the plan ends, the unused plan credits
 * expire. They come back if the workspace starts a plan again within this number of days. Credit
 * packs never expire. The FAQ of public/landing.html states this number too.
 */
export const PLAN_CREDITS_COMEBACK_DAYS = 30;

export const CREDIT_RATES = {
  extract_ideas: 0,
  refine_idea: 0,
  cover_options: 0,
  picture_style: 0,
  standard_carousel: 0,
  premium_carousel: 6,
  photo_carousel: 10,
  slide_image: 2,
  slide_photo: 3,
} as const;

export interface CreditPlanInfo {
  id: CreditPlanId;
  name: string;
  priceMonthlyUsd: number;
  /** AI art credits granted each month. */
  credits: number;
  cadence: "none" | "monthly";
  /** Monthly allowance for standard carousels (fair-use ceiling on unlimited plans). */
  standardMonthlyLimit: number;
  standardUnlimited: boolean;
  standardLabel: string;
  summary: string;
}

/** The state of a workspace with no paid plan: it can use no AI step. */
export const NO_PLAN: CreditPlanInfo = {
  id: "free",
  name: "No plan",
  priceMonthlyUsd: 0,
  credits: 0,
  cadence: "none",
  standardMonthlyLimit: 0,
  standardUnlimited: false,
  standardLabel: "None",
  summary: "Choose a plan to use Edos.",
};

/** The plans that a customer can buy. */
export const CREDIT_PLANS: readonly CreditPlanInfo[] = [
  {
    id: "solo",
    name: "Solo",
    priceMonthlyUsd: 9,
    credits: 60,
    cadence: "monthly",
    standardMonthlyLimit: 300,
    standardUnlimited: true,
    standardLabel: "Unlimited*",
    summary: "Unlimited standard carousels (300/mo fair use) + 60 AI art credits/month (10 Revibe 3D carousels).",
  },
  {
    id: "creator",
    name: "Creator",
    priceMonthlyUsd: 19,
    credits: 200,
    cadence: "monthly",
    standardMonthlyLimit: 1000,
    standardUnlimited: true,
    standardLabel: "Unlimited*",
    summary: "Unlimited standard carousels (1,000/mo fair use) + 200 AI art credits/month (33 Revibe 3D carousels).",
  },
  {
    id: "pro",
    name: "Pro",
    priceMonthlyUsd: 49,
    credits: 650,
    cadence: "monthly",
    standardMonthlyLimit: 3000,
    standardUnlimited: true,
    standardLabel: "Unlimited*",
    summary: "Unlimited standard carousels (3,000/mo fair use), unlimited brands + 650 AI art credits/month.",
  },
];

export function planInfoFor(planId: string): CreditPlanInfo {
  return CREDIT_PLANS.find((p) => p.id === planId) ?? NO_PLAN;
}

export type CreditTopupId = "topup_50" | "topup_150";

export interface CreditTopupPack {
  id: CreditTopupId;
  name: string;
  credits: number;
  priceUsd: number;
  summary: string;
}

/** One-time AI art credit packs (never expire). */
export const CREDIT_TOPUPS: readonly CreditTopupPack[] = [
  {
    id: "topup_50",
    name: "50 AI art credits",
    credits: 50,
    priceUsd: 7,
    summary: "8 Revibe 3D/2D carousels or 25 AI slide images. Never expires.",
  },
  {
    id: "topup_150",
    name: "150 AI art credits",
    credits: 150,
    priceUsd: 18,
    summary: "25 Revibe 3D/2D carousels or 75 AI slide images. Best value.",
  },
];

export function topupInfoFor(id: string): CreditTopupPack | null {
  return CREDIT_TOPUPS.find((p) => p.id === id) ?? null;
}

/** True when a template generates per-slide AI raster images via OpenAI: every art mode but the art that code draws. */
export function isPremiumImageTemplate(template: Pick<TemplateRecord, "slot_schema">): boolean {
  const mode = template.slot_schema.visuals?.mode;
  return mode !== undefined && !isCodeArtMode(mode);
}

/** Credit cost to generate one carousel variant of a template. */
export function carouselCreditCost(template: Pick<TemplateRecord, "slot_schema">): {
  action: "standard_carousel" | "premium_carousel" | "photo_carousel";
  credits: number;
} {
  if (isPhotoArtMode(template.slot_schema.visuals?.mode)) {
    return { action: "photo_carousel", credits: CREDIT_RATES.photo_carousel };
  }
  if (isPremiumImageTemplate(template)) {
    return { action: "premium_carousel", credits: CREDIT_RATES.premium_carousel };
  }
  return { action: "standard_carousel", credits: CREDIT_RATES.standard_carousel };
}

/** Credit cost of one new AI image for a slide: a photo or a film still costs more than a cutout. */
export function slideImageCreditCost(mode: ArtMode | undefined): { action: "slide_image" | "slide_photo"; credits: number } {
  return isPhotoArtMode(mode)
    ? { action: "slide_photo", credits: CREDIT_RATES.slide_photo }
    : { action: "slide_image", credits: CREDIT_RATES.slide_image };
}

/** Total AI art credit cost for a run across selected templates and variants per template. */
export function runCreditCost(
  templates: ReadonlyArray<Pick<TemplateRecord, "slot_schema">>,
  variantsPerTemplate: number,
): number {
  let total = 0;
  for (const t of templates) {
    total += carouselCreditCost(t).credits * variantsPerTemplate;
  }
  return total;
}
