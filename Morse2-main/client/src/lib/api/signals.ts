import type { Signal } from "@/types/signal";

type FetchSignalsParams = {
  type?: string;
  role?: string;
  limit?: number;
};

function buildSignalsQuery(params?: FetchSignalsParams): string {
  if (!params) {
    return "";
  }

  const searchParams = new URLSearchParams();

  if (params.type?.trim()) {
    searchParams.set("type", params.type.trim());
  }

  if (params.role?.trim()) {
    searchParams.set("role", params.role.trim());
  }

  if (typeof params.limit === "number" && Number.isFinite(params.limit)) {
    searchParams.set("limit", String(Math.floor(params.limit)));
  }

  const query = searchParams.toString();
  return query ? `?${query}` : "";
}

export async function fetchSignals(params?: FetchSignalsParams): Promise<Signal[]> {
  const query = buildSignalsQuery(params);
  const response = await fetch(`/api/signals${query}`, {
    credentials: "include",
  });

  if (!response.ok) {
    const message = (await response.text()) || response.statusText;
    throw new Error(`Failed to fetch signals (${response.status}): ${message}`);
  }

  const payload = (await response.json()) as { items?: Signal[] };
  return Array.isArray(payload.items) ? payload.items : [];
}
