import type { ApiRecord } from "@/lib/api-record";
import { createFileRoute } from "@tanstack/react-router";
import {
  Building2,
  CheckCircle2,
  Clock3,
  Fingerprint,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { adminApi } from "@/lib/api-client";
import { toast } from "sonner";

export const Route = createFileRoute("/kyb")({
  head: () => ({ meta: [{ title: "Business Verification — Scrapify Operations Console" }] }),
  component: KybPage,
});

function KybPage() {
  const [rows, setRows] = useState<ApiRecord[]>([]);
  const [selected, setSelected] = useState<ApiRecord | null>(null);
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [gstin, setGstin] = useState("");
  const [verifyingGstin, setVerifyingGstin] = useState(false);
  const [evidence, setEvidence] = useState("");
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [approvingGstin, setApprovingGstin] = useState(false);

  const load = useCallback(async (query = "") => {
    setLoading(true);
    try {
      const response = await adminApi.getKyb({ search: query || undefined, per_page: 50 });
      const payload = response.data;
      setRows(Array.isArray(payload) ? payload : (payload?.data ?? payload?.items ?? []));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to load verification records");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (kind: "approve" | "reject" | "reverify" | "staging") => {
    if (!selected || reason.trim().length < 8) {
      toast.error("Enter an audit reason of at least 8 characters.");
      return;
    }

    try {
      if (kind === "approve") await adminApi.approveKyb(selected.id, reason);
      if (kind === "staging") await adminApi.approveKyb(selected.id, reason, true);
      if (kind === "reject") await adminApi.rejectKyb(selected.id, reason);
      if (kind === "reverify") await adminApi.requestKybReverification(selected.id, reason);
      toast.success("KYB decision recorded");
      setSelected(null);
      setReason("");
      await load(search);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action failed");
    }
  };

  const selectRecord = async (row: ApiRecord) => {
    setSelected(row);
    setGstin(row.gstin ?? "");
    setReason("");
    setEvidence("");
    setReviewConfirmed(false);
    setLoadingDetail(true);
    try {
      const response = await adminApi.getKybDetails(row.id);
      const detail = response?.data ?? response;
      setSelected(detail);
      setGstin(detail.gstin ?? "");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to load verification history");
    } finally {
      setLoadingDetail(false);
    }
  };

  const approveSellerGstin = async () => {
    if (!selected || reason.trim().length < 8 || evidence.trim().length < 8 || !reviewConfirmed) {
      toast.error("Provide an audit reason, evidence reference, and confirm your review.");
      return;
    }
    setApprovingGstin(true);
    try {
      const response = await adminApi.approveSellerGstinManually(
        selected.id,
        gstin,
        reason.trim(),
        evidence.trim(),
      );
      setSelected((current: ApiRecord) => ({ ...current, ...(response?.data ?? response) }));
      setReason("");
      setEvidence("");
      setReviewConfirmed(false);
      toast.success("Manual GST approval recorded.");
      await load(search);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Manual GST approval failed.");
    } finally {
      setApprovingGstin(false);
    }
  };

  const verifySellerGstin = async () => {
    if (
      !selected ||
      reason.trim().length < 8 ||
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)
    ) {
      toast.error("Enter a valid GSTIN and an audit reason of at least 8 characters.");
      return;
    }
    setVerifyingGstin(true);
    try {
      const response = await adminApi.verifySellerGstin(selected.id, gstin, reason.trim());
      const result = response?.data ?? response;
      if (result.gstin_status === "GSTIN_VERIFIED") {
        toast.success("Seller GSTIN verified.");
      } else {
        toast.error(`GSTIN verification returned ${result.gstin_status ?? "an unknown status"}.`);
      }
      setSelected((current: ApiRecord) => ({ ...current, ...result }));
      setReason("");
      await load(search);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "GSTIN verification failed.");
    } finally {
      setVerifyingGstin(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Business Verification"
        description="Review provider-backed GSTIN and bank verification without exposing full account numbers."
      />

      <section className="card-premium mb-5 p-3 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void load(search);
              }}
              placeholder="Search GSTIN or masked account"
              aria-label="Search GSTIN or masked account"
            />
          </div>
          <Button className="shrink-0" onClick={() => void load(search)} disabled={loading}>
            <Search className="mr-2 size-4" />
            Search
          </Button>
          <Button
            variant="outline"
            className="shrink-0"
            onClick={() => void load(search)}
            disabled={loading}
          >
            <RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </section>

      <div
        className={`grid gap-5 ${selected ? "lg:grid-cols-[minmax(0,1fr)_380px]" : "grid-cols-1"}`}
      >
        <section className="card-premium w-full overflow-hidden">
          <div className="flex items-center justify-between border-b bg-muted/25 px-4 py-3 sm:px-5">
            <div>
              <h2 className="font-display text-base font-bold text-foreground">
                Verification records
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {loading
                  ? "Loading records…"
                  : `${rows.length} record${rows.length === 1 ? "" : "s"} found`}
              </p>
            </div>
            <ShieldCheck className="size-5 text-primary" />
          </div>

          {rows.length > 0 ? (
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-muted/20">
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-3 font-semibold sm:px-5">User</th>
                    <th className="px-4 py-3 font-semibold sm:px-5">GSTIN</th>
                    <th className="px-4 py-3 font-semibold sm:px-5">Bank</th>
                    <th className="px-4 py-3 font-semibold sm:px-5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const isSelected = selected?.id === row.id;
                    return (
                      <tr
                        key={row.id}
                        onClick={() => void selectRecord(row)}
                        className={`cursor-pointer border-b last:border-b-0 transition-colors hover:bg-primary/5 ${isSelected ? "bg-primary/5" : ""}`}
                      >
                        <td className="px-4 py-4 sm:px-5">
                          <div className="flex items-center gap-3">
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                              <Building2 className="size-4" />
                            </span>
                            <div>
                              <p className="font-semibold text-foreground">
                                {row.user?.name ?? row.user?.email ?? "—"}
                              </p>
                              {row.legal_business_name && (
                                <p className="text-xs text-muted-foreground">
                                  {row.legal_business_name}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4 font-medium text-foreground sm:px-5">
                          {row.gstin ?? "—"}
                        </td>
                        <td className="px-4 py-4 text-muted-foreground sm:px-5">
                          {row.bank_account_masked ?? "—"}
                        </td>
                        <td className="px-4 py-4 sm:px-5">
                          <Badge
                            variant={
                              row.overall_kyb_status === "VERIFIED" ? "default" : "secondary"
                            }
                          >
                            {row.overall_kyb_status ?? "pending"}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="flex min-h-56 flex-col items-center justify-center px-6 py-12 text-center">
              <span className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <ShieldCheck className="size-6" />
              </span>
              <h3 className="font-display text-base font-bold">No verification records</h3>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                {search
                  ? "Try a different GSTIN or masked account search."
                  : "Verified business records will appear here when available."}
              </p>
            </div>
          )}
        </section>

        {selected && (
          <aside className="card-premium h-fit p-5 lg:sticky lg:top-24">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Selected record
                </p>
                <h2 className="mt-1 font-display text-lg font-bold">Review #{selected.id}</h2>
              </div>
              <Clock3 className="size-5 text-primary" />
            </div>

            <div className="mt-5 grid gap-3 rounded-xl bg-muted/30 p-4 text-sm">
              {loadingDetail && (
                <p className="text-xs text-muted-foreground">Loading provider history…</p>
              )}
              <Detail
                label="GSTIN"
                value={`${selected.gstin ?? "—"} · ${selected.gstin_status ?? "—"}`}
              />
              <Detail
                label="GST provider"
                value={`${selected.gstin_provider ?? "—"} · ${selected.gstin_verified_at ?? "Not verified"}`}
              />
              {selected.last_error_code && (
                <Detail label="Last verification error" value={selected.last_error_code} />
              )}
              <Detail
                label="PAN/KYC"
                value={`${selected.pan_masked ?? "—"} · ${selected.pan_status ?? "—"}`}
              />
              <Detail
                label="KYC provider"
                value={`${selected.pan_provider ?? selected.kyc_provider ?? "—"} · ${selected.pan_verified_at ?? "Not verified"}`}
              />
              <Detail label="Legal name" value={selected.legal_business_name ?? "—"} />
              <Detail
                label="Bank"
                value={`${selected.bank_name ?? "—"} · ${selected.bank_account_masked ?? "—"}`}
              />
              <Detail
                label="Bank provider"
                value={`${selected.bank_provider ?? selected.kyc_provider ?? "—"} · ${selected.bank_verification_status ?? "—"}`}
              />
              <Detail
                label="Name match"
                value={`${selected.bank_name_match_score ?? "—"} (${selected.business_bank_match_status ?? "—"})`}
              />
              <div className="flex items-center justify-between gap-3 border-t pt-3">
                <span className="text-muted-foreground">Overall status</span>
                <Badge>{selected.overall_kyb_status ?? "pending"}</Badge>
              </div>
            </div>

            {selected.identity_verification && (
              <div className="mt-4 rounded-xl border p-4 text-sm">
                <div className="flex items-center gap-2">
                  <Fingerprint className="size-4 text-primary" />
                  <p className="font-semibold">Identity Verification</p>
                </div>
                <div className="mt-3 grid gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-muted-foreground">Provider</span>
                    <span className="text-xs font-medium">
                      {selected.identity_verification.provider ?? "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-muted-foreground">Status</span>
                    <Badge
                      variant={
                        selected.identity_verification.status === "VERIFIED"
                          ? "default"
                          : "secondary"
                      }
                    >
                      {selected.identity_verification.status ?? "—"}
                    </Badge>
                  </div>
                  {selected.identity_verification.identity_name && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">Name</span>
                      <span className="text-xs font-medium">
                        {selected.identity_verification.identity_name}
                      </span>
                    </div>
                  )}
                  {selected.identity_verification.aadhaar_masked && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">Aadhaar</span>
                      <span className="text-xs font-medium font-mono">
                        {selected.identity_verification.aadhaar_masked}
                      </span>
                    </div>
                  )}
                  {selected.identity_verification.verified_at && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">Verified</span>
                      <span className="text-xs font-medium">
                        {new Date(selected.identity_verification.verified_at).toLocaleDateString(
                          "en-IN",
                          { day: "numeric", month: "short", year: "numeric" },
                        )}
                      </span>
                    </div>
                  )}
                  {selected.identity_verification.failure_code && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">Error</span>
                      <span className="text-xs font-medium text-destructive">
                        {selected.identity_verification.failure_code}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {Array.isArray(selected.history) && selected.history.length > 0 && (
              <div className="mt-4 rounded-xl border p-4 text-sm">
                <p className="font-semibold">Verification history</p>
                <div className="mt-3 space-y-2">
                  {selected.history.map((entry: ApiRecord) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 border-b pb-2 last:border-b-0 last:pb-0"
                    >
                      <span className="text-xs text-muted-foreground">
                        {entry.verification_type} · {entry.provider}
                      </span>
                      <span className="text-xs font-medium">
                        {entry.status} · {entry.completed_at ?? entry.created_at ?? "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selected.role_type === "seller" &&
              !["GSTIN_VERIFIED", "GSTIN_MANUALLY_VERIFIED"].includes(selected.gstin_status) && (
                <div className="mt-4 grid gap-2 rounded-xl border p-4">
                  <p className="font-semibold">Verify seller GSTIN</p>
                  <p className="text-xs text-muted-foreground">
                    Check the seller’s registered GSTIN and legal business name. Enter the audit
                    reason below, then verify with the configured provider.
                  </p>
                  <Input
                    value={gstin}
                    onChange={(event) =>
                      setGstin(event.target.value.toUpperCase().replace(/\s/g, ""))
                    }
                    maxLength={15}
                    readOnly={Boolean(selected.gstin)}
                    placeholder="15-character GSTIN"
                    aria-label="Seller GSTIN"
                  />
                  <Button
                    disabled={verifyingGstin || loadingDetail}
                    onClick={() => void verifySellerGstin()}
                  >
                    {verifyingGstin ? "Verifying…" : "Verify seller GSTIN"}
                  </Button>
                </div>
              )}
            {selected.gst_manual_approval_available && (
              <div className="mt-4 grid gap-3 rounded-xl border p-4">
                <p className="font-semibold">Manual GST approval</p>
                <p className="text-xs text-muted-foreground">
                  When the provider is unavailable, check the GSTIN and legal name against official
                  registration evidence before approving. Bank verification remains separate.
                </p>
                <Input
                  value={evidence}
                  onChange={(event) => setEvidence(event.target.value)}
                  placeholder="Evidence reference or official record reference"
                  aria-label="GST evidence reference"
                  maxLength={200}
                />
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={reviewConfirmed}
                    onChange={(event) => setReviewConfirmed(event.target.checked)}
                  />
                  I reviewed the official GST registration evidence for this seller.
                </label>
                <Button
                  disabled={
                    approvingGstin ||
                    loadingDetail ||
                    !reviewConfirmed ||
                    evidence.trim().length < 8 ||
                    reason.trim().length < 8
                  }
                  onClick={() => void approveSellerGstin()}
                >
                  {approvingGstin ? "Approving…" : "Approve GST manually"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Enter the mandatory audit reason below before approving.
                </p>
              </div>
            )}
            <Textarea
              className="mt-4 min-h-24"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Mandatory audit reason"
              aria-label="Mandatory audit reason"
            />
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => void act("approve")}>
                <CheckCircle2 className="mr-2 size-4" />
                Approve
              </Button>
              <Button variant="destructive" onClick={() => void act("reject")}>
                Reject
              </Button>
              <Button variant="outline" onClick={() => void act("reverify")}>
                Request reverification
              </Button>
              {selected.staging_manual_available && (
                <Button variant="outline" onClick={() => void act("staging")}>
                  Approve for staging tests only
                </Button>
              )}
            </div>
          </aside>
        )}
      </div>
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 border-b pb-3 last:border-b-0 last:pb-0">
      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span className="font-medium text-foreground">{value}</span>
    </div>
  );
}
