import { useEffect, useState } from "react";
import { api } from "./api";

let known: boolean | null = null;
let pending: Promise<boolean> | null = null;

/** Whether this server offers the agent. False until the server says so, so a site without it never shows the links. */
export function useAgentEnabled(): boolean {
  const [enabled, setEnabled] = useState(known ?? false);
  useEffect(() => {
    if (known !== null) return;
    let live = true;
    pending ??= api
      .meta()
      .then((m) => (known = m.agent))
      .catch(() => {
        pending = null; // try again on the next mount
        return false;
      });
    void pending.then((v) => live && setEnabled(v));
    return () => {
      live = false;
    };
  }, []);
  return enabled;
}
