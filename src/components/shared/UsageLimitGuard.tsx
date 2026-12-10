"use client";

import { useEffect, useState } from "react";
import { usePro } from "@/lib/billing/ProProvider";
import { FREE_DAILY_LIMIT, getUsage } from "@/lib/usage";
import { UsageLimitModal } from "@/components/shared/UsageLimitModal";

export function UsageLimitGuard() {
  const { isPro } = usePro();
  const [usedToday, setUsedToday] = useState(0);
  useEffect(() => {
    const update = () => setUsedToday(getUsage().dailyCount);
    update();
    window.addEventListener("pfmpdf:usage-updated", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("pfmpdf:usage-updated", update);
      window.removeEventListener("storage", update);
    };
  }, []);
  if (isPro || usedToday < FREE_DAILY_LIMIT) return null;
  return <UsageLimitModal usedToday={usedToday} onClose={null} />;
}
