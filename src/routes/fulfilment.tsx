import type { ApiRecord } from "@/lib/api-record";
import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  ChipTabs,
  DataTable,
  DetailDrawer,
  Field,
  FieldGrid,
  Section,
  StatCard,
  StatusPill,
  Timeline,
  type Column,
} from "@/components/ops/ops-ui";
import { adminApi } from "@/lib/api-client";
import { useRole } from "@/hooks/use-role";
import { roleCan } from "@/lib/ops/roles";
import { ClaimEditor, type ClaimEditorMode } from "@/components/admin/claim-editor";

export const Route = createFileRoute("/fulfilment")({
  head: () => ({
    meta: [
      { title: "Fulfilment & Disputes — Scrapify Operations Console" },
      {
        name: "description",
        content:
          "Track pickups, deliveries and service execution after award, plus the full dispute resolution workflow.",
      },
      { property: "og:title", content: "Fulfilment & Disputes — Scrapify Operations Console" },
      {
        property: "og:description",
        content:
          "Post-award delivery tracking, acceptance, SLA breaches and dispute case management.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Fulfilment,
});

/* ---------- inline formatting helpers ---------- */
const fmtMoney = (n: number, currency = "INR") =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(
    n,
  );

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

/* ---------- types ---------- */
type Order = {
  id: string;
  eventId: string;
  customerName: string;
  vendorName: string;
  category: string;
  value: number;
  mode: string;
  scheduled: string;
  status: string;
  acceptance: string;
  variance: number;
  slaBreached: boolean;
  evidence: boolean;
};

type DisputeTimeline = { at: string; who: string; note: string };

type Dispute = {
  id: string;
  title: string;
  eventId: string;
  customerName: string;
  vendorName: string;
  category: string;
  amount: number;
  issue: string;
  raisedAt: string;
  stage: string;
  owner: string;
  severity: string;
  financialAction: string;
  financialStatus: string;
  financialAmount: number | null;
  timeline: DisputeTimeline[];
};

type ClaimAction =
  | "acknowledge"
  | "approve"
  | "reject"
  | "close"
  | "reopen"
  | "override"
  | "revoke"
  | "financialApprove"
  | "financialReject";

const TABS = ["Orders", "Exceptions", "Disputes"] as const;
type Tab = (typeof TABS)[number];

/* ---------- map API responses ---------- */
function mapOrder(raw: ApiRecord): Order {
  return {
    id: String(raw.code ?? raw.id ?? ""),
    eventId: raw.auction_id ?? raw.event_id ?? raw.eventId ?? "",
    customerName: raw.customer_name ?? raw.customerName ?? raw.auction_title ?? "",
    vendorName: raw.vendor_name ?? raw.vendorName ?? "",
    category: raw.category ?? "",
    value: Number(raw.total_amount_inr ?? raw.winning_amount_inr ?? raw.value ?? raw.amount ?? 0),
    mode: raw.mode ?? raw.fulfilment_mode ?? "Pickup",
    scheduled: raw.scheduled ?? raw.scheduled_at ?? raw.created_at ?? "",
    status: raw.status ?? "Scheduled",
    acceptance: raw.acceptance ?? raw.acceptance_status ?? "Pending",
    variance: Number(raw.variance ?? raw.quantity_variance ?? 0),
    slaBreached: Boolean(raw.sla_breached ?? raw.slaBreached ?? false),
    evidence: Boolean(raw.evidence ?? raw.evidence_uploaded ?? false),
  };
}

function mapDispute(raw: ApiRecord): Dispute {
  return {
    id: String(raw.code ?? raw.id ?? ""),
    title: raw.title ?? "",
    eventId: raw.auction_id ?? raw.event_id ?? raw.eventId ?? "",
    customerName: raw.customer_name ?? raw.customerName ?? raw.raised_by?.name ?? "",
    vendorName: raw.vendor_name ?? raw.vendorName ?? raw.vendor?.company_name ?? "",
    category: raw.category ?? raw.type ?? "",
    amount: Number(raw.amount ?? raw.disputed_amount ?? raw.claim_amount ?? 0),
    issue: raw.issue ?? raw.description ?? raw.summary ?? "",
    raisedAt: raw.raised_at ?? raw.raisedAt ?? raw.created_at ?? "",
    stage: raw.stage ?? raw.status ?? "New",
    owner: raw.owner ?? raw.assigned_to ?? raw.investigator?.name ?? raw.investigator?.email ?? "",
    severity: raw.severity ?? raw.priority ?? "Medium",
    financialAction: raw.financial_action ?? "",
    financialStatus: raw.financial_status ?? "not_requested",
    financialAmount: raw.financial_amount == null ? null : Number(raw.financial_amount),
    timeline: Array.isArray(raw.timeline)
      ? raw.timeline.map((t: ApiRecord) => ({
          at: t.at ?? t.created_at ?? "",
          who: t.who ?? t.actor ?? t.author_name ?? "",
          note: t.note ?? t.message ?? "",
        }))
      : [],
  };
}

function Fulfilment() {
  const [role] = useRole();
  const [tab, setTab] = useState<Tab>("Orders");
  const [order, setOrder] = useState<Order | null>(null);
  const [dispute, setDispute] = useState<Dispute | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [partialError, setPartialError] = useState<string | null>(null);
  const [claimAction, setClaimAction] = useState<ClaimAction | null>(null);
  const [claimReason, setClaimReason] = useState("");
  const [claimTargetStatus, setClaimTargetStatus] = useState("under_review");
  const [claimSaving, setClaimSaving] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<ClaimEditorMode | null>(null);

  const canClaims = roleCan(role, "act.claims");
  const canClaimDecision = roleCan(role, "act.claimsDecision");
  const canClaimOverride = roleCan(role, "act.claimsOverride");
  const canClaimFinancial = roleCan(role, "act.claimsFinancial");

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setPartialError(null);
    const [fulfilOutcome, dispOutcome] = await Promise.allSettled([
      adminApi.getFulfilments(),
      adminApi.getDisputes(),
    ]);
    const errors: string[] = [];
    if (fulfilOutcome.status === "fulfilled") {
      const fulfilRes = fulfilOutcome.value;
      const rawOrders = Array.isArray(fulfilRes?.data)
        ? fulfilRes.data
        : Array.isArray(fulfilRes)
          ? fulfilRes
          : [];
      setOrders(rawOrders.map(mapOrder));
    } else {
      setOrders([]);
      errors.push(
        `Orders: ${fulfilOutcome.reason instanceof Error ? fulfilOutcome.reason.message : "Failed to load orders"}`,
      );
    }
    if (dispOutcome.status === "fulfilled") {
      const dispRes = dispOutcome.value;
      const rawDisputes = Array.isArray(dispRes?.data)
        ? dispRes.data
        : Array.isArray(dispRes)
          ? dispRes
          : [];
      setDisputes(rawDisputes.map(mapDispute));
    } else {
      setDisputes([]);
      errors.push(
        `Disputes: ${dispOutcome.reason instanceof Error ? dispOutcome.reason.message : "Failed to load disputes"}`,
      );
    }
    if (errors.length === 2) {
      setError(errors.join(" · "));
    } else if (errors.length > 0) {
      setPartialError(errors.join(" · "));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const openClaimAction = (action: ClaimAction) => {
    setClaimAction(action);
    setClaimReason("");
    setClaimError(null);
    if (action === "override")
      setClaimTargetStatus(
        dispute?.stage?.toLowerCase() === "closed" ? "reopened" : "under_review",
      );
  };

  const handleClaimAction = async () => {
    if (!dispute || !claimAction || !claimReason.trim()) {
      setClaimError("A reason is required for every claim action.");
      return;
    }

    setClaimSaving(true);
    setClaimError(null);
    try {
      const response =
        claimAction === "financialApprove" || claimAction === "financialReject"
          ? await adminApi.decideDisputeFinancialAction(
              dispute.id,
              claimAction === "financialApprove" ? "approved" : "rejected",
              claimReason.trim(),
            )
          : await adminApi.changeDisputeStatus(dispute.id, claimAction, {
              reason: claimReason.trim(),
              ...(claimAction === "override" ? { status: claimTargetStatus } : {}),
            });
      const raw = response?.data?.data ?? response?.data;
      if (raw) {
        const updated = mapDispute(raw);
        setDispute(updated);
        setDisputes((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      } else {
        await fetchData();
      }
      setClaimAction(null);
      setClaimReason("");
      toast.success("Claim action recorded and audited");
    } catch (err: unknown) {
      setClaimError((err instanceof Error ? err.message : undefined) ?? "Claim action failed");
    } finally {
      setClaimSaving(false);
    }
  };

  const orderColumns: Column<Order>[] = [
    {
      key: "id",
      header: "Order",
      render: (o) => <span className="font-medium">{o.id}</span>,
      sortValue: (o) => o.id,
    },
    {
      key: "e",
      header: "Event",
      render: (o) => (
        <Link
          to="/events/$id"
          params={{ id: o.eventId }}
          className="text-primary hover:underline"
          onClick={(ev) => ev.stopPropagation()}
        >
          {o.eventId}
        </Link>
      ),
    },
    {
      key: "c",
      header: "Customer",
      render: (o) => o.customerName,
      sortValue: (o) => o.customerName,
    },
    { key: "v", header: "Vendor", render: (o) => o.vendorName, sortValue: (o) => o.vendorName },
    { key: "m", header: "Mode", render: (o) => o.mode, sortValue: (o) => o.mode },
    {
      key: "val",
      header: "Value",
      align: "right",
      render: (o) => fmtMoney(o.value),
      sortValue: (o) => o.value,
    },
    {
      key: "s",
      header: "Status",
      render: (o) => <StatusPill value={o.status} />,
      sortValue: (o) => o.status,
    },
    { key: "a", header: "Acceptance", render: (o) => <StatusPill value={o.acceptance} /> },
    {
      key: "sla",
      header: "SLA",
      render: (o) =>
        o.slaBreached ? <StatusPill value="Overdue" /> : <StatusPill value="Success" />,
    },
    {
      key: "d",
      header: "Scheduled",
      render: (o) => fmtDay(o.scheduled),
      sortValue: (o) => o.scheduled,
    },
  ];

  const disputeColumns: Column<Dispute>[] = [
    {
      key: "id",
      header: "Case",
      render: (d) => <span className="font-medium">{d.id}</span>,
      sortValue: (d) => d.id,
    },
    { key: "c", header: "Category", render: (d) => d.category, sortValue: (d) => d.category },
    {
      key: "p",
      header: "Parties",
      render: (d) => (
        <span className="text-xs text-muted-foreground">
          {d.customerName} vs {d.vendorName}
        </span>
      ),
    },
    {
      key: "a",
      header: "Amount",
      align: "right",
      render: (d) => fmtMoney(d.amount),
      sortValue: (d) => d.amount,
    },
    {
      key: "st",
      header: "Stage",
      render: (d) => <StatusPill value={d.stage} />,
      sortValue: (d) => d.stage,
    },
    {
      key: "sev",
      header: "Severity",
      render: (d) => <StatusPill value={d.severity} />,
      sortValue: (d) => d.severity,
    },
    { key: "o", header: "Owner", render: (d) => d.owner, sortValue: (d) => d.owner },
    { key: "r", header: "Raised", render: (d) => fmtDay(d.raisedAt), sortValue: (d) => d.raisedAt },
  ];

  const exceptionOrders = orders.filter(
    (o) => o.status === "Exception" || o.status === "Overdue" || o.variance > 0,
  );

  if (error) {
    return (
      <>
        <PageHeader
          title="Fulfilment & Disputes"
          description="What happens after the hammer falls: pickup and delivery execution, acceptance, quantity variance, SLA breaches and dispute resolution."
        />
        <div className="card-premium flex flex-col items-center justify-center gap-3 p-10 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" onClick={fetchData}>
            Retry
          </Button>
        </div>
      </>
    );
  }

  if (loading) {
    return (
      <>
        <PageHeader
          title="Fulfilment & Disputes"
          description="What happens after the hammer falls: pickup and delivery execution, acceptance, quantity variance, SLA breaches and dispute resolution."
        />
        <div className="card-premium flex items-center justify-center p-10">
          <p className="text-sm text-muted-foreground">Loading fulfilment data...</p>
        </div>
      </>
    );
  }

  return (
    <>
      {editorMode && (
        <ClaimEditor
          mode={editorMode}
          claim={editorMode === "create" ? null : dispute}
          onClose={() => setEditorMode(null)}
          onSaved={() => {
            setDispute(null);
            void fetchData();
            toast.success("Claim change recorded and audited");
          }}
        />
      )}
      <PageHeader
        title="Fulfilment & Disputes"
        description="What happens after the hammer falls: pickup and delivery execution, acceptance, quantity variance, SLA breaches and dispute resolution."
        actions={
          canClaims ? (
            <Button onClick={() => setEditorMode("create")}>Create claim</Button>
          ) : undefined
        }
      />

      {partialError && (
        <div className="card-premium mb-4 flex items-center justify-between gap-3 border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <span>Partial data load warning: {partialError}</span>
          <Button variant="outline" size="sm" onClick={fetchData}>
            Retry
          </Button>
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        <StatCard
          label="Open orders"
          value={orders.filter((o) => o.status !== "Completed").length}
        />
        <StatCard
          label="In progress"
          value={orders.filter((o) => o.status === "In Progress").length}
        />
        <StatCard
          label="Overdue"
          value={orders.filter((o) => o.status === "Overdue").length}
          tone="danger"
        />
        <StatCard
          label="Exceptions"
          value={orders.filter((o) => o.status === "Exception").length}
          tone="warn"
        />
        <StatCard
          label="Open disputes"
          value={
            disputes.filter((d) => !["closed", "revoked"].includes(d.stage.toLowerCase())).length
          }
          tone="warn"
        />
        <StatCard
          label="Disputed value"
          value={fmtMoney(
            disputes
              .filter((d) => !["closed", "revoked"].includes(d.stage.toLowerCase()))
              .reduce((a, d) => a + d.amount, 0),
          )}
        />
      </div>

      <div className="card-premium p-4 sm:p-5">
        <div className="mb-3">
          <ChipTabs tabs={TABS} value={tab} onChange={setTab} />
        </div>
        {tab === "Orders" && (
          <DataTable
            rows={orders}
            columns={orderColumns}
            exportName="orders"
            onRowClick={setOrder}
          />
        )}
        {tab === "Exceptions" && (
          <DataTable
            rows={exceptionOrders}
            columns={orderColumns}
            exportName="fulfilment-exceptions"
            onRowClick={setOrder}
          />
        )}
        {tab === "Disputes" && (
          <DataTable
            rows={disputes}
            columns={disputeColumns}
            exportName="disputes"
            onRowClick={setDispute}
          />
        )}
      </div>

      <DetailDrawer
        open={!!order}
        onOpenChange={(v) => !v && setOrder(null)}
        title={order?.id ?? ""}
        subtitle={order ? `${order.customerName} → ${order.vendorName}` : undefined}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => toast.success("Reminder sent to vendor")}>
              Send reminder
            </Button>
            <Button onClick={() => toast.success("Fulfilment marked complete")}>
              Mark complete
            </Button>
          </div>
        }
      >
        {order && (
          <div className="space-y-4">
            <FieldGrid>
              <Field label="Event" value={order.eventId} />
              <Field label="Category" value={order.category} />
              <Field label="Mode" value={order.mode} />
              <Field label="Value" value={fmtMoney(order.value)} />
              <Field label="Scheduled" value={fmtDate(order.scheduled)} />
              <Field label="Status" value={<StatusPill value={order.status} />} />
              <Field label="Acceptance" value={<StatusPill value={order.acceptance} />} />
              <Field label="Quantity variance" value={`${order.variance}%`} />
              <Field label="Evidence uploaded" value={order.evidence ? "Yes" : "Missing"} />
            </FieldGrid>
            <Section title="Execution checklist">
              <ul className="space-y-2 text-sm">
                {[
                  "Gate pass issued",
                  "Weighbridge / GRN captured",
                  "Photographic evidence",
                  "Acceptance confirmation",
                  "Invoice raised",
                ].map((s, i) => (
                  <li key={s} className="flex items-center justify-between">
                    <span>{s}</span>
                    <StatusPill value={i < 3 ? "Completed" : "Pending"} />
                  </li>
                ))}
              </ul>
            </Section>
          </div>
        )}
      </DetailDrawer>

      <DetailDrawer
        open={!!dispute}
        onOpenChange={(v) => !v && setDispute(null)}
        title={dispute ? `${dispute.id} · ${dispute.category}` : ""}
        subtitle={dispute ? `${dispute.customerName} vs ${dispute.vendorName}` : undefined}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {dispute &&
              canClaims &&
              !["closed", "revoked"].includes(dispute.stage.toLowerCase()) && (
                <Button variant="outline" onClick={() => setEditorMode("edit")}>
                  Update claim
                </Button>
              )}
            {dispute &&
              canClaims &&
              [
                "new",
                "acknowledged",
                "assigned",
                "under_review",
                "decision_pending",
                "reopened",
              ].includes(dispute.stage.toLowerCase()) && (
                <Button variant="outline" onClick={() => setEditorMode("assign")}>
                  Assign
                </Button>
              )}
            {dispute &&
              canClaims &&
              dispute.stage.toLowerCase() === "approved" &&
              dispute.financialStatus !== "approved" && (
                <Button variant="outline" onClick={() => setEditorMode("financial")}>
                  Request financial action
                </Button>
              )}
            {dispute && canClaims && dispute.stage.toLowerCase() === "new" && (
              <Button variant="outline" onClick={() => openClaimAction("acknowledge")}>
                Acknowledge
              </Button>
            )}
            {dispute &&
              canClaimDecision &&
              !["closed", "revoked"].includes(dispute.stage.toLowerCase()) && (
                <>
                  <Button variant="outline" onClick={() => openClaimAction("approve")}>
                    Approve
                  </Button>
                  <Button variant="outline" onClick={() => openClaimAction("reject")}>
                    Reject
                  </Button>
                </>
              )}
            {dispute &&
              canClaimDecision &&
              ["approved", "rejected", "resolved", "appealed"].includes(
                dispute.stage.toLowerCase(),
              ) && (
                <Button variant="outline" onClick={() => openClaimAction("close")}>
                  Close
                </Button>
              )}
            {dispute && canClaimDecision && dispute.stage.toLowerCase() === "closed" && (
              <Button variant="outline" onClick={() => openClaimAction("reopen")}>
                Reopen
              </Button>
            )}
            {dispute && canClaimOverride && (
              <>
                <Button variant="outline" onClick={() => openClaimAction("override")}>
                  Override status
                </Button>
                {dispute.stage.toLowerCase() !== "revoked" && (
                  <Button variant="destructive" onClick={() => openClaimAction("revoke")}>
                    Revoke
                  </Button>
                )}
              </>
            )}
          </div>
        }
      >
        {dispute && (
          <div className="space-y-4">
            <FieldGrid>
              <Field label="Amount" value={fmtMoney(dispute.amount)} />
              <Field label="Stage" value={<StatusPill value={dispute.stage} />} />
              <Field label="Severity" value={<StatusPill value={dispute.severity} />} />
              <Field label="Owner" value={dispute.owner} />
              <Field label="Event" value={dispute.eventId} />
              <Field label="Raised" value={fmtDate(dispute.raisedAt)} />
              <Field label="Financial action" value={dispute.financialAction || "None requested"} />
              <Field
                label="Financial status"
                value={<StatusPill value={dispute.financialStatus} />}
              />
              <Field
                label="Financial amount"
                value={
                  dispute.financialAmount === null
                    ? "Not specified"
                    : fmtMoney(dispute.financialAmount)
                }
              />
            </FieldGrid>
            <Section title="Issue">
              <p className="text-sm text-muted-foreground">{dispute.issue}</p>
            </Section>
            <Section title="Case timeline">
              <Timeline
                items={dispute.timeline.map((t) => ({
                  at: fmtDate(t.at),
                  who: t.who,
                  note: t.note,
                }))}
              />
            </Section>
            {dispute.financialStatus === "requested" && canClaimFinancial && (
              <Section title="Separate financial approval">
                <p className="mb-3 text-sm text-muted-foreground">
                  Financial actions are approved separately from the claim decision.
                </p>
                <div className="flex gap-2">
                  <Button onClick={() => openClaimAction("financialApprove")}>
                    Approve financial action
                  </Button>
                  <Button variant="outline" onClick={() => openClaimAction("financialReject")}>
                    Reject financial action
                  </Button>
                </div>
              </Section>
            )}
            {claimAction && (
              <Section
                title={`${["financialApprove", "financialReject"].includes(claimAction) ? (claimAction === "financialApprove" ? "Approve financial action" : "Reject financial action") : claimAction.replace(/([A-Z])/g, " $1")} — reason required`}
              >
                <div className="space-y-3">
                  {claimAction === "override" && (
                    <label className="block text-sm">
                      <span className="mb-1 block text-muted-foreground">Target status</span>
                      <select
                        className="w-full rounded-md border bg-background px-3 py-2"
                        value={claimTargetStatus}
                        onChange={(event) => setClaimTargetStatus(event.target.value)}
                      >
                        {[
                          "new",
                          "acknowledged",
                          "assigned",
                          "under_review",
                          "decision_pending",
                          "approved",
                          "rejected",
                          "reopened",
                          "resolved",
                          "appealed",
                          "closed",
                        ].map((status) => (
                          <option key={status}>{status}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="block text-sm">
                    <span className="mb-1 block text-muted-foreground">Reason</span>
                    <textarea
                      className="min-h-24 w-full rounded-md border bg-background px-3 py-2"
                      value={claimReason}
                      onChange={(event) => setClaimReason(event.target.value)}
                      placeholder="Explain why this action is necessary"
                    />
                  </label>
                  {claimError && <p className="text-sm text-destructive">{claimError}</p>}
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      onClick={() => setClaimAction(null)}
                      disabled={claimSaving}
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={handleClaimAction}
                      disabled={claimSaving || !claimReason.trim()}
                    >
                      {claimSaving ? "Saving…" : "Confirm audited action"}
                    </Button>
                  </div>
                </div>
              </Section>
            )}
            {dispute && ["closed", "revoked"].includes(dispute.stage.toLowerCase()) && (
              <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-muted-foreground">
                This claim cannot be silently edited. Reopen it through the audited action before
                making changes.
              </p>
            )}
          </div>
        )}
      </DetailDrawer>
    </>
  );
}
