import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { notifications, signals, tags, userTags } from "@shared/schema";
import { db } from "../db";
import { normalizeRole, normalizeSkill, normalizeTool } from "../lib/tagNormalizer";

type SignalTags = {
  roles?: string[];
  skills?: string[];
  tools?: string[];
  industries?: string[];
};

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function extractSignalTags(raw: unknown): SignalTags {
  if (!raw || typeof raw !== "object") {
    return {};
  }

  const tagsValue = raw as Record<string, unknown>;
  return {
    roles: toStringArray(tagsValue.roles),
    skills: toStringArray(tagsValue.skills),
    tools: toStringArray(tagsValue.tools),
    industries: toStringArray(tagsValue.industries),
  };
}

function overlapCount(source: string[], target: Set<string>): number {
  let count = 0;
  for (const value of source) {
    if (target.has(value)) {
      count += 1;
    }
  }

  return count;
}

export async function generateUserSignalAlerts(userId: string) {
  try {
    if (!userId) {
      return { created: 0, reason: "missing_user_id" };
    }

    const userTagRows = await db
      .select({ name: tags.name })
      .from(userTags)
      .innerJoin(tags, eq(userTags.tagId, tags.id))
      .where(eq(userTags.userId, userId));

    const normalizedRoles = new Set(userTagRows.map((row) => normalizeRole(row.name)));
    const normalizedSkills = new Set(userTagRows.map((row) => normalizeSkill(row.name)));
    const normalizedTools = new Set(userTagRows.map((row) => normalizeTool(row.name)));

    if (
      normalizedRoles.size === 0 &&
      normalizedSkills.size === 0 &&
      normalizedTools.size === 0
    ) {
      return { created: 0, reason: "no_user_profile_tags" };
    }

    const recentSignals = await db
      .select({
        id: signals.id,
        title: signals.title,
        type: signals.type,
        source: signals.source,
        tags: signals.tags,
        relevanceScore: signals.relevanceScore,
        createdAt: signals.createdAt,
      })
      .from(signals)
      .where(gte(signals.createdAt, sql`now() - interval '14 days'`))
      .orderBy(desc(signals.relevanceScore), desc(signals.createdAt))
      .limit(150);

    const scoredSignals = recentSignals
      .map((signal) => {
        const parsedTags = extractSignalTags(signal.tags);
        const score =
          overlapCount(parsedTags.roles ?? [], normalizedRoles) * 3 +
          overlapCount(parsedTags.skills ?? [], normalizedSkills) * 2 +
          overlapCount(parsedTags.tools ?? [], normalizedTools);

        return {
          ...signal,
          matchScore: score,
        };
      })
      .filter((signal) => signal.matchScore >= 2)
      .sort((a, b) => b.matchScore - a.matchScore || (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0))
      .slice(0, 20);

    if (scoredSignals.length === 0) {
      return { created: 0, reason: "no_matching_signals" };
    }

    const candidateSignalIds = scoredSignals.map((signal) => signal.id);
    const existingAlerts = await db
      .select({ entityId: notifications.entityId })
      .from(notifications)
      .where(
        and(
          eq(notifications.recipientId, userId),
          eq(notifications.type, "signal_alert"),
          inArray(notifications.entityId, candidateSignalIds),
        ),
      );

    const existingAlertIds = new Set(existingAlerts.map((alert) => alert.entityId));

    const rowsToInsert = scoredSignals
      .filter((signal) => !existingAlertIds.has(signal.id))
      .map((signal) => ({
        recipientId: userId,
        actorId: userId,
        type: "signal_alert",
        entityId: signal.id,
      }));

    if (rowsToInsert.length === 0) {
      return { created: 0, reason: "duplicates_filtered" };
    }

    await db.insert(notifications).values(rowsToInsert);

    return {
      created: rowsToInsert.length,
      scannedSignals: recentSignals.length,
      matchedSignals: scoredSignals.length,
    };
  } catch (error) {
    console.error("Failed generating user signal alerts", { userId, error });
    return { created: 0, reason: "exception" };
  }
}
