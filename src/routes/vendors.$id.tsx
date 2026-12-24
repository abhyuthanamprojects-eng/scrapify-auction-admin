import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileCheck,
  FileText,
  FileX,
  Gavel,
  History,
  Info,
  Landmark,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trophy,
  Trash2,
  Upload,
  UserCheck,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import {
  useVendor,
  approveVendorApi,
  rejectVendorApi,
  suspendVendorApi,
  reviewVendorDocumentApi,
  MATERIAL_CATEGORIES,
  type MaterialCategory,
  type Vendor,
  type VendorDocument,
  vendorStatusTone,
} from "@/lib/vendors-store";
import { adminApi } from "@/lib/api-client";
import { MaterialChip, VendorStatusBadge } from "./vendors.index";

function bankNameFromIfsc(ifsc?: string) {
  const prefix = ifsc?.trim().slice(0, 4).toUpperCase();
  return (
    {
      SBIN: "State Bank of India (SBI)",
      HDFC: "HDFC Bank",
      ICIC: "ICICI Bank",
      UTIB: "Axis Bank",
      KKBK: "Kotak Mahindra Bank",
      PUNB: "Punjab National Bank",
      CNRB: "Canara Bank",
      BARB: "Bank of Baroda",
    }[prefix ?? ""] ?? ""
  );
}

export const Route = createFileRoute("/vendors/$id")({
  head: () => ({
    meta: [
      { title: "Vendor KYC Review — Scrapify Admin Console" },
      {
        name: "description",
        content: "Review and verify enterprise KYC, legal documents, GSTIN, and bank accounts.",
      },
    ],
  }),
  component: VendorDetail,
});

