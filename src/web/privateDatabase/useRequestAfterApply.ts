import { useEffect, useState } from "react";

export type RequestAfterApply = { waiting: boolean; requestAfterApply: () => void };

// 自動の反映が終わってから依頼する。先に依頼すると、あとから届く自動の反映が手順なしで返り、構成図が実際の手順を示せない
export const useRequestAfterApply = (applying: boolean, request: () => void): RequestAfterApply => {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting || applying) return;
    setWaiting(false);
    request();
  }, [waiting, applying]);
  return { waiting, requestAfterApply: () => setWaiting(true) };
};
