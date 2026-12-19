import type { TemplateRecord } from "../types.js";

/**
 * Option A pricing & credit rates for Edos:
 *
 * - Standard carousels (Editorial Paper, Dark Editorial, Quote / Post Cards,
 *   Revibe Shapes), splitting talks into ideas, and idea rewrites cost 0 AI
 *   art credits and are included with every plan (15/mo on Free, Unlimited*
 *   with fair-use ceilings on Solo, Creator, and Pro).
 * - AI Art Credits meter only OpenAI image-generation actions: Revibe 3D/2D
 *   carousels (6 credits) and single AI slide image / mascot generations
 *   (2 credits).
 * - Manual text edits, brand photo uploads, Revibe Shapes vector re-rolls, and
 *   ZIP downloads are always Free.
 */

export type CreditPlanId = "free" | "solo" | "creator" | "pro";

export type CreditAction =
  | "starter"
  | "extract_ideas"
  | "refine_idea"
  | "standard_carousel"
  | "premium_carousel"
  | "slide_image"
  | "adjustment";

export const STARTER_CREDITS = 18;

export const CREDIT_RATES = {
  extract_ideas: 0,
  refine_idea: 0,
  standard_carousel: 0,
  premium_carousel: 6,
  slide_image: 2,
} as const;

export interface CreditPlanInfo {
  id: CreditPlanId;
  name: string;
  priceMonthlyUsd: number;
  /** AI art credits granted (one-time on Free, monthly on paid plans). */
  credits: number;
  cadence: "one_time" | "monthly";
  /** Monthly allowance for standard carousels (fair-use ceiling on unlimited plans). */
  standardMonthlyLimit: number;
  standardUnlimited: boolean;
  standardLabel: string;
  summary: string;
}

export const CREDIT_PLANS: readonly CreditPlanInfo[] = [
  {
    id: "free",
    name: "Free",
    priceMonthlyUsd: 0,
    credits: STARTER_CREDITS,
    cadence: "one_time",
    standardMonthlyLimit: 15,
    standardUnlimited: false,
    standardLabel: "15 / month",
    summary: "15 standard carousels/month + 18 starter AI art credits (3 Revibe 3D carousels).",
  },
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
  return CREDIT_PLANS.find((p) => p.id === planId) ?? CREDIT_PLANS[0]!;
}

/** True when a template generates per-slide AI raster images via OpenAI. */
export function isPremiumImageTemplate(template: Pick<TemplateRecord, "slot_schema">): boolean {
  const mode = template.slot_schema.visuals?.mode;
  return mode === "3d_object" || mode === "3d_mascot" || mode === "2d_object";
}

/** Credit cost to generate one carousel variant of a template. */
export function carouselCreditCost(template: Pick<TemplateRecord, "slot_schema">): {
  action: "standard_carousel" | "premium_carousel";
  credits: number;
} {
  if (isPremiumImageTemplate(template)) {
    return { action: "premium_carousel", credits: CREDIT_RATES.premium_carousel };
  }
  return { action: "standard_carousel", credits: CREDIT_RATES.standard_carousel };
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
