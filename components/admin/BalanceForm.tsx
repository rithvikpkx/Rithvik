"use client";
import { useState, useTransition } from "react";

/** Saves the OpenAI balance shown on platform.openai.com/settings/organization/billing (OpenAI has no balance API).
 *  Enter it after each top-up; the dashboard subtracts exact spend from then on. */
export default function BalanceForm({ save }: { save: (usd: number) => Promise<{ error?: string }> }) {
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      const usd = Number(value.replace(/[$,\s]/g, ""));
      start(async () => { const r = await save(usd); setMsg(r.error ?? "Saved."); if (!r.error) setValue(""); });
    }}>
      <label htmlFor="d-bal"><h3>Balance right now</h3></label>
      <div className="row">
        <input id="d-bal" className="field" inputMode="decimal" placeholder="$ 0.00" value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" className="btn pri" disabled={pending || !value.trim()}>{pending ? "Saving…" : "Save"}</button>
      </div>
      <p className="dim sm" role="status">{msg || "From OpenAI's billing page. Update it after each top-up."}</p>
    </form>
  );
}
