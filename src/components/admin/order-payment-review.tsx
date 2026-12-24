import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { adminApi } from "@/lib/api-client";
import { fmtMoney } from "@/lib/ops/data";

type Proof = Awaited<ReturnType<typeof adminApi.listOrderPaymentProofs>>["data"][number];

export function OrderPaymentReview() {
  const [page, setPage] = useState(1);
  const [result, setResult] =
    useState<Awaited<ReturnType<typeof adminApi.listOrderPaymentProofs>>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setError("");
    setResult(undefined);
    void adminApi
      .listOrderPaymentProofs(page)
      .then((data) => {
        if (active) setResult(data);
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [page, refresh]);

  async function act(proof: Proof, action: "download" | "approve" | "reject") {
    const value =
      action === "approve"
        ? window.prompt(
            "Check your bank statement for this reference. Enter the amount actually received in INR.",
          )
        : action === "reject"
          ? window.prompt("Enter a rejection reason for the buyer.")
          : null;
    if (action !== "download" && !value?.trim()) return;
    setBusy(true);
    setError("");
    try {
      if (action === "download") {
        const url = URL.createObjectURL(await adminApi.downloadOrderPaymentProof(proof.id));
        const link = document.createElement("a");
        link.href = url;
        link.download = `order-payment-proof-${proof.id}`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        await adminApi.reviewOrderPayment(
          proof.id,
          action === "approve"
            ? { decision: "approve", received_amount: value!.trim() }
            : { decision: "reject", reason: value!.trim() },
        );
        setRefresh((count) => count + 1);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Payment review failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-5 space-y-3 border-b pb-4">
      <h3 className="font-semibold">Auction payments awaiting review</h3>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!result && !error && <p>Loading payment proofs…</p>}
      {result?.data.length === 0 && <p>No proofs awaiting review.</p>}
      {result?.data.map((proof) => (
        <div key={proof.id} className="flex flex-wrap items-center gap-2 rounded border p-3">
          <span className="mr-auto">
            {proof.order_code} · {fmtMoney(proof.amount_inr)} · {proof.transaction_id}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void act(proof, "download")}
          >
            Download proof
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void act(proof, "approve")}>
            Verify funds
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void act(proof, "reject")}
          >
            Reject
          </Button>
        </div>
      ))}
      <Button
        size="sm"
        variant="outline"
        disabled={busy || page === 1}
        onClick={() => setPage(page - 1)}
      >
        Previous
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy || !result || page >= result.last_page}
        onClick={() => setPage(page + 1)}
      >
        Next
      </Button>
    </section>
  );
}
