import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { signals, tags, userTags, users } from "@shared/schema";
import { db } from "../db";
import { normalizeRole, normalizeSkill, normalizeTool } from "../lib/tagNormalizer";

type OpportunityRow = typeof signals.$inferSelect;

export type Opportunity = OpportunityRow & {
  isFallback?: boolean;
};

type UserTagProfile = {
  roles: Set<string>;
  skills: Set<string>;
  tools: Set<string>;
};

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function extractSignalTags(raw: unknown) {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  return {
    roles: toStringArray(value.roles).map(normalizeRole),
    skills: toStringArray(value.skills).map(normalizeSkill),
    tools: toStringArray(value.tools).map(normalizeTool),
  };
}

function scoreOpportunityForUser(opportunity: OpportunityRow, profile: UserTagProfile): number {
  const normalizedTags = extractSignalTags(opportunity.tags);

  const roleMatches = normalizedTags.roles.filter((role) => profile.roles.has(role)).length;
  const skillMatches = normalizedTags.skills.filter((skill) => profile.skills.has(skill)).length;
  const toolMatches = normalizedTags.tools.filter((tool) => profile.tools.has(tool)).length;

  const qualityScore = opportunity.relevanceScore ?? 0;
  return roleMatches * 4 + skillMatches * 2 + toolMatches + qualityScore;
}

function sortByScore(
  opportunities: OpportunityRow[],
  profile: UserTagProfile,
): OpportunityRow[] {
  return [...opportunities].sort((a, b) => {
    const scoreDiff = scoreOpportunityForUser(b, profile) - scoreOpportunityForUser(a, profile);
    if (scoreDiff !== 0) return scoreDiff;

    const relevanceDiff = (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0);
    if (relevanceDiff !== 0) return relevanceDiff;

    const createdAtDiff = new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime();
    if (createdAtDiff !== 0) return createdAtDiff;

    return a.id.localeCompare(b.id);
  });
}

async function getUserTagProfile(userId: string): Promise<UserTagProfile> {
  const tagRows = await db
    .select({ name: tags.name })
    .from(userTags)
    .innerJoin(tags, eq(userTags.tagId, tags.id))
    .where(eq(userTags.userId, userId));

  return {
    roles: new Set(tagRows.map((row) => normalizeRole(row.name))),
    skills: new Set(tagRows.map((row) => normalizeSkill(row.name))),
    tools: new Set(tagRows.map((row) => normalizeTool(row.name))),
  };
}

async function getUserLastSeenAt(userId: string): Promise<Date | null> {
  const [user] = await db
    .select({ lastSeenAt: users.lastSeenAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return user?.lastSeenAt ?? null;
}

async function getRecentJobOpportunities(limit: number): Promise<OpportunityRow[]> {
  return db
    .select()
    .from(signals)
    .where(eq(signals.type, "job"))
    .orderBy(desc(signals.createdAt), desc(signals.relevanceScore))
    .limit(Math.max(limit * 4, 20));
}

export async function getNewSinceLastVisit(userId: string, limit: number): Promise<Opportunity[]> {
  const safeLimit = Math.max(1, limit);
  const [profile, lastSeenAt] = await Promise.all([
    getUserTagProfile(userId),
    getUserLastSeenAt(userId),
  ]);

  const primaryCandidates = lastSeenAt
    ? await db
        .select()
        .from(signals)
        .where(and(eq(signals.type, "job"), gt(signals.createdAt, lastSeenAt)))
        .orderBy(desc(signals.createdAt), desc(signals.relevanceScore))
        .limit(Math.max(safeLimit * 4, 20))
    : await getRecentJobOpportunities(safeLimit);

  const rankedPrimary = sortByScore(primaryCandidates, profile).slice(0, safeLimit);

  const minimumDeltaSlots = Math.min(3, safeLimit);
  if (rankedPrimary.length >= minimumDeltaSlots) {
    return rankedPrimary;
  }

  const existingIds = new Set(rankedPrimary.map((opportunity) => opportunity.id));
  const backfillCandidates = await getRecentJobOpportunities(safeLimit);
  const rankedBackfill = sortByScore(backfillCandidates, profile)
    .filter((opportunity) => !existingIds.has(opportunity.id))
    .slice(0, safeLimit - rankedPrimary.length)
    .map((opportunity) => ({ ...opportunity, isFallback: true }));

  return [...rankedPrimary, ...rankedBackfill].slice(0, safeLimit);
}

export async function updateUserLastSeen(userId: string): Promise<void> {
  await db
    .update(users)
    .set({ lastSeenAt: sql`now()` })
    .where(eq(users.id, userId));
}

export async function getOpportunityRadar(userId: string, limit: number) {
  const safeLimit = Math.max(1, limit);
  const [profile, allJobs, newSinceLastVisit] = await Promise.all([
    getUserTagProfile(userId),
    getRecentJobOpportunities(safeLimit),
    getNewSinceLastVisit(userId, safeLimit),
  ]);

  const newIds = new Set(newSinceLastVisit.map((opportunity) => opportunity.id));
  const rankedRecommended = sortByScore(allJobs, profile)
    .filter((opportunity) => !newIds.has(opportunity.id))
    .slice(0, safeLimit);

  return {
    newSinceLastVisit,
    recommended: rankedRecommended,
  } as const;
}