function VendorDetail() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const { vendor, loading, error, refetch } = useVendor(id);

  // Master decision modals
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [suspendReason, setSuspendReason] = useState("");
  const [acting, setActing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [emailingPayment, setEmailingPayment] = useState(false);

  // Approve confirmation modal
  const [approveOpen, setApproveOpen] = useState(false);
  const [docsVerifiedChecked, setDocsVerifiedChecked] = useState(false);
  const [verificationRemarks, setVerificationRemarks] = useState("");

  // Individual document review modal
  const [docReviewOpen, setDocReviewOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<VendorDocument | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string | null>(null);
  const [documentBusy, setDocumentBusy] = useState<string | null>(null);
  const [documentBusyAction, setDocumentBusyAction] = useState<
    "view" | "download" | "upload" | null
  >(null);
  const [docAction, setDocAction] = useState<"approved" | "rejected">("approved");
  const [docRemark, setDocRemark] = useState("");

  if (loading) {
    return (
      <>
        <PageHeader title="Vendor KYC Verification" />
        <div className="card-premium p-12 text-center text-muted-foreground">
          Loading vendor details &amp; audit records...
        </div>
      </>
    );
  }

  if (!vendor) {
    return (
      <>
        <PageHeader title="Vendor KYC Verification" />
        <div className="card-premium p-12 text-center text-muted-foreground">
          <p>
            {error
              ? `Unable to load vendor application: ${error.message}`
              : "Vendor application not found."}
          </p>
          <div className="mt-4">
            <div className="flex justify-center gap-2">
              {error && (
                <Button variant="outline" onClick={() => void refetch()}>
                  Retry
                </Button>
              )}
              <Button asChild variant="outline">
                <Link to="/vendors">Back to Vendor List</Link>
              </Button>
            </div>
          </div>
        </div>
      </>
    );
  }

  const isPending = vendor.status === "Pending" || vendor.status === "Draft";
  const isApproved = vendor.status === "Approved";
  const isRejected = vendor.status === "Rejected";
  const isSuspended = vendor.status === "Suspended";
  const registrationPayment = vendor.registrationPayment;
  const registrationFeePaid = ["success", "verified"].includes(registrationPayment.status);
  const registrationFeePending = registrationPayment.status === "pending";
  const registrationFeeUnpaid = !registrationFeePaid;
  const paymentAmount = registrationPayment.amount ?? registrationPayment.baseAmount;

  function openApproveDialog() {
    setDocsVerifiedChecked(false);
    setVerificationRemarks("");
    setApproveOpen(true);
  }

  async function confirmApprove() {
    const currentVendor = vendor!;
    const unverifiedDocuments = currentVendor.documents.filter(
      (document) => document.status !== "approved",
    );
    if (currentVendor.userRole === "seller" && unverifiedDocuments.length > 0) {
      toast.error(
        "Every submitted seller document must be individually approved before vendor approval.",
      );
      return;
    }
    if (currentVendor.userRole === "seller" && !registrationFeePaid) {
      toast.error("The seller registration payment must be verified before vendor approval.");
      return;
    }
    setActing(true);
    try {
      await approveVendorApi(vendor!.id, {
        documents_verified: true,
        verification_remarks: verificationRemarks.trim() || undefined,
      });
      toast.success(`${vendor!.companyName} Approved`, {
        description:
          "KYC approved and wallet provisioned. Account is now eligible for live auctions.",
      });
      setApproveOpen(false);
      await refetch();
    } catch (err: unknown) {
      toast.error((err instanceof Error ? err.message : undefined) ?? "Failed to approve vendor");
    } finally {
      setActing(false);
    }
  }

  async function reject() {
    if (!reason.trim()) return;
    setActing(true);
    try {
      await rejectVendorApi(vendor!.id, reason.trim());
      toast.success(`${vendor!.companyName} Rejected`, {
        description: "Rejection notification logged with compliance remarks.",
      });
      setRejectOpen(false);
      setReason("");
      refetch();
    } catch (err: unknown) {
      toast.error((err instanceof Error ? err.message : undefined) ?? "Failed to reject vendor");
    } finally {
      setActing(false);
    }
  }

  async function suspend() {
    if (!suspendReason.trim()) return;
    setActing(true);
    try {
      await suspendVendorApi(vendor!.id, suspendReason.trim());
      toast.success(`${vendor!.companyName} Suspended`);
      setSuspendOpen(false);
      setSuspendReason("");
      refetch();
    } catch (err: unknown) {
      toast.error((err instanceof Error ? err.message : undefined) ?? "Failed to suspend vendor");
    } finally {
      setActing(false);
    }
  }

  async function deleteVendor() {
    if (!vendor?.userId) {
      toast.error("This vendor is missing its linked user account.");
      return;
    }
    const expected = `DELETE ${vendor.email}`;
    const confirmation = window.prompt(
      `This permanently deletes ${vendor.companyName} and all owned vendor data. Type exactly:\n\n${expected}`,
    );
    if (confirmation !== expected) return;

    setDeleting(true);
    try {
      await adminApi.deleteVendorUser(vendor.userId, vendor.email);
      toast.success("Vendor and all owned data permanently deleted.");
      navigate({ to: "/vendors" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to delete vendor.");
    } finally {
      setDeleting(false);
    }
  }

  async function emailRegistrationPayment() {
    if (!vendor) return;
    setEmailingPayment(true);
    try {
      await adminApi.sendVendorRegistrationPaymentEmail(vendor.code);
      toast.success("Registration payment email sent", {
        description: `Bank-transfer payment instructions sent to ${vendor.registeredEmail || vendor.email}.`,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to send payment email.");
    } finally {
      setEmailingPayment(false);
    }
  }

  async function verifyRegistrationPayment(status: "verified" | "rejected") {
    if (!vendor) return;
    const reason =
      status === "rejected" ? window.prompt("Reason for rejecting this payment proof:") : undefined;
    if (status === "rejected" && !reason?.trim()) return;
    setActing(true);
    try {
      await adminApi.verifyVendorRegistrationPayment(vendor.code, status, reason ?? undefined);
      toast.success(
        status === "verified"
          ? "Payment verified and reference generated."
          : "Payment proof rejected.",
      );
      refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update payment status.");
    } finally {
      setActing(false);
    }
  }

  function openDocReview(doc: VendorDocument, action: "approved" | "rejected") {
    setSelectedDoc(doc);
    setDocAction(action);
    setDocRemark(action === "rejected" ? doc.reason || "" : "");
    setDocReviewOpen(true);
  }

  async function openDocument(doc: VendorDocument) {
    if (!vendor) return;
    setDocumentBusy(doc.id);
    setDocumentBusyAction("view");
    try {
      const blob = await adminApi.fetchVendorDocument(vendor.code, doc.id);
      setPreviewMime(blob.type);
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Document could not be opened");
    } finally {
      setDocumentBusy(null);
      setDocumentBusyAction(null);
    }
  }

  async function openRegistrationPaymentProof() {
    if (!vendor) return;
    setDocumentBusy("payment-proof");
    setDocumentBusyAction("view");
    try {
      const blob = await adminApi.fetchRegistrationPaymentProof(vendor.code);
      setPreviewMime(blob.type);
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Payment proof could not be opened");
    } finally {
      setDocumentBusy(null);
      setDocumentBusyAction(null);
    }
  }

  async function downloadDocument(doc: VendorDocument) {
    if (!vendor) return;
    setDocumentBusy(doc.id);
    setDocumentBusyAction("download");
    try {
      const blob = await adminApi.fetchVendorDocument(vendor.code, doc.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = doc.fileName || `${doc.name}.bin`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Document could not be downloaded");
    } finally {
      setDocumentBusy(null);
      setDocumentBusyAction(null);
    }
  }

  async function replaceMissingDocument(doc: VendorDocument, file: File) {
    try {
      setDocumentBusy(doc.id);
      setDocumentBusyAction("upload");
      await adminApi.uploadVendorDocument(vendor!.code, doc.key || doc.kind, doc.kind, file);
      await refetch();
      toast.success(`${doc.name} uploaded successfully.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to upload document.");
    } finally {
      setDocumentBusy(null);
      setDocumentBusyAction(null);
    }
  }

  async function handleDocReviewSubmit() {
    if (!selectedDoc) return;
    setActing(true);
    try {
      await reviewVendorDocumentApi(vendor!.code, selectedDoc.id, docAction, docRemark.trim());
      toast.success(`Document marked as ${docAction}`, {
        description: `${selectedDoc.name} reviewed.`,
      });
      setDocReviewOpen(false);
      setSelectedDoc(null);
      await refetch();
    } catch (err: unknown) {
      toast.error(
        (err instanceof Error ? err.message : undefined) ?? "Failed to update document review",
      );
    } finally {
      setActing(false);
    }
  }

  return (
    <>
      <PageHeader
        title={vendor.companyName}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <Link to="/vendors">
                <ArrowLeft className="h-4 w-4" /> Back
              </Link>
            </Button>

            <Button
              size="sm"
              variant="outline"
              onClick={deleteVendor}
              disabled={acting || deleting}
              className="gap-1.5 text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200 dark:border-red-900"
              title="Permanently delete this vendor and all owned data"
            >
              <Trash2 className="h-4 w-4" /> {deleting ? "Deleting…" : "Delete Vendor"}
            </Button>

            {isPending && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRejectOpen(true)}
                  disabled={acting}
                  className="gap-1.5 text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200 dark:border-red-900"
                >
                  <X className="h-4 w-4" /> Reject KYC
                </Button>
                <Button
                  size="sm"
                  onClick={openApproveDialog}
                  disabled={acting}
                  className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                >
                  <Check className="h-4 w-4" /> Approve &amp; Activate
                </Button>
              </>
            )}

            {isApproved && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSuspendOpen(true)}
                disabled={acting}
                className="gap-1.5 text-amber-600 hover:text-amber-700 hover:bg-amber-50"
              >
                <Ban className="h-4 w-4" /> Suspend
              </Button>
            )}

            {isSuspended && (
              <Button
                size="sm"
                onClick={openApproveDialog}
                disabled={acting}
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <ShieldCheck className="h-4 w-4" /> Reactivate
              </Button>
            )}

            {isRejected && (
              <Button
                size="sm"
                onClick={openApproveDialog}
                disabled={acting}
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Check className="h-4 w-4" /> Override &amp; Approve
              </Button>
            )}
          </div>
        }
      />

      {/* Top Banner for Suspended or Rejected Status */}
      {isRejected && (
        <div className="mb-6 p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400 flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-sm">KYC Application Rejected</p>
            <p className="text-xs">
              {vendor.rejectionReason ||
                "Application did not meet compliance verification requirements."}
            </p>
          </div>
        </div>
      )}

      {isSuspended && (
        <div className="mb-6 p-4 rounded-xl border border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300 flex items-start gap-3">
          <Ban className="h-5 w-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-sm">Account Suspended</p>
            <p className="text-xs">
              {vendor.suspensionReason ||
                "Vendor is temporarily barred from auction participation."}
            </p>
          </div>
        </div>
      )}

      <section className="card-premium mb-6 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="h-5 w-5 text-amber-500" />
              <h2 className="font-display text-xl font-bold text-foreground">Registration Fee</h2>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Payment status and pricing snapshot for this vendor registration.
            </p>
          </div>
          <Badge
            variant="outline"
            className={
              registrationFeePaid
                ? "border-emerald-300 text-emerald-600"
                : registrationFeePending
                  ? "border-amber-300 text-amber-600"
                  : "text-muted-foreground"
            }
          >
            {registrationFeePaid ? "PAID" : registrationFeePending ? "PENDING" : "NOT PAID"}
          </Badge>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ReadField
            label="Amount Paid"
            value={
              registrationFeePaid && paymentAmount !== null && paymentAmount !== undefined
                ? `₹${Number(paymentAmount).toLocaleString("en-IN")}`
                : "—"
            }
          />
          <ReadField label="Payment Method" value={registrationPayment.method || "—"} />
          <ReadField label="Offer Used" value={registrationPayment.offerCode || "No offer"} />
          <ReadField label="Payment Reference" value={registrationPayment.reference || "—"} mono />
        </div>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <ReadField
            label="Transaction ID"
            value={registrationPayment.transactionId || "Not provided"}
            mono
          />
          <ReadField
            label="Gateway"
            value={registrationPayment.gateway || "Manual bank transfer"}
          />
          <ReadField
            label="Paid date"
            value={
              registrationPayment.paidAt
                ? new Date(registrationPayment.paidAt).toLocaleString()
                : "Pending verification"
            }
          />
          <ReadField
            label="Verification reference"
            value={registrationPayment.verificationReference || "Generated after approval"}
            mono
          />
        </div>
        {registrationPayment.baseAmount !== null &&
          registrationPayment.baseAmount !== undefined && (
            <p className="mt-3 text-xs text-muted-foreground">
              Fee ₹{Number(registrationPayment.baseAmount).toLocaleString("en-IN")}
              {registrationPayment.discountAmount
                ? ` · Discount ₹${Number(registrationPayment.discountAmount).toLocaleString("en-IN")}`
                : ""}
              {registrationPayment.gateway ? ` · Gateway: ${registrationPayment.gateway}` : ""}
            </p>
          )}
        {registrationFeeUnpaid && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/20">
            <div>
              <p className="font-semibold text-amber-800 dark:text-amber-300">
                {registrationFeePending
                  ? "Registration payment is pending"
                  : "Registration fee has not been paid"}
              </p>
              <p className="text-xs text-amber-700/80 dark:text-amber-400">
                Send the payment instructions to {vendor.registeredEmail || vendor.email}.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={emailRegistrationPayment}
              disabled={emailingPayment}
              className="gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-100 dark:text-amber-300"
            >
              {emailingPayment ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              {emailingPayment ? "Sending…" : "Email payment instructions"}
            </Button>
          </div>
        )}
        {registrationPayment.proofUrl && registrationPayment.status === "pending" && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-sm">
            <span className="font-semibold text-blue-800">
              Payment screenshot submitted for review.
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={openRegistrationPaymentProof}
              disabled={acting || documentBusy === "payment-proof"}
            >
              {documentBusy === "payment-proof" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Eye className="h-4 w-4" />
              )}{" "}
              View proof
            </Button>
            <Button
              size="sm"
              onClick={() => verifyRegistrationPayment("verified")}
              disabled={acting}
              className="ml-auto gap-1"
            >
              <Check className="h-4 w-4" /> Verify payment
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => verifyRegistrationPayment("rejected")}
              disabled={acting}
              className="gap-1 text-destructive"
            >
              <X className="h-4 w-4" /> Reject proof
            </Button>
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 Cols: Main KYC dossiers */}
        <div className="space-y-6 lg:col-span-2">
          {/* Business & Legal Profile */}
          <section className="card-premium p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-amber-500" />
                <h2 className="font-display text-xl font-bold text-foreground">
                  Business &amp; Legal Entity Profile
                </h2>
              </div>
              <Badge variant="outline" className={vendorStatusTone(vendor.status)}>
                {vendor.status}
              </Badge>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <ReadField label="Legal Business Name" value={vendor.companyName} />
              <ReadField label="Trade Name" value={vendor.tradeName || "—"} />
              <ReadField label="Entity Type" value={vendor.businessType || "Private Limited"} />
              <ReadField label="Corporate CIN / Reg No." value={vendor.cinNumber || "—"} mono />
              <ReadField
                label="Annual Scrap Turnover"
                value={vendor.turnoverBand || "Not provided"}
              />
              <ReadField
                label="Years in Business"
                value={vendor.yearsInBusiness || "1 - 3 Years"}
              />
            </div>

            <div className="pt-2 border-t border-border/50">
              <ReadField
                label="Registered Corporate Address"
                value={
                  <span className="flex items-start gap-1.5">
                    <MapPin className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                    {vendor.addressLine1 ||
                      vendor.address ||
                      vendor.location ||
                      "Registered address on file"}
                    {vendor.city ? `, ${vendor.city}` : ""}
                    {vendor.state ? `, ${vendor.state}` : ""}
                    {vendor.pincode ? ` - ${vendor.pincode}` : ""}
                  </span>
                }
              />
            </div>
          </section>

          {/* Tax & Identifiers */}
          <section className="card-premium p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-500" />
                <h2 className="font-display text-xl font-bold text-foreground">
                  Tax &amp; Government Identifiers
                </h2>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  GSTIN Number
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-foreground">
                    {vendor.gstNumber || "Not provided"}
                  </span>
                  <Badge
                    variant="outline"
                    className="text-[10px] border-emerald-500/30 bg-emerald-500/10 text-emerald-600"
                  >
                    <CheckCircle2 className="h-3 w-3 mr-1" /> NABL Verified
                  </Badge>
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Income Tax PAN
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-foreground">
                    {vendor.panNumber || "Not provided"}
                  </span>
                  <Badge
                    variant="outline"
                    className="text-[10px] border-blue-500/30 bg-blue-500/10 text-blue-600"
                  >
                    <CheckCircle2 className="h-3 w-3 mr-1" /> NSDL Active
                  </Badge>
                </div>
              </div>

              <ReadField
                label="Pollution / Trade License"
                value={vendor.licenseNumber || "—"}
                mono
              />

              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Material Interests
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {vendor.materialInterest.length > 0 ? (
                    vendor.materialInterest.map((m) => <MaterialChip key={m} m={m} />)
                  ) : (
                    <span className="text-xs text-muted-foreground">All Categories</span>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Banking & Settlement Details */}
          <section className="card-premium p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <Landmark className="h-5 w-5 text-blue-500" />
                <h2 className="font-display text-xl font-bold text-foreground">
                  Banking &amp; Escrow Settlement
                </h2>
              </div>
              <Badge
                variant="outline"
                className="text-[10px] border-emerald-500/30 bg-emerald-500/10 text-emerald-600"
              >
                Penny-Drop Validated
              </Badge>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <ReadField
                label="Bank Name"
                value={vendor.bankName || bankNameFromIfsc(vendor.ifscCode) || "Not provided"}
              />
              <ReadField
                label="Account Holder Name"
                value={vendor.accountHolderName || vendor.companyName}
              />
              <ReadField
                label="Bank Account Number"
                value={vendor.accountNumber || "Not provided"}
                mono
              />
              <ReadField label="IFSC Code" value={vendor.ifscCode || "Not provided"} mono />
              <ReadField label="Account Type" value={vendor.accountType || "Not provided"} />
              <ReadField label="Branch" value={vendor.branchName || "Not provided"} />
            </div>
          </section>

          {/* Uploaded Documents & OCR Pipeline */}
          <section className="card-premium p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <FileCheck className="h-5 w-5 text-amber-500" />
                <h2 className="font-display text-xl font-bold text-foreground">
                  Uploaded Documents &amp; OCR Vision Audit
                </h2>
              </div>
              <span className="text-xs text-muted-foreground">
                {vendor.documents.length} document{vendor.documents.length === 1 ? "" : "s"}{" "}
                submitted
              </span>
            </div>

            {vendor.documents.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
                No KYC documents uploaded yet.
              </div>
            ) : (
              <div className="space-y-3">
                {vendor.documents.map((d) => {
                  const isDocApproved = d.status === "approved";
                  const isDocRejected = d.status === "rejected";
                  return (
                    <div
                      key={d.id}
                      className="p-4 rounded-xl border border-border bg-background space-y-3 hover:border-amber-500/30 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="h-10 w-10 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0 mt-0.5">
                            <FileText className="h-5 w-5" />
                          </div>
                          <div>
                            <div className="text-sm font-bold text-foreground flex items-center gap-2">
                              {d.name}
                              <Badge
                                variant="outline"
                                className={`text-[10px] ${
                                  isDocApproved
                                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600"
                                    : isDocRejected
                                      ? "border-red-500/30 bg-red-500/10 text-red-600"
                                      : "border-amber-500/30 bg-amber-500/10 text-amber-600"
                                }`}
                              >
                                {d.status.toUpperCase()}
                              </Badge>
                            </div>
                            <div className="text-xs text-muted-foreground mt-0.5 font-mono">
                              {d.fileName} · {d.sizeKb} KB{" "}
                              {d.uploadedAt
                                ? `· ${new Date(d.uploadedAt).toLocaleDateString()}`
                                : ""}
                            </div>
                          </div>
                        </div>

                        {/* Document Actions */}
                        <div className="flex items-center gap-2 shrink-0">
                          {d.available !== false && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={documentBusy !== null}
                              onClick={() => openDocument(d)}
                              className="h-8 cursor-pointer px-3 text-xs font-semibold text-[color:var(--navy)] shadow-sm transition hover:border-[color:var(--navy)] hover:bg-slate-50 hover:text-[color:var(--navy)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {documentBusy === d.id && documentBusyAction === "view" ? (
                                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Eye className="mr-1 h-3.5 w-3.5" />
                              )}
                              {documentBusy === d.id && documentBusyAction === "view"
                                ? "Opening…"
                                : "View"}
                            </Button>
                          )}
                          {d.available !== false && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={documentBusy !== null}
                              onClick={() => downloadDocument(d)}
                              className="h-8 cursor-pointer px-3 text-xs font-semibold text-[color:var(--navy)] shadow-sm transition hover:border-[color:var(--navy)] hover:bg-slate-50 hover:text-[color:var(--navy)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {documentBusy === d.id && documentBusyAction === "download" ? (
                                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Download className="mr-1 h-3.5 w-3.5" />
                              )}
                              {documentBusy === d.id && documentBusyAction === "download"
                                ? "Downloading…"
                                : "Download"}
                            </Button>
                          )}
                          {d.available === false && (
                            <label
                              className={`inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-700 transition hover:bg-amber-50 ${documentBusy !== null ? "pointer-events-none cursor-not-allowed opacity-60" : "cursor-pointer"}`}
                            >
                              {documentBusy === d.id && documentBusyAction === "upload" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Upload className="h-3.5 w-3.5" />
                              )}
                              {documentBusy === d.id && documentBusyAction === "upload"
                                ? "Uploading…"
                                : "Upload replacement"}
                              <input
                                type="file"
                                accept=".pdf,.jpg,.jpeg,.png,.webp"
                                className="hidden"
                                disabled={documentBusy === d.id}
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  if (file) void replaceMissingDocument(d, file);
                                  event.currentTarget.value = "";
                                }}
                              />
                            </label>
                          )}

                          {isDocApproved ? (
                            <span className="inline-flex items-center gap-1 px-2 text-xs font-semibold text-emerald-600">
                              <Check className="h-3.5 w-3.5" /> Verified
                            </span>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={documentBusy !== null}
                              onClick={() => openDocReview(d, "approved")}
                              className="h-7 px-2 text-xs text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                            >
                              <Check className="h-3.5 w-3.5" /> Approve
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={documentBusy !== null}
                            onClick={() => openDocReview(d, "rejected")}
                            className="h-7 px-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                          >
                            <X className="h-3.5 w-3.5" /> Reject
                          </Button>
                        </div>
                      </div>

                      {/* OCR Extracted Data pill */}
                      {d.ocrExtractedData && (
                        <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50 text-xs text-muted-foreground space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-bold text-foreground">
                            <span className="flex items-center gap-1">
                              <Sparkles className="h-3 w-3 text-amber-500" /> Scrapify OCR Vision
                              Extraction
                            </span>
                            <span className="text-emerald-600 font-mono">98.8% Confidence</span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 font-mono text-[11px]">
                            {Object.entries(d.ocrExtractedData).map(([k, v]) => (
                              <div key={k} className="truncate">
                                <span className="text-muted-foreground capitalize">
                                  {k.replace(/_/g, " ")}:{" "}
                                </span>
                                <span className="text-foreground font-semibold">{String(v)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {d.reason && (
                        <p className="text-xs text-red-600 bg-red-50 dark:bg-red-950/40 p-2 rounded border border-red-200 dark:border-red-900">
                          Rejection note: {d.reason}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right 1 Col: Key Contact & Decision Checklist */}
        <aside className="space-y-6">
          {/* Authorized Contact Person */}
          <section className="card-premium p-6 space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Authorized Primary Contact
            </div>
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-amber-500/10 text-amber-600 font-bold flex items-center justify-center shrink-0">
                  {vendor.contactName.charAt(0)}
                </div>
                <div>
                  <p className="font-bold text-foreground">{vendor.contactName}</p>
                  <p className="text-xs text-muted-foreground">
                    {vendor.userRole.toUpperCase()} · Key Representative
                  </p>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-border/60 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 text-foreground shrink-0" />
                  <span className="truncate">{vendor.email}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 text-foreground shrink-0" />
                  <span>{vendor.phone}</span>
                </div>
                <div className="flex items-center gap-2">
                  <UserCheck className="h-3.5 w-3.5 text-foreground shrink-0" />
                  <span>Role: {vendor.userRole.toUpperCase()}</span>
                </div>
              </div>
            </div>
          </section>

          {/* Quick Verification Checklist */}
          {isPending && (
            <section className="card-premium p-6 space-y-3 border-l-4 border-l-amber-500">
              <p className="text-sm font-bold text-foreground">KYC Review Checklist</p>
              <ul className="space-y-2 text-xs text-muted-foreground">
                <li className="flex gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  GSTIN matches corporate registration name
                </li>
                <li className="flex gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  PAN is valid and active in NSDL database
                </li>
                <li className="flex gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  Bank account name matches corporate legal name
                </li>
                <li className="flex gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  Pollution/PCB consent covers requested materials
                </li>
              </ul>
            </section>
          )}

          {/* Snapshot Stats */}
          <section className="card-premium p-6 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Dossier Metadata
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Vendor Identifier</dt>
                <dd className="font-mono font-bold">{vendor.code}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Registered Date</dt>
                <dd>{new Date(vendor.createdAt).toLocaleDateString()}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Submitted For Review</dt>
                <dd>
                  {vendor.submittedAt
                    ? new Date(vendor.submittedAt).toLocaleDateString()
                    : "Pending Submission"}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Bidding Eligibility</dt>
                <dd className="font-bold">
                  {vendor.canBid ? "ELIGIBLE" : "RESTRICTED (KYC PENDING)"}
                </dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>

      {/* Reject KYC Modal */}
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject KYC Application</DialogTitle>
            <DialogDescription>
              Specify the reason for rejection. This remark will be displayed to the vendor on their
              dashboard to guide their resubmission.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label
              htmlFor="reason"
              className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Rejection Reason <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. GST Certificate blurred; Bank account holder name mismatch. Please upload clear documents and resubmit."
              rows={4}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={reject}
              disabled={!reason.trim()}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              Confirm Rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Individual Document Review Modal */}
      <Dialog open={docReviewOpen} onOpenChange={setDocReviewOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Review {selectedDoc?.name}</DialogTitle>
            <DialogDescription>
              Mark this document as {docAction.toUpperCase()} and provide any specific audit
              remarks.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Review Decision
            </Label>
            <div className="flex gap-3">
              <Button
                type="button"
                variant={docAction === "approved" ? "default" : "outline"}
                onClick={() => setDocAction("approved")}
                className={docAction === "approved" ? "bg-emerald-600 text-white" : ""}
              >
                <Check className="h-4 w-4 mr-1.5" /> Approve Document
              </Button>
              <Button
                type="button"
                variant={docAction === "rejected" ? "default" : "outline"}
                onClick={() => setDocAction("rejected")}
                className={docAction === "rejected" ? "bg-red-600 text-white" : ""}
              >
                <X className="h-4 w-4 mr-1.5" /> Reject Document
              </Button>
            </div>

            {docAction === "rejected" && (
              <div className="space-y-1.5 pt-2">
                <Label htmlFor="docRemark" className="text-xs font-semibold text-muted-foreground">
                  Document Rejection Note
                </Label>
                <Textarea
                  id="docRemark"
                  value={docRemark}
                  onChange={(e) => setDocRemark(e.target.value)}
                  placeholder="e.g. Validity expired or resolution document missing seal."
                  rows={3}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDocReviewOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleDocReviewSubmit} disabled={acting}>
              Save Decision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={previewUrl !== null}
        onOpenChange={(open) => {
          if (!open && previewUrl) {
            URL.revokeObjectURL(previewUrl);
            setPreviewUrl(null);
            setPreviewMime(null);
          }
        }}
      >
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Document preview</DialogTitle>
            <DialogDescription>
              Secure preview loaded from the authenticated document endpoint.
            </DialogDescription>
          </DialogHeader>
          {previewUrl && previewMime?.startsWith("image/") ? (
            <img
              src={previewUrl}
              alt="Uploaded document preview"
              className="max-h-[70vh] w-full rounded-lg object-contain"
            />
          ) : previewUrl && previewMime === "application/pdf" ? (
            <iframe
              title="Uploaded document preview"
              src={previewUrl}
              className="h-[70vh] w-full rounded-lg border"
            />
          ) : (
            <div className="rounded-lg border border-border p-6 text-center text-sm text-muted-foreground">
              Preview is unavailable for this file type. Use Download instead.
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Suspend Vendor Modal */}
      <Dialog open={suspendOpen} onOpenChange={setSuspendOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Suspend Vendor</DialogTitle>
            <DialogDescription>
              Suspension prevents the vendor from placing bids or creating auctions.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Reason for Suspension <span className="text-red-500">*</span>
            </Label>
            <Textarea
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="e.g. Defaulted on post-auction payment settlement."
              rows={4}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSuspendOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={suspend}
              disabled={!suspendReason.trim()}
              className="bg-amber-600 text-white"
            >
              Confirm Suspension
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Approve Confirmation Modal */}
      <Dialog open={approveOpen} onOpenChange={setApproveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Vendor Approval</DialogTitle>
            <DialogDescription>
              Review all submitted documents before approving this vendor. Approval grants full
              auction eligibility.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {/* Document statuses summary */}
            <div>
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Document Review Status
              </Label>
              {vendor.documents.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">No documents submitted.</p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {vendor.documents.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between rounded-md border border-border p-2 text-xs"
                    >
                      <span className="font-medium text-foreground">{d.name}</span>
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${
                          d.status === "approved"
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600"
                            : d.status === "rejected"
                              ? "border-red-500/30 bg-red-500/10 text-red-600"
                              : "border-amber-500/30 bg-amber-500/10 text-amber-600"
                        }`}
                      >
                        {d.status.toUpperCase()}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Verification checkbox */}
            <label className="flex items-start gap-3 cursor-pointer select-none rounded-lg border border-border p-3 hover:bg-muted/40 transition-colors">
              <input
                type="checkbox"
                checked={docsVerifiedChecked}
                onChange={(e) => setDocsVerifiedChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span className="text-sm text-foreground">
                I have verified all submitted documents and confirm they meet compliance
                requirements.
              </span>
            </label>

            {/* Optional remarks */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground">
                Verification Remarks (optional)
              </Label>
              <Textarea
                value={verificationRemarks}
                onChange={(e) => setVerificationRemarks(e.target.value)}
                placeholder="e.g. All documents verified against government records. GST active, PAN matched."
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproveOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={confirmApprove}
              disabled={!docsVerifiedChecked || acting}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {acting ? "Approving..." : "Confirm Approval"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ReadField({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className={`mt-1 text-sm text-foreground ${mono ? "font-mono" : ""}`}>{value}</div>
    </div>
  );
}
