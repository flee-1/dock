import { useEffect, useState } from "react";

/**
 * Keeps a transient toast message mounted briefly while its exit animation plays
 * so appearing and disappearing feel calm and continuous.
 */
export function useAnimatedToast(message: string | null, exitMs = 190) {
  const [rendered, setRendered] = useState<string | null>(message);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (message) {
      setRendered(message);
      setLeaving(false);
      return;
    }
    if (!rendered) return;
    setLeaving(true);
    const t = window.setTimeout(() => {
      setRendered(null);
      setLeaving(false);
    }, exitMs);
    return () => window.clearTimeout(t);
  }, [exitMs, message, rendered]);

  return { rendered, leaving };
}
