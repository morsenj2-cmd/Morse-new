export interface Signal {
  id: string;
  type: "tool" | "startup" | "job" | "news";
  title: string;
  description: string;
  source: string;
  sourceUrl: string;
  tags: {
    roles: string[];
    skills: string[];
    tools: string[];
    industries: string[];
    locations: string[];
    seniority: string[];
  };
  relevanceScore: number;
  createdAt: string;
  fetchedAt: string;
}
