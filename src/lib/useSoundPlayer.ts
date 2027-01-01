import { useEffect, useState } from "react";
import { getPlayerSnapshot, subscribePlayer, type PlayerSnapshot } from "./soundPlayer";

/** Live player state for the mini player and the sound options. */
export function useSoundPlayer(): PlayerSnapshot {
  const [snap, setSnap] = useState<PlayerSnapshot>(() => getPlayerSnapshot());
  useEffect(() => {
    setSnap(getPlayerSnapshot());
    return subscribePlayer(() => setSnap(getPlayerSnapshot()));
  }, []);
  return snap;
}
