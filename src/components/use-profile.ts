import { useCallback, useEffect, useState } from "react";
import type { CandidateProfile } from "@/domain/eligibility";
import { useRecruiter } from "./recruiter";

type Opening = CandidateProfile["openings"][number];
type Notice = { message: string; error?: boolean; showApplications?: boolean };

export function useProfile(id: string) {
  const recruiter = useRecruiter();
  const path = `/api/candidates/${encodeURIComponent(id)}`;
  const [profile, setProfile] = useState<CandidateProfile>();
  const [loadError, setLoadError] = useState("");
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState<Notice>();

  const refresh = useCallback((signal?: AbortSignal) => {
    return fetch(path, { signal, cache: "no-store" }).then(async response => {
      if (!response.ok) {
        setLoadError(response.status === 404 ? "Candidate not found." : "Could not load the profile.");
        return;
      }
      setProfile(await response.json());
      setLoadError("");
    }).catch(() => {
      if (!signal?.aborted) setLoadError("Could not load the profile. Check your connection.");
    });
  }, [path]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  async function submit(url: string, success: string, fields: Record<string, string> = {}) {
    if (pending || !recruiter || loadError) return false;
    setPending(url === path ? "Saving summary…" : "Updating applications…");
    setNotice(undefined);
    try {
      const response = await fetch(url, {
        method: url === path ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, recruiterId: recruiter.id }),
      });
      if (response.ok) {
        setNotice({ message: success });
      } else {
        const { code, message, nextStep } = await response.json();
        const showApplications = code === "RESERVED" || code === "ACTIVE_APPLICATION";
        setNotice({
          error: true,
          showApplications,
          message: showApplications ? message : [message, nextStep].filter(Boolean).join(" "),
        });
      }
      // Another recruiter can change eligibility between viewing and acting.
      await refresh();
      return response.ok;
    } catch {
      setNotice({ error: true, message: "Could not confirm the change. Check the profile before retrying." });
      await refresh();
      return false;
    } finally {
      setPending("");
    }
  }

  return {
    profile, loadError, pending, notice,
    disabled: !!pending || !recruiter || !!loadError,
    dismiss: () => setNotice(undefined),
    async retry() {
      setLoadError("");
      setPending("Refreshing profile…");
      await refresh();
      setPending("");
    },
    add(opening: Opening) {
      return submit("/api/applications", `Draft saved for ${opening.title}.`, {
        candidateId: id, openingId: opening.id,
      });
    },
    present(applicationId: number, job: Opening) {
      return submit(`/api/applications/${applicationId}/present`, `Presented to ${job.clientName}.`);
    },
    withdraw(applicationId: number, job: Opening) {
      return submit(`/api/applications/${applicationId}/withdraw`, `Withdrawn from ${job.title}.`);
    },
    save(summary: string) {
      return submit(path, "Summary saved.", { summary });
    },
  };
}
