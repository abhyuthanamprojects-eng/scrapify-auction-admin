import { useCallback, useEffect, useState } from "react";

import { adminApi, type RfqSubmission } from "@/lib/api-client";

const pending = new Set(["submitted", "extracted", "review_required"]);

function SubmissionReview({
  code,
  row,
  refresh,
}: {
  code: string;
  row: RfqSubmission;
  refresh: () => Promise<void>;
}) {
  const [action, setAction] = useState("APPROVE");

  const [reason, setReason] = useState("");

  const [amount, setAmount] = useState("");

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState("");

  async function download() {
    setError("");

    try {
      const blob = await adminApi.downloadRfq(code, row.id);

      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");

      link.href = url;
      link.download = `rfq-${code}-v${row.version}.pdf`;
      link.click();

      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Download failed.");
    }
  }

  async function review() {
    if (action !== "APPROVE" && !reason.trim()) {
      setError("A reason is required.");
      return;
    }

    if (
      action === "CORRECT" &&
      (!amount.trim() || !Number.isFinite(Number(amount)) || Number(amount) < 0)
    ) {
      setError("Enter a valid corrected amount.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      await adminApi.reviewRfq(code, row.id, {
        action,
        reason: reason.trim() || undefined,
        corrected_amount: action === "CORRECT" ? Number(amount) : undefined,
      });

      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Review failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">
            {row.company_name ?? "Buyer"} · v{row.version}
          </h3>

          <p className="text-sm text-muted-foreground">
            {row.status.replaceAll("_", " ")} ·{" "}
            {row.submitted_at ? new Date(row.submitted_at).toLocaleString() : ""}
          </p>
        </div>

        <button
          type="button"
          className="rounded-lg border px-3 py-2 text-sm"
          onClick={() => void download()}
        >
          Download PDF
        </button>
      </div>

      <p className="text-sm">Extracted amount · {row.normalized_amount ?? "Unavailable"}</p>

      {!!row.validation_warnings?.length && (
        <ul className="list-disc pl-5 text-sm text-amber-600">
          {row.validation_warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}

      {row.review_reason && <p className="text-sm">Review reason · {row.review_reason}</p>}

      {pending.has(row.status) && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void review();
          }}
        >
          <label className="block text-sm">
            Decision
            <select
              className="mt-1 block w-full rounded-lg border bg-background p-2"
              value={action}
              onChange={(e) => setAction(e.target.value)}
            >
              <option value="APPROVE">Approve</option>
              <option value="CORRECT">Correct and approve</option>

              <option value="REJECT">Reject</option>
              <option value="RESUBMISSION_REQUIRED">Request resubmission</option>
            </select>
          </label>

          {action === "CORRECT" && (
            <label className="block text-sm">
              Corrected amount
              <input
                className="mt-1 block w-full rounded-lg border bg-background p-2"
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </label>
          )}

          <label className="block text-sm">
            Review reason
            <textarea
              className="mt-1 block w-full rounded-lg border bg-background p-2"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required={action !== "APPROVE"}
              maxLength={2000}
            />
          </label>

          <button
            className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
            disabled={busy}
            type="submit"
          >
            {busy ? "Saving…" : "Save decision"}
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </article>
  );
}

export function RfqReviewPanel({ code }: { code: string }) {
  const [rows, setRows] = useState<RfqSubmission[]>([]);

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");

  const [finalizing, setFinalizing] = useState(false);

  const [finalized, setFinalized] = useState(false);

  const [manualValue, setManualValue] = useState("");
  const [strategy, setStrategy] = useState("");

  const refresh = useCallback(async () => {
    try {
      const result = await adminApi.getRfqSubmissions(code);

      setRows(result.data);
      setError("");
      setFinalized(result.meta?.benchmark_finalized ?? false);
      setStrategy(result.meta?.benchmark_strategy ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load RFQs.");
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    setLoading(true);
    void refresh();
  }, [refresh]);

  async function finalize() {
    if (
      !window.confirm(
        "Freeze the RFQ benchmark using the auction's configured strategy? This cannot be changed.",
      )
    )
      return;

    setFinalizing(true);
    setError("");

    try {
      await adminApi.finalizeRfqBenchmark(
        code,
        manualValue.trim() ? Number(manualValue) : undefined,
      );

      setFinalized(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Finalization failed.");
    } finally {
      setFinalizing(false);
    }
  }

  return (
    <section className="card-premium space-y-4 p-6" aria-label="Buyer RFQ review">
      <h2 className="text-xl font-semibold">Buyer RFQ submissions</h2>

      {loading && <p>Loading submissions…</p>}

      {error && (
        <div role="alert">
          <p className="text-sm text-red-600">{error}</p>
          <button type="button" onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      )}

      {!loading && !error && !rows.length && (
        <p className="text-sm text-muted-foreground">No buyer RFQs submitted.</p>
      )}

      {rows.some((row) => row.status === "approved") && !finalized && (
        <div className="space-y-2">
          <p className="text-sm">Benchmark strategy · {strategy.replaceAll("_", " ")}</p>
          {strategy === "ADMIN_APPROVED" && (
            <label className="block text-sm">
              Approved benchmark value
              <input
                type="number"
                min="0"
                step="0.01"
                className="mt-1 block rounded-lg border bg-background p-2"
                value={manualValue}
                onChange={(e) => setManualValue(e.target.value)}
              />
            </label>
          )}

          <button
            type="button"
            className="rounded-lg border px-3 py-2 text-sm"
            disabled={finalizing}
            onClick={() => void finalize()}
          >
            {finalizing ? "Finalizing…" : "Finalize RFQ benchmark"}
          </button>
        </div>
      )}

      {finalized && (
        <p role="status" className="text-sm">
          Benchmark finalized.
        </p>
      )}

      {rows.map((row) => (
        <SubmissionReview key={row.id} code={code} row={row} refresh={refresh} />
      ))}
    </section>
  );
}
