const normalizeBase = (input: string): string =>
  input
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const roleSynonyms: Record<string, string> = {
  pm: "product-manager",
  "product-manager": "product-manager",
  "software-engineer": "software-engineer",
  "frontend-engineer": "frontend-engineer",
  "back-end-engineer": "backend-engineer",
};

const toolSynonyms: Record<string, string> = {
  nextjs: "nextjs",
  "next-js": "nextjs",
  nodejs: "nodejs",
  "node-js": "nodejs",
  reactjs: "react",
};

const skillSynonyms: Record<string, string> = {
  js: "javascript",
  ts: "typescript",
  ai: "artificial-intelligence",
  ml: "machine-learning",
};

const locationSynonyms: Record<string, string> = {
  sf: "san-francisco",
  "san-fran": "san-francisco",
  nyc: "new-york-city",
  "new-york": "new-york-city",
};

const normalizeWithMap = (input: string, synonyms: Record<string, string>): string => {
  const key = normalizeBase(input);
  return synonyms[key] ?? key;
};

export function normalizeRole(input: string): string {
  return normalizeWithMap(input, roleSynonyms);
}

export function normalizeTool(input: string): string {
  return normalizeWithMap(input, toolSynonyms);
}

export function normalizeSkill(input: string): string {
  return normalizeWithMap(input, skillSynonyms);
}

export function normalizeLocation(input: string): string {
  return normalizeWithMap(input, locationSynonyms);
}

type RawTags = {
  roles?: string[];
  tools?: string[];
  skills?: string[];
  industries?: string[];
  locations?: string[];
  seniority?: string[];
};

const normalizeList = (
  values: string[] | undefined,
  mapper: (value: string) => string = normalizeBase,
): string[] => {
  const normalized = (values ?? [])
    .map((value) => mapper(value))
    .filter(Boolean);

  return [...new Set(normalized)];
};

export function normalizeTags(raw: RawTags) {
  return {
    roles: normalizeList(raw.roles, normalizeRole),
    tools: normalizeList(raw.tools, normalizeTool),
    skills: normalizeList(raw.skills, normalizeSkill),
    industries: normalizeList(raw.industries),
    locations: normalizeList(raw.locations, normalizeLocation),
    seniority: normalizeList(raw.seniority),
  };
}
