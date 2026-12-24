import type { ApiRecord } from "@/lib/api-record";
import { useEffect, useState } from "react";
import { adminApi } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

export type ClaimEditorMode = "create" | "edit" | "assign" | "financial";
type Claim = {
  id: string;
  title: string;
  issue: string;
  category: string;
  amount: number;
  severity: string;
};

export function ClaimEditor({
  mode,
  claim,
  onClose,
  onSaved,
}: {
  mode: ClaimEditorMode;
  claim: Claim | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    title: claim?.title ?? "",
    description: claim?.issue ?? "",
    category: claim?.category ?? "Quality",
    claim_amount: String(claim?.amount ?? ""),
    severity: claim?.severity ?? "Medium",
    vendor_code: "",
    order_id: "",
    auction_id: "",
    assigned_investigator_id: "",
    financial_action: "refund",
    financial_amount: String(claim?.amount ?? ""),
    reason: "",
  });
  const [options, setOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [loading, setLoading] = useState(mode === "create" || mode === "assign");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  useEffect(() => {
    if (mode !== "create" && mode !== "assign") return;
    let active = true;
    setLoading(true);
    setError(null);
    const request =
      mode === "assign" ? adminApi.getClaimAssignees() : adminApi.getVendors({ per_page: 100 });
    request
      .then((response: ApiRecord) => {
        if (!active) return;
        const rows = response?.data?.data ?? response?.data ?? [];
        setOptions(
          rows.map((row: ApiRecord) => ({
            value: String(mode === "assign" ? row.id : (row.code ?? row.id)),
            label:
              mode === "assign"
                ? row.name
                : `${row.company_name ?? row.name} (${row.code ?? row.id})`,
          })),
        );
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mode, retry]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!form.reason.trim()) {
      setError("A reason is required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const reason = form.reason.trim();
      if (mode === "create" || mode === "edit") {
        const data = {
          title: form.title.trim(),
          description: form.description.trim(),
          category: form.category.trim(),
          claim_amount: Number(form.claim_amount || 0),
          severity: form.severity,
          reason,
        };
        if (mode === "create")
          await adminApi.createDispute({
            ...data,
            vendor_code: form.vendor_code,
            ...(form.order_id.trim() ? { order_id: form.order_id.trim() } : {}),
            ...(form.auction_id.trim() ? { auction_id: form.auction_id.trim() } : {}),
          });
        else if (claim) await adminApi.updateDispute(claim.id, data);
      } else if (mode === "assign" && claim) {
        await adminApi.assignDispute(claim.id, Number(form.assigned_investigator_id), reason);
      } else if (mode === "financial" && claim) {
        if (
          form.financial_action === "refund" &&
          (!form.financial_amount || Number(form.financial_amount) < 0.01)
        ) {
          setError("Refund amount must be at least 0.01 INR.");
          setSaving(false);
          return;
        }
        await adminApi.requestClaimFinancialAction(claim.id, {
          financial_action: form.financial_action,
          financial_amount:
            form.financial_action === "refund" ? Number(form.financial_amount) : null,
          reason,
        });
      }
      onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save claim.");
    } finally {
      setSaving(false);
    }
  }
  const input = (
    key: keyof typeof form,
    label: string,
    required = true,
    type = "text",
    minVal = 0,
  ) => (
    <label className="block space-y-1 text-sm">
      <span>{label}</span>
      <Input
        value={form[key]}
        onChange={(event) => set(key, event.target.value)}
        required={required}
        type={type}
        min={type === "number" ? minVal : undefined}
        step={type === "number" ? "0.01" : undefined}
      />
    </label>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {
              {
                create: "Create claim",
                edit: "Update claim",
                assign: "Assign claim",
                financial: "Request refund or replacement",
              }[mode]
            }
          </DialogTitle>
          <DialogDescription>
            Every change records your reason in the audit log. Financial requests require separate
            approval.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          {(mode === "create" || mode === "assign") && (
            <label className="block space-y-1 text-sm">
              <span>{mode === "create" ? "Claimant" : "Assigned staff member"}</span>
              <select
                className="w-full rounded-md border bg-background p-2"
                required
                disabled={loading}
                value={mode === "create" ? form.vendor_code : form.assigned_investigator_id}
                onChange={(event) =>
                  set(
                    mode === "create" ? "vendor_code" : "assigned_investigator_id",
                    event.target.value,
                  )
                }
              >
                <option value="">{loading ? "Loading…" : "Select an option"}</option>
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(mode === "create" || mode === "edit") && (
            <>
              {input("title", "Title")}
              {input("category", "Category")}
              <label className="block space-y-1 text-sm">
                <span>Description</span>
                <textarea
                  className="w-full rounded-md border bg-background p-2"
                  value={form.description}
                  onChange={(event) => set("description", event.target.value)}
                  required
                />
              </label>
              {input("claim_amount", "Claim amount (INR)", true, "number")}
              <label className="block space-y-1 text-sm">
                <span>Severity</span>
                <select
                  className="w-full rounded-md border bg-background p-2"
                  value={form.severity}
                  onChange={(event) => set("severity", event.target.value)}
                >
                  {["Low", "Medium", "High", "Critical"].map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          {mode === "create" && (
            <>
              {input("order_id", "Order reference (optional)", false)}
              {input("auction_id", "Auction reference (optional)", false)}
            </>
          )}
          {mode === "financial" && (
            <>
              <label className="block space-y-1 text-sm">
                <span>Requested action</span>
                <select
                  className="w-full rounded-md border bg-background p-2"
                  value={form.financial_action}
                  onChange={(event) => set("financial_action", event.target.value)}
                >
                  <option value="refund">Refund</option>
                  <option value="replacement">Replacement</option>
                </select>
              </label>
              {form.financial_action === "refund" &&
                input("financial_amount", "Amount (INR)", true, "number", 0.01)}
            </>
          )}
          <label className="block space-y-1 text-sm">
            <span>Reason</span>
            <textarea
              className="w-full rounded-md border bg-background p-2"
              required
              maxLength={2000}
              value={form.reason}
              onChange={(event) => set("reason", event.target.value)}
            />
          </label>
          {error && (
            <div role="alert" className="text-sm text-destructive">
              {error}
              {options.length === 0 && (mode === "create" || mode === "assign") && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRetry((value) => value + 1)}
                >
                  Retry loading options
                </Button>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || loading}>
              {saving ? "Saving…" : "Save audited action"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
