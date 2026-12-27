import { useEffect, useEffectEvent } from "react";

export function useCancelOnEscape(active: boolean, cancel: () => void) {
  const onCancel = useEffectEvent(cancel);
  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active]);
}
