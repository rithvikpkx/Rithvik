"use client";
import { useEffect } from "react";
import Fallback from "@/components/site/layout/Fallback";

/** Recruiter mode's error boundary: a retry and a way to the homepage instead of a blank "Application error". */
export default function RecruiterError({ error, retry, reset }: { error: unknown; retry?: () => void; reset?: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <Fallback code="Error" title="Something on this page broke."
      body="Try again in a moment. The homepage has the same content, and the resume is linked from it."
      onRetry={retry ?? reset} />
  );
}
