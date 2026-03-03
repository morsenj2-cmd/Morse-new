import { inArray } from "drizzle-orm";
import { signals } from "@shared/schema";
import { db } from "../db";
import { normalizeRole, normalizeTags } from "../lib/tagNormalizer";

type NewsApiArticle = {
  title?: string | null;
  description?: string | null;
  url?: string | null;
  source?: {
    name?: string | null;
  } | null;
};

type NewsApiResponse = {
  status?: string;
  articles?: NewsApiArticle[];
  message?: string;
};

const NEWS_API_URL = "https://newsapi.org/v2/everything";
const ROLE_KEYWORDS = [
  "developer",
  "engineer",
  "founder",
  "ceo",
  "cto",
  "product manager",
  "designer",
  "marketer",
  "investor",
];

const INDUSTRY_KEYWORDS = [
  "ai",
  "fintech",
  "saas",
  "devtools",
  "cybersecurity",
  "cloud",
  "ecommerce",
  "startup",
  "web3",
  "biotech",
];

function inferRoleTags(text: string): string[] {
  const lowerText = text.toLowerCase();
  return ROLE_KEYWORDS
    .filter((keyword) => lowerText.includes(keyword))
    .map((keyword) => normalizeRole(keyword));
}

function inferIndustryTags(text: string): string[] {
  const lowerText = text.toLowerCase();
  return INDUSTRY_KEYWORDS.filter((keyword) => lowerText.includes(keyword));
}

export async function ingestNewsSignals() {
  try {
    const apiKey = process.env.NEWS_API_KEY;
    if (!apiKey) {
      console.warn("NEWS_API_KEY missing; skipping news ingestion.");
      return { inserted: 0, skipped: 0, reason: "missing_key" };
    }

    const params = new URLSearchParams({
      q: "(startup OR technology OR developer tools OR SaaS OR AI)",
      language: "en",
      sortBy: "publishedAt",
      pageSize: "30",
      apiKey,
    });

    const response = await fetch(`${NEWS_API_URL}?${params.toString()}`);

    if (!response.ok) {
      console.warn(`News ingestion failed: ${response.status} ${response.statusText}`);
      return { inserted: 0, skipped: 0, reason: "request_failed" };
    }

    const payload = (await response.json()) as NewsApiResponse;
    if (payload.status !== "ok") {
      console.warn(`News API returned non-ok payload: ${payload.message ?? "unknown error"}`);
      return { inserted: 0, skipped: 0, reason: "invalid_payload" };
    }

    const articles = (payload.articles ?? []).filter((article) => Boolean(article.url));
    if (articles.length === 0) {
      return { inserted: 0, skipped: 0, reason: "no_articles" };
    }

    const urls = [...new Set(articles.map((article) => article.url!).filter(Boolean))];
    const existing = await db
      .select({ sourceUrl: signals.sourceUrl })
      .from(signals)
      .where(inArray(signals.sourceUrl, urls));

    const existingUrls = new Set(existing.map((row) => row.sourceUrl));
    const seenInBatch = new Set<string>();
    const now = new Date();

    const rows = articles
      .filter((article) => {
        const sourceUrl = article.url!;
        if (existingUrls.has(sourceUrl) || seenInBatch.has(sourceUrl)) {
          return false;
        }

        seenInBatch.add(sourceUrl);
        return true;
      })
      .map((article) => {
        const text = `${article.title ?? ""} ${article.description ?? ""}`.trim();
        const tags = normalizeTags({
          roles: inferRoleTags(text),
          industries: inferIndustryTags(text),
        });

        return {
          type: "news",
          title: article.title?.trim() || "Untitled News",
          description: article.description?.trim() || "",
          source: "news_api",
          sourceUrl: article.url!,
          tags,
          fetchedAt: now,
        };
      });

    if (rows.length > 0) {
      await db.insert(signals).values(rows);
    }

    return { inserted: rows.length, skipped: articles.length - rows.length };
  } catch (error) {
    console.error("News ingestion crashed", error);
    return { inserted: 0, skipped: 0, reason: "exception" };
  }
}
