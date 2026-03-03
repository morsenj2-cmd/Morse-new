import { useQuery } from "@tanstack/react-query";
import { fetchSignals } from "@/lib/api/signals";

type UseSignalsParams = {
  type?: string;
  role?: string;
  limit?: number;
};

export function useSignals(params: UseSignalsParams = {}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["signals", params.type ?? "", params.role ?? "", params.limit ?? 20],
    queryFn: () => fetchSignals(params),
  });

  return {
    data,
    isLoading,
    error,
  };
}
