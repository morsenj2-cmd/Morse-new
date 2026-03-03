import { inArray } from "drizzle-orm";
import { signals } from "@shared/schema";
import { db } from "../db";
import { normalizeRole, normalizeTags, normalizeTool } from "../lib/tagNormalizer";

type ProductHuntTopic = {
  name?: string | null;
};

type ProductHuntProduct = {
  name?: string | null;
  tagline?: string | null;
  description?: string | null;
  url?: string | null;
  topics?: {
    edges?: Array<{
      node?: ProductHuntTopic | null;
    }>;
  } | null;
};

type ProductHuntResponse = {
  data?: {
    posts?: {
      edges?: Array<{
        node?: ProductHuntProduct | null;
      }>;
    };
  };
};

const PRODUCT_HUNT_GRAPHQL_URL = "https://api.producthunt.com/v2/api/graphql";

const ROLE_KEYWORDS = [
  "engineer",
  "developer",
  "designer",
  "founder",
  "manager",
  "marketer",
  "product",
];

function extractTopicNames(product: ProductHuntProduct): string[] {
  return (product.topics?.edges ?? [])
    .map((edge) => edge.node?.name?.trim() ?? "")
    .filter(Boolean);
}

function toRoleTags(topicNames: string[]): string[] {
  return topicNames
    .filter((topic) => {
      const lowered = topic.toLowerCase();
      return ROLE_KEYWORDS.some((keyword) => lowered.includes(keyword));
    })
    .map((topic) => normalizeRole(topic));
}

function toToolTags(product: ProductHuntProduct, topicNames: string[]): string[] {
  const candidates = [product.name ?? "", ...topicNames].filter(Boolean);
  return candidates.map((value) => normalizeTool(value));
}

export async function ingestProductHunt() {
  try {
    const token = process.env.PRODUCT_HUNT_TOKEN;
    if (!token) {
      console.warn("PRODUCT_HUNT_TOKEN missing; skipping Product Hunt ingestion.");
      return { inserted: 0, skipped: 0, reason: "missing_token" };
    }

    const query = `
      query TopProductsToday {
        posts(order: VOTES, postedAfter: \"today\", first: 25) {
          edges {
            node {
              name
              tagline
              description
              url
              topics(first: 10) {
                edges {
                  node {
                    name
                  }
                }
              }
            }
          }
        }
      }
    `;

    const response = await fetch(PRODUCT_HUNT_GRAPHQL_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query }),
    });

    if (!response.ok) {
      console.warn(`Product Hunt ingestion failed: ${response.status} ${response.statusText}`);
      return { inserted: 0, skipped: 0, reason: "request_failed" };
    }

    const payload = (await response.json()) as ProductHuntResponse;
    const products = (payload.data?.posts?.edges ?? [])
      .map((edge) => edge.node)
      .filter((node): node is ProductHuntProduct => Boolean(node?.url));

    if (products.length === 0) {
      return { inserted: 0, skipped: 0, reason: "no_products" };
    }

    const urls = [...new Set(products.map((product) => product.url!).filter(Boolean))];
    const existing = await db
      .select({ sourceUrl: signals.sourceUrl })
      .from(signals)
      .where(inArray(signals.sourceUrl, urls));

    const existingUrls = new Set(existing.map((row) => row.sourceUrl));
    const seenInBatch = new Set<string>();
    const now = new Date();

    const rows = products
      .filter((product) => {
        const sourceUrl = product.url!;
        if (existingUrls.has(sourceUrl) || seenInBatch.has(sourceUrl)) {
          return false;
        }

        seenInBatch.add(sourceUrl);
        return true;
      })
      .map((product) => {
        const topicNames = extractTopicNames(product);
        const tags = normalizeTags({
          tools: toToolTags(product, topicNames),
          roles: toRoleTags(topicNames),
        });

        return {
          type: "tool",
          title: product.name?.trim() || "Untitled Product",
          description: product.tagline?.trim() || product.description?.trim() || "",
          source: "product_hunt",
          sourceUrl: product.url!,
          tags,
          fetchedAt: now,
        };
      });

    if (rows.length > 0) {
      await db.insert(signals).values(rows);
    }

    return { inserted: rows.length, skipped: products.length - rows.length };
  } catch (error) {
    console.error("Product Hunt ingestion crashed", error);
    return { inserted: 0, skipped: 0, reason: "exception" };
  }
}
