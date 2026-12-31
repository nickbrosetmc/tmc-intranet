import { useCallback, useEffect, useState } from "react";
import { backlogApi, type BacklogPayload } from "./backlog";

export interface BacklogState {
  data: BacklogPayload | null;
  /** Set when the last load failed and there's nothing to show. */
  error: string | null;
  includeClosed: boolean;
  setIncludeClosed: (v: boolean) => void;
  refresh: () => Promise<void>;
}

export function useBacklog(): BacklogState {
  const [data, setData] = useState<BacklogPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [includeClosed, setIncludeClosed] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setData(await backlogApi.list(includeClosed));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [includeClosed]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { data, error, includeClosed, setIncludeClosed, refresh };
}
