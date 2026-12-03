import * as React from "react";
import { CrisisDialog } from "./CrisisDialog";

const CrisisContext = React.createContext<() => void>(() => {});

/** Lets any screen (matching, self-checks) open the crisis dialog (FR-15, FR-25). */
export function CrisisProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const openCrisis = React.useCallback(() => setOpen(true), []);
  return (
    <CrisisContext.Provider value={openCrisis}>
      {children}
      <CrisisDialog open={open} onOpenChange={setOpen} />
    </CrisisContext.Provider>
  );
}

export const useCrisis = () => React.useContext(CrisisContext);
