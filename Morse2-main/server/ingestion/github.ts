import { inArray } from "drizzle-orm";
import { signals } from "@shared/schema";
import { db } from "../db";
import { normalizeSkill, normalizeTags, normalizeTool } from "../lib/tagNormalizer";

type GithubRepository = {
  full_name?: string;
  name?: string;
  description?: string | null;
  html_url?: string;
  topics?: string[];
  language?: string | null;
};

type GithubSearchResponse = {
  items?: GithubRepository[];
};

const GITHUB_SEARCH_URL = "https://api.github.com/search/repositories";

function recentDate(daysAgo: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

function inferSkillTags(repo: GithubRepository): string[] {
  const topicSkills = (repo.topics ?? []).map((topic) => normalizeSkill(topic));
  const languageSkill = repo.language ? [normalizeSkill(repo.language)] : [];
  return [...topicSkills, ...languageSkill];
}

function inferToolTags(repo: GithubRepository): string[] {
  const names = [repo.name ?? "", repo.full_name ?? ""].filter(Boolean);
  return names.map((value) => normalizeTool(value));
}

export async function ingestGithubTrending() {
  try {
    const token = process.env.GITHUB_TOKEN;
    if (!token) {
      console.warn("GITHUB_TOKEN missing; skipping GitHub ingestion.");
      return { inserted: 0, skipped: 0, reason: "missing_token" };
    }

    const query = `created:>${recentDate(7)} stars:>10`;
    const params = new URLSearchParams({
      q: query,
      sort: "stars",
      order: "desc",
      per_page: "30",
    });

    const response = await fetch(`${GITHUB_SEARCH_URL}?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });

    const remaining = Number(response.headers.get("x-ratelimit-remaining") ?? "-1");
    const reset = Number(response.headers.get("x-ratelimit-reset") ?? "0");

    if (response.status === 403 && remaining === 0) {
      const resetAt = reset > 0 ? new Date(reset * 1000).toISOString() : null;
      console.warn(`GitHub rate limit reached. Reset at: ${resetAt ?? "unknown"}`);
      return { inserted: 0, skipped: 0, reason: "rate_limited", resetAt };
    }

    if (!response.ok) {
      console.warn(`GitHub ingestion failed: ${response.status} ${response.statusText}`);
      return { inserted: 0, skipped: 0, reason: "request_failed" };
    }

    const payload = (await response.json()) as GithubSearchResponse;
    const repositories = (payload.items ?? []).filter((repo) => Boolean(repo.html_url));

    if (repositories.length === 0) {
      return { inserted: 0, skipped: 0, reason: "no_repositories" };
    }

    const urls = [...new Set(repositories.map((repo) => repo.html_url!).filter(Boolean))];
    const existing = await db
      .select({ sourceUrl: signals.sourceUrl })
      .from(signals)
      .where(inArray(signals.sourceUrl, urls));

    const existingUrls = new Set(existing.map((row) => row.sourceUrl));
    const seenInBatch = new Set<string>();
    const now = new Date();

    const rows = repositories
      .filter((repo) => {
        const sourceUrl = repo.html_url!;
        if (existingUrls.has(sourceUrl) || seenInBatch.has(sourceUrl)) {
          return false;
        }

        seenInBatch.add(sourceUrl);
        return true;
      })
      .map((repo) => {
        const tags = normalizeTags({
          tools: inferToolTags(repo),
          skills: inferSkillTags(repo),
        });

        return {
          type: "tool",
          title: repo.full_name || repo.name || "Untitled Repository",
          description: repo.description?.trim() || "",
          source: "github",
          sourceUrl: repo.html_url!,
          tags,
          fetchedAt: now,
        };
      });

    if (rows.length > 0) {
      await db.insert(signals).values(rows);
    }

    return { inserted: rows.length, skipped: repositories.length - rows.length };
  } catch (error) {
    console.error("GitHub ingestion crashed", error);
    return { inserted: 0, skipped: 0, reason: "exception" };
  }
}
