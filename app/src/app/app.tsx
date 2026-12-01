import { LockKeyhole } from "lucide-react";
import { RedactionWorkspace } from "@/features/redaction/components/redaction-workspace";
import { BrandMark } from "@/shared/components/brand-mark";

export function App() {
  return (
    <>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-brand">
            <BrandMark />
            <span>Veilframe</span>
          </div>
          <div className="app-privacy">
            <LockKeyhole size={14} aria-hidden="true" />
            On this device
          </div>
        </div>
      </header>
      <main className="app-main">
        <h1>Video redaction</h1>
        <RedactionWorkspace />
      </main>
    </>
  );
}
