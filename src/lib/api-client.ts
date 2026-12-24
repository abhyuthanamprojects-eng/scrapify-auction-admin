import type { ApiRecord } from "@/lib/api-record";
export interface RfqSubmission {
  id: number;
  version: number;
  status: string;
  company_name: string | null;
  normalized_amount: string | number | null;
  verified_rfq_value: string | number | null;
  review_reason: string | null;
  validation_warnings: string[] | null;
  submitted_at: string | null;
}

// Scrapify Auctions Admin Unified API Client
// Connects Super Admin & Operations Console directly to Laravel REST API (/api/v1)

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_API_URL ||
  (typeof window !== "undefined" && (window as ApiRecord).ENV_API_URL) ||
  "https://api.scrapifyauctions.com/api/v1";

function toQueryString(params: Record<string, unknown> = {}): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    sp.set(key, String(value));
  }
  return sp.toString();
}

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
  meta?: {
    current_page?: number;
    last_page?: number;
    total?: number;
  };
  error?: {
    code: string;
    details?: ApiRecord;
  };
}

export class ApiUnauthorizedError extends Error {
  constructor(message = "Unauthorized") {
    super(message);
    this.name = "ApiUnauthorizedError";
  }
}

export class ApiForbiddenError extends Error {
  code?: string;

  constructor(message = "Forbidden", code?: string) {
    super(message);
    this.name = "ApiForbiddenError";
    this.code = code;
  }
}

class ScrapifyAdminApiClient {
  private token: string | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      // Read from sessionStorage (session-only auth)
      this.token = sessionStorage.getItem("scrapify_admin_token");
    }
  }

  setToken(token: string | null) {
    this.token = token;
    if (typeof window !== "undefined") {
      if (token) {
        sessionStorage.setItem("scrapify_admin_token", token);
      } else {
        sessionStorage.removeItem("scrapify_admin_token");
        // Also clean up any stale localStorage from old implementation
        localStorage.removeItem("scrapify_admin_token");
      }
    }
  }

  getToken(): string | null {
    return this.token;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${API_BASE_URL}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...((options.headers as Record<string, string>) || {}),
    };

    // Avoid an unnecessary CORS preflight for requests that have no body.
    if (
      options.body !== undefined &&
      options.body !== null &&
      !(options.body instanceof FormData)
    ) {
      headers["Content-Type"] ??= "application/json";
    }

    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }

    const method = (options.method || "GET").toUpperCase();
    const retrySafe = method === "GET" || method === "HEAD";

    let res: Response | null = null;
    for (let attempt = 0; ; attempt += 1) {
      try {
        res = await fetch(url, { credentials: "omit", ...options, headers });
      } catch (err) {
        if (retrySafe && attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
          continue;
        }
        console.warn(`[AdminApi] Network error for ${endpoint}:`, err);
        throw new Error(`Network error: Unable to reach the server. Please check your connection.`);
      }

      if (
        retrySafe &&
        (res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500) &&
        attempt < 3
      ) {
        const retryAfter = Number(res.headers.get("Retry-After"));
        const serverDelay =
          Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 10000) : 0;
        await new Promise((resolve) =>
          setTimeout(resolve, Math.max(serverDelay, 250 * 2 ** attempt)),
        );
        continue;
      }
      break;
    }

    // Handle auth errors centrally
    if (res.status === 401) {
      this.handleUnauthorized();
      throw new ApiUnauthorizedError("Your session has expired. Please log in again.");
    }

    if (res.status === 403) {
      const json = await res.json().catch(() => ({}));
      throw new ApiForbiddenError(
        json.message || "You don't have permission to perform this action.",
        json.error?.code,
      );
    }

    let json: ApiRecord;
    try {
      json = await res.json();
    } catch {
      if (!res.ok) throw new Error(`Server error (${res.status})`);
      return {} as T;
    }

    if (!res.ok) {
      const message =
        json.message ||
        json.error?.message ||
        (json.errors ? Object.values(json.errors).flat().join(", ") : null) ||
        `API Error: ${res.status}`;
      throw new Error(message);
    }

    return json as T;
  }

  private async requestBlob(endpoint: string, fallbackMessage: string): Promise<Blob> {
    const url = endpoint.startsWith("http")
      ? endpoint
      : `${API_BASE_URL}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          Accept: "application/octet-stream",
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
      });
    } catch {
      throw new Error("Network error: Unable to reach the server. Please check your connection.");
    }
    if (res.status === 401) {
      this.handleUnauthorized();
      throw new ApiUnauthorizedError("Your session has expired. Please log in again.");
    }
    if (res.status === 403) {
      const json = await res.json().catch(() => ({}));
      throw new ApiForbiddenError(
        json.message || "You don't have permission to access this document.",
        json.error?.code,
      );
    }
    if (!res.ok) {
      let message = fallbackMessage;
      try {
        const json = await res.json();
        message = json.message || json.error?.message || message;
      } catch {
        // Keep the safe generic message for non-JSON server errors.
      }
      throw new Error(message);
    }
    return res.blob();
  }

  async listOrderPaymentProofs(page: number) {
    return this.request<{
      data: { id: number; order_code: string; amount_inr: number; transaction_id: string }[];
      last_page: number;
    }>(`/admin/order-payments?page=${page}`);
  }

  async downloadOrderPaymentProof(id: number) {
    return this.requestBlob(
      `/admin/order-payments/${id}/proof`,
      "Payment proof could not be downloaded.",
    );
  }

  async reviewOrderPayment(
    id: number,
    review:
      { decision: "approve"; received_amount: string } | { decision: "reject"; reason: string },
  ) {
    return this.request(`/admin/order-payments/${id}/review`, {
      method: "POST",
      body: JSON.stringify(review),
    });
  }

  private handleUnauthorized() {
    this.setToken(null);
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("scrapify_admin_user_session");
      sessionStorage.removeItem("admin.role.v2");
      // Clear any stale localStorage
      localStorage.removeItem("scrapify_admin_user_session");
      localStorage.removeItem("scrapify_admin_token");
      localStorage.removeItem("admin.role.v2");
      // Redirect to login — only if not already there
      if (!window.location.pathname.startsWith("/login")) {
        window.location.href = "/login";
      }
    }
  }

  /* ---------------- Auth & Staff ---------------- */
  async login(identifier: string, password: string) {
    const res = await this.request<ApiRecord>("/admin/auth/login", {
      method: "POST",
      // Login does not need an Authorization header. Form-encoded data keeps
      // this cross-origin request "simple", avoiding a separate OPTIONS
      // preflight that can be rate-limited by the production edge proxy.
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ identifier, password }).toString(),
    });
    if (res.token) {
      this.setToken(res.token);
    }
    return res;
  }

  async me() {
    return this.request<ApiRecord>("/admin/auth/me");
  }

  async logout() {
    try {
      await this.request("/admin/auth/logout", { method: "POST" });
    } finally {
      this.setToken(null);
    }
  }

  async getOtpSettings() {
    return this.request<ApiRecord>("/admin/otp-settings");
  }

  async getOtpHistory(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/admin/otp-history${query ? `?${query}` : ""}`);
  }

  async updateOtpSettings(data: Record<string, unknown>) {
    return this.request<ApiRecord>("/admin/otp-settings", {
      method: "PUT",
      body: JSON.stringify(data),
    });
  }

  async sendOtpTest(phone: string) {
    return this.request<ApiRecord>("/admin/otp-settings/test", {
      method: "POST",
      body: JSON.stringify({ phone }),
    });
  }

  async sendEmailOtpTest(email: string) {
    return this.request<ApiRecord>("/admin/otp-settings/test-email", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  async getIntegrationSettings() {
    return this.request<ApiRecord>("/admin/integration-settings");
  }

  async updateIntegrationSettings(data: Record<string, unknown>) {
    return this.request<ApiRecord>("/admin/integration-settings", {
      method: "PUT",
      body: JSON.stringify(data),
    });
  }

  async testVerificationProvider(data: Record<string, unknown>) {
    return this.request<ApiRecord>("/admin/integration-settings/test-verification", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  /* ---------------- Organizations & Customers ---------------- */
  async getOrganizations(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/organizations${query ? `?${query}` : ""}`);
  }

  async createOrganization(data: ApiRecord) {
    return this.request<ApiRecord>("/organizations", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async approveOrganization(code: string) {
    return this.request<ApiRecord>(`/organizations/${code}/approve`, { method: "POST" });
  }

  async rejectOrganization(code: string, reason: string) {
    return this.request<ApiRecord>(`/organizations/${code}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  /* ---------------- Vendors & KYB Verification ---------------- */
  async getVendors(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/vendors${query ? `?${query}` : ""}`);
  }

  async getVendor(code: string) {
    return this.request<ApiRecord>(`/vendors/${code}`);
  }

  async sendVendorRegistrationPaymentEmail(code: string) {
    return this.request<ApiRecord>(`/vendors/${code}/registration-payment/email`, {
      method: "POST",
    });
  }

  async verifyVendorRegistrationPayment(
    code: string,
    status: "verified" | "rejected",
    reason?: string,
  ) {
    return this.request<ApiRecord>(`/vendors/${code}/registration-payment/verify`, {
      method: "POST",
      body: JSON.stringify({ status, reason: reason?.trim() || undefined }),
    });
  }

  async fetchRegistrationPaymentProof(code: string) {
    return this.requestBlob(
      `/vendors/${code}/registration-payment/proof`,
      "Payment proof could not be loaded.",
    );
  }

  async deleteVendorUser(userId: number, email: string) {
    return this.request<ApiRecord>(`/admin/organisation/users/${userId}`, {
      method: "DELETE",
      body: JSON.stringify({
        confirmation: `DELETE ${email}`,
      }),
    });
  }

  async getKyb(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/admin/kyb${query ? `?${query}` : ""}`);
  }
  async getKybDetails(id: number | string) {
    return this.request<ApiRecord>(`/admin/kyb/${id}`);
  }
  async verifySellerGstin(id: number | string, gstin: string, reason: string) {
    return this.request<ApiRecord>(`/admin/kyb/${id}/gstin/verify`, {
      method: "POST",
      body: JSON.stringify({ gstin, reason }),
    });
  }
  async approveSellerGstinManually(
    id: number | string,
    gstin: string,
    reason: string,
    evidence: string,
  ) {
    return this.request<ApiRecord>(`/admin/kyb/${id}/gstin/manual-approve`, {
      method: "POST",
      body: JSON.stringify({ gstin, reason, evidence_reference: evidence, review_confirmed: true }),
    });
  }
  async approveKyb(id: number | string, reason: string, stagingManual = false) {
    return this.request<ApiRecord>(`/admin/kyb/${id}/approve`, {
      method: "POST",
      body: JSON.stringify({ reason, staging_manual: stagingManual }),
    });
  }
  async rejectKyb(id: number | string, reason: string) {
    return this.request<ApiRecord>(`/admin/kyb/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }
  async requestKybReverification(id: number | string, reason: string) {
    return this.request<ApiRecord>(`/admin/kyb/${id}/request-reverification`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  async uploadVendorDocument(vendorCode: string, docKey: string, kind: string, file: File) {
    const formData = new FormData();
    formData.append("doc_key", docKey);
    formData.append("kind", kind);
    formData.append("file", file);

    const url = `${API_BASE_URL}/vendors/${vendorCode}/documents`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) headers["Authorization"] = `Bearer ${this.token}`;

    const res = await fetch(url, { method: "POST", headers, body: formData });
    if (res.status === 401) {
      this.handleUnauthorized();
      throw new ApiUnauthorizedError();
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.message || json.error?.message || "Document upload failed");
    return json;
  }

  async approveVendor(
    code: string,
    data: { documents_verified: boolean; verification_remarks?: string } = {
      documents_verified: true,
    },
  ) {
    return this.request<ApiRecord>(`/vendors/${code}/approve`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async rejectVendor(code: string, reason: string) {
    return this.request<ApiRecord>(`/vendors/${code}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  async suspendVendor(code: string, reason: string) {
    return this.request<ApiRecord>(`/vendors/${code}/suspend`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  async reviewVendorDocument(
    vendorCode: string,
    docId: number | string,
    status: "approved" | "rejected",
    reason?: string,
  ) {
    return this.request<ApiRecord>(`/vendors/${vendorCode}/documents/${docId}`, {
      method: "PATCH",
      body: JSON.stringify({ status, reason }),
    });
  }

  getVendorDocumentDownloadUrl(vendorCode: string, docId: number | string): string {
    return `${API_BASE_URL}/vendors/${vendorCode}/documents/${docId}/download`;
  }

  async fetchVendorDocument(vendorCode: string, docId: number | string): Promise<Blob> {
    return this.requestBlob(
      this.getVendorDocumentDownloadUrl(vendorCode, docId),
      "Document could not be downloaded",
    );
  }

  /* ---------------- Auctions & Control Room ---------------- */
  async getAuctions(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/auctions${query ? `?${query}` : ""}`);
  }

  async getRfqSubmissions(code: string) {
    return this.request<{
      data: RfqSubmission[];
      meta?: { benchmark_finalized: boolean; benchmark_strategy: string } | null;
    }>(`/auctions/${encodeURIComponent(code)}/rfq-submissions`);
  }

  async downloadRfq(code: string, id: number) {
    return this.requestBlob(
      `/auctions/${encodeURIComponent(code)}/rfq-submissions/${id}/download`,
      "RFQ download failed.",
    );
  }

  async finalizeRfqBenchmark(code: string, value?: number) {
    return this.request(`/auctions/${encodeURIComponent(code)}/rfq/benchmark/finalize`, {
      method: "POST",
      body: JSON.stringify(value === undefined ? {} : { value }),
    });
  }

  async reviewRfq(
    code: string,
    id: number,
    data: { action: string; reason?: string; corrected_amount?: number },
  ) {
    return this.request<{ data: RfqSubmission }>(
      `/auctions/${encodeURIComponent(code)}/rfq-submissions/${id}/review`,
      { method: "POST", body: JSON.stringify(data) },
    );
  }

  async getAuction(code: string) {
    return this.request<ApiRecord>(`/auctions/${code}`);
  }

  async getAuctionNotes(code: string) {
    return this.request<ApiRecord>(`/auctions/${encodeURIComponent(code)}/notes`);
  }

  async addAuctionNote(code: string, note: string) {
    return this.request<ApiRecord>(`/auctions/${encodeURIComponent(code)}/notes`, {
      method: "POST",
      body: JSON.stringify({ note }),
    });
  }

  async getLiveState(code: string) {
    return this.request<ApiRecord>(`/auctions/${code}/live-state`);
  }

  async getAuctionReadiness(code: string) {
    return this.request<ApiRecord>(`/auctions/${code}/readiness`);
  }

  async startNextSlot(code: string) {
    const idempotencyKey =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `next-slot-${code}-${Date.now()}`;
    return this.request<ApiRecord>(`/auctions/${code}/slots/next`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
    });
  }

  async closeSlot(code: string, slotId: number, reason: string) {
    return this.request<ApiRecord>(`/auctions/${code}/slots/${slotId}/close`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  /* ---------------- Auction Documents ---------------- */
  async getAuctionDocuments(code: string) {
    return this.request<ApiRecord>(`/admin/auctions/${encodeURIComponent(code)}/documents`);
  }

  async reviewAuctionDocument(
    code: string,
    id: number,
    data: { status: string; review_remarks?: string },
  ) {
    return this.request<ApiRecord>(
      `/admin/auctions/${encodeURIComponent(code)}/documents/${id}/review`,
      {
        method: "PUT",
        body: JSON.stringify(data),
      },
    );
  }

  async downloadAuctionDocument(code: string, id: number): Promise<Blob> {
    return this.requestBlob(
      `/auctions/${encodeURIComponent(code)}/documents/${id}/download`,
      "Document could not be downloaded",
    );
  }

  async approveAuction(
    code: string,
    data: { documents_verified: boolean; remarks?: string } = { documents_verified: true },
  ) {
    return this.request<ApiRecord>(`/auctions/${code}/approve`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async extendAuction(code: string, minutes: number, reason: string) {
    return this.request<ApiRecord>(`/auctions/${code}/extend`, {
      method: "POST",
      body: JSON.stringify({ minutes, reason }),
    });
  }

  async closeAuction(code: string, reason: string) {
    return this.request<ApiRecord>(`/auctions/${code}/close`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  async cancelAuction(code: string, reason: string) {
    return this.request<ApiRecord>(`/auctions/${code}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  async deleteAuction(code: string, reason: string) {
    return this.request<ApiRecord>(`/admin/auctions/${encodeURIComponent(code)}`, {
      method: "DELETE",
      body: JSON.stringify({ reason }),
    });
  }

  /* ---------------- Approvals Workflow ---------------- */
  async getApprovals(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiResponse<ApiRecord>>(`/approvals${query ? `?${query}` : ""}`);
  }

  async decideApproval(
    id: number,
    decision: "approved" | "rejected" | "escalated",
    comments?: string,
  ) {
    return this.request<ApiResponse<ApiRecord>>(`/approvals/${id}/decide`, {
      method: "POST",
      body: JSON.stringify({ decision, comments }),
    });
  }

  /* ---------------- Disputes ---------------- */
  async getDisputes(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiResponse<ApiRecord>>(`/disputes${query ? `?${query}` : ""}`);
  }

  async getDispute(code: string) {
    return this.request<ApiResponse<ApiRecord>>(`/disputes/${code}`);
  }

  async resolveDispute(
    code: string,
    resolution_summary: string,
    status: "resolved" | "closed" | "appealed",
  ) {
    return this.request<ApiResponse<ApiRecord>>(`/disputes/${code}/resolve`, {
      method: "POST",
      body: JSON.stringify({ resolution_summary, status }),
    });
  }

  async changeDisputeStatus(
    code: string,
    action: "acknowledge" | "approve" | "reject" | "close" | "reopen" | "override" | "revoke",
    data: { reason: string; status?: string },
  ) {
    return this.request<ApiResponse<ApiRecord>>(`/disputes/${encodeURIComponent(code)}/${action}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateDispute(code: string, data: Record<string, unknown>) {
    return this.request<ApiResponse<ApiRecord>>(`/disputes/${encodeURIComponent(code)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async createDispute(data: Record<string, unknown>) {
    return this.request<ApiResponse<ApiRecord>>("/disputes", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async getClaimAssignees() {
    return this.request<ApiResponse<Array<{ id: number; name: string; role: string }>>>(
      "/disputes/assignees",
    );
  }

  async assignDispute(code: string, assigned_investigator_id: number, reason: string) {
    return this.request<ApiResponse<ApiRecord>>(`/disputes/${encodeURIComponent(code)}/assign`, {
      method: "POST",
      body: JSON.stringify({ assigned_investigator_id, reason }),
    });
  }

  async requestClaimFinancialAction(code: string, data: Record<string, unknown>) {
    return this.request<ApiResponse<ApiRecord>>(
      `/disputes/${encodeURIComponent(code)}/financial-action`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  async decideDisputeFinancialAction(
    code: string,
    decision: "approved" | "rejected",
    reason: string,
  ) {
    return this.request<ApiResponse<ApiRecord>>(
      `/disputes/${encodeURIComponent(code)}/financial-action/decision`,
      {
        method: "POST",
        body: JSON.stringify({ decision, reason }),
      },
    );
  }

  /* ---------------- Risk & Fraud Detection ---------------- */
  async getRiskFlags(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiResponse<ApiRecord>>(`/risk/flags${query ? `?${query}` : ""}`);
  }

  async resolveRiskFlag(
    code: string,
    status: "resolved" | "false_positive" | "restricted",
    notes?: string,
  ) {
    return this.request<ApiResponse<ApiRecord>>(`/risk/flags/${code}/resolve`, {
      method: "POST",
      body: JSON.stringify({ status, notes }),
    });
  }

  /* ---------------- Auction Lifecycle ---------------- */
  async createAuction(data: ApiRecord) {
    return this.request<ApiRecord>("/auctions", { method: "POST", body: JSON.stringify(data) });
  }

  async updateAuction(code: string, data: ApiRecord) {
    return this.request<ApiRecord>(`/auctions/${code}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async uploadAuctionPhoto(code: string, file: File) {
    const body = new FormData();
    body.append("file", file);
    return this.request<ApiRecord>("/admin/auctions/" + encodeURIComponent(code) + "/photos", {
      method: "POST",
      body,
    });
  }

  async archiveAuction(code: string, reason: string) {
    return this.request<ApiRecord>(`/admin/auctions/${encodeURIComponent(code)}`, {
      method: "DELETE",
      body: JSON.stringify({ reason }),
    });
  }

  async submitAuction(code: string) {
    return this.request<ApiRecord>(`/auctions/${code}/submit`, { method: "POST" });
  }

  async publishAuction(code: string, channels?: string[]) {
    return this.request<ApiRecord>(`/auctions/${code}/publish`, {
      method: "POST",
      body: JSON.stringify({ channels }),
    });
  }

  async goLive(code: string) {
    return this.request<ApiRecord>(`/auctions/${code}/go-live`, { method: "POST" });
  }

  async sendBackAuction(code: string, comment: string) {
    return this.request<ApiRecord>(`/auctions/${code}/send-back`, {
      method: "POST",
      body: JSON.stringify({ comment }),
    });
  }

  async rejectAuction(code: string, comment: string) {
    return this.request<ApiRecord>(`/auctions/${code}/reject`, {
      method: "POST",
      body: JSON.stringify({ comment }),
    });
  }

  /* ---------------- Lots ---------------- */
  async getLots(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/lots`);
  }

  async createLot(auctionCode: string, data: ApiRecord) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/lots`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateLot(auctionCode: string, lotId: string, data: ApiRecord) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/lots/${lotId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteLot(auctionCode: string, lotId: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/lots/${lotId}`, { method: "DELETE" });
  }

  /* ---------------- Bids ---------------- */
  async getBids(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/bids`);
  }

  /* ---------------- Awards ---------------- */
  async getAwards(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/awards`);
  }

  async getAuctionResult(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/result`);
  }

  async getAuctionSettlement(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/settlement`);
  }

  async startRefund(
    ledgerId: number,
    data: { refund_method: string; amount?: number; notes?: string } = { refund_method: "MANUAL" },
  ) {
    return this.request<ApiRecord>(`/settlement/ledger/${ledgerId}/refund/start`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async completeRefund(ledgerId: number, reference: string) {
    return this.request<ApiRecord>(`/settlement/ledger/${ledgerId}/refund/complete`, {
      method: "POST",
      body: JSON.stringify({ reference }),
    });
  }

  async applyLossAdjustment(ledgerId: number, amount: number, reason: string, policy: string) {
    return this.request<ApiRecord>(`/settlement/ledger/${ledgerId}/loss-adjustment`, {
      method: "POST",
      body: JSON.stringify({ amount, reason, policy }),
    });
  }

  async issueAward(auctionCode: string, data?: ApiRecord) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/awards`, {
      method: "POST",
      body: JSON.stringify(data ?? {}),
    });
  }

  async defaultWinner(awardId: number, reason: string, forfeit_emd = false) {
    return this.request<ApiRecord>(`/awards/${awardId}/default`, {
      method: "POST",
      body: JSON.stringify({ reason, forfeit_emd }),
    });
  }

  async adminAcceptAward(awardId: number) {
    return this.request<ApiRecord>(`/awards/${awardId}/admin-accept`, { method: "POST" });
  }

  async releaseFallbackEmd(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/settlement/release-fallback`, {
      method: "POST",
    });
  }

  async completeSettlement(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/settlement/complete`, {
      method: "POST",
    });
  }

  async declineAward(awardId: number, reason: string) {
    return this.request<ApiRecord>(`/awards/${awardId}/decline`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  async acceptFallback(offerId: number) {
    return this.request<ApiRecord>(`/fallback-offers/${offerId}/accept`, { method: "POST" });
  }

  /* ---------------- Orders & Fulfilment ---------------- */
  async getOrder(code: string) {
    return this.request<ApiRecord>(`/orders/${code}`);
  }

  async createOrder(data: ApiRecord) {
    return this.request<ApiRecord>("/orders", { method: "POST", body: JSON.stringify(data) });
  }

  /* ---------------- Wallet & EMD ---------------- */
  async getEmdList(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/admin/emd${query ? `?${query}` : ""}`);
  }

  async releaseEmd(id: number) {
    return this.request<ApiRecord>(`/admin/emd/${id}/release`, { method: "POST" });
  }

  async forfeitEmd(id: number, reason: string) {
    return this.request<ApiRecord>(`/emd/${id}/forfeit`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  /* ---------------- Inspections & Gate Passes ---------------- */
  async getInspections(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/inspections`);
  }

  /* ---------------- Clarifications & Addenda ---------------- */
  async getClarifications(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/clarifications`);
  }

  async answerClarification(auctionCode: string, id: number, answer: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/clarifications/${id}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer }),
    });
  }

  async publishAddendum(auctionCode: string, data: ApiRecord) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/addenda`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  /* ---------------- RFx ---------------- */
  async getRfx(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/rfx`);
  }

  async createRfx(auctionCode: string, data: ApiRecord) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/rfx`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async evaluateRfxResponse(auctionCode: string, responseId: number, data: ApiRecord) {
    return this.request<ApiRecord>(
      `/auctions/${auctionCode}/rfx/responses/${responseId}/evaluate`,
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    );
  }

  /* ---------------- Dispute Evidence ---------------- */
  async uploadDisputeEvidence(code: string, title: string, file: File) {
    const formData = new FormData();
    formData.append("title", title);
    formData.append("file", file);

    const url = `${API_BASE_URL}/disputes/${code}/evidence`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) headers["Authorization"] = `Bearer ${this.token}`;

    const res = await fetch(url, { method: "POST", headers, body: formData });
    if (res.status === 401) {
      this.handleUnauthorized();
      throw new ApiUnauthorizedError();
    }
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || "Evidence upload failed");
    return json;
  }

  async addDisputeMessage(code: string, message: string) {
    return this.request<ApiRecord>(`/disputes/${code}/messages`, {
      method: "POST",
      body: JSON.stringify({ message }),
    });
  }

  /* ---------------- Pincode Lookup ---------------- */
  async lookupPincode(pincode: string) {
    return this.request<{
      pincode: string;
      city: string;
      state: string;
      country: string;
      post_offices: Array<{ name: string; type: string; delivery: string }>;
    }>(`/pincode/${pincode}`);
  }

  /* ---------------- Categories & Platform Config ---------------- */
  async getCategories() {
    return this.request<ApiRecord>("/categories");
  }
  async createCategory(data: Record<string, unknown>) {
    return this.request<ApiRecord>("/categories", { method: "POST", body: JSON.stringify(data) });
  }
  async updateCategory(id: number | string, data: Record<string, unknown>) {
    return this.request<ApiRecord>(`/categories/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }
  async deleteCategory(id: number | string) {
    return this.request<ApiRecord>(`/categories/${id}`, { method: "DELETE" });
  }

  async getPlatformConfig() {
    return this.request<ApiRecord>("/platform-config");
  }

  async updatePlatformConfig(data: Record<string, unknown>) {
    return this.request<ApiRecord>("/platform-config", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async getRegistrationPromotions() {
    return this.request<ApiRecord>("/admin/registration-promotions");
  }

  async createRegistrationPromotion(data: Record<string, unknown>) {
    return this.request<ApiRecord>("/admin/registration-promotions", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateRegistrationPromotion(id: number, data: Record<string, unknown>) {
    return this.request<ApiRecord>(`/admin/registration-promotions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteRegistrationPromotion(id: number) {
    return this.request<ApiRecord>(`/admin/registration-promotions/${id}`, { method: "DELETE" });
  }

  async updateAuctionConfiguration(code: string, data: Record<string, unknown>) {
    return this.request<ApiRecord>(`/auctions/${encodeURIComponent(code)}/configuration`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  /* ---------------- Auction Templates ---------------- */
  async getAuctionTemplates(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/auction-templates${query ? `?${query}` : ""}`);
  }

  async getAuctionTemplate(id: number | string) {
    return this.request<ApiRecord>(`/auction-templates/${id}`);
  }

  async createAuctionTemplate(data: ApiRecord) {
    return this.request<ApiRecord>("/auction-templates", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateAuctionTemplate(id: number | string, data: ApiRecord) {
    return this.request<ApiRecord>(`/auction-templates/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async activateAuctionTemplate(id: number | string) {
    return this.request<ApiRecord>(`/auction-templates/${id}/activate`, { method: "POST" });
  }

  async deactivateAuctionTemplate(id: number | string) {
    return this.request<ApiRecord>(`/auction-templates/${id}/deactivate`, { method: "POST" });
  }

  async createTemplateVersion(
    id: number | string,
    data: { version: string; schema_definition?: ApiRecord; instructions?: string },
  ) {
    return this.request<ApiRecord>(`/auction-templates/${id}/new-version`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  getTemplateDownloadUrl(id: number | string): string {
    return `${API_BASE_URL}/auction-templates/${id}/download`;
  }

  async getAuctionTemplateReview(auctionCode: string) {
    return this.request<ApiRecord>(`/auctions/${auctionCode}/template-review`);
  }

  async getAuctionParsedItems(auctionCode: string, params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(
      `/auctions/${auctionCode}/parsed-items${query ? `?${query}` : ""}`,
    );
  }

  async downloadSourceFile(auctionCode: string, uploadId: number | string): Promise<Blob> {
    const res = await fetch(
      `${API_BASE_URL}/auctions/${auctionCode}/template-upload/${uploadId}/download`,
      {
        headers: {
          Accept: "application/octet-stream",
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
      },
    );
    if (!res.ok) throw new Error("Source file download failed");
    return res.blob();
  }

  /* ---------------- Admin: Terms & Conditions ---------------- */
  async getTermsConditions(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/admin/terms-conditions${query ? `?${query}` : ""}`);
  }
  async getTermsCondition(id: number) {
    return this.request<ApiRecord>(`/admin/terms-conditions/${id}`);
  }
  async createTermsCondition(data: ApiRecord) {
    return this.request<ApiRecord>("/admin/terms-conditions", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }
  async updateTermsCondition(id: number, data: ApiRecord) {
    return this.request<ApiRecord>(`/admin/terms-conditions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }
  async deleteTermsCondition(id: number) {
    return this.request<ApiRecord>(`/admin/terms-conditions/${id}`, { method: "DELETE" });
  }

  /* ---------------- Admin: Finance, Fulfilments, Users, Reports ---------------- */
  async getFinanceSummary() {
    return this.request<ApiRecord>("/admin/finance/summary");
  }

  async getFulfilments(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/admin/fulfilments${query ? `?${query}` : ""}`);
  }

  async getOrgUsers(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/admin/organisation/users${query ? `?${query}` : ""}`);
  }

  async createOrgUser(data: ApiRecord) {
    return this.request<ApiRecord>("/admin/organisation/users", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async updateOrgUser(id: number, data: ApiRecord) {
    return this.request<ApiRecord>(`/admin/organisation/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async deleteOrgUser(id: number, email: string) {
    return this.request<ApiRecord>(`/admin/organisation/users/${id}`, {
      method: "DELETE",
      body: JSON.stringify({
        confirmation: `DELETE ${email}`,
      }),
    });
  }

  async getReportsSummary() {
    return this.request<ApiRecord>("/admin/reports/summary");
  }

  /* ---------------- Vendor Invitations ---------------- */
  async inviteVendor(data: {
    email?: string;
    phone?: string;
    company_name?: string;
    auction_code?: string;
    message?: string;
  }) {
    return this.request<ApiRecord>("/vendors/invitations", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  /* ---------------- Tokens ---------------- */
  async getTokens() {
    return this.request<ApiRecord>("/tokens");
  }

  async createToken(data: ApiRecord) {
    return this.request<ApiRecord>("/tokens", { method: "POST", body: JSON.stringify(data) });
  }

  async revokeToken(code: string) {
    return this.request<ApiRecord>(`/tokens/${code}/revoke`, { method: "POST" });
  }

  /* ---------------- Notifications ---------------- */
  async getNotifications(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/admin/notifications${query ? `?${query}` : ""}`);
  }

  async markNotificationRead(id: number) {
    return this.request<ApiRecord>(`/admin/notifications/${id}/read`, { method: "POST" });
  }

  async markAllNotificationsRead() {
    return this.request<ApiRecord>("/admin/notifications/read-all", { method: "POST" });
  }

  /* ---------------- Reports & SOC2 Audit Trail ---------------- */
  async getDashboardReports<T = ApiRecord>() {
    return this.request<T>("/reports/dashboard");
  }

  async getReportAuctions(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/reports/auctions${query ? `?${query}` : ""}`);
  }

  async getH1Report(auctionCode: string) {
    return this.request<ApiRecord>(`/reports/auctions/${auctionCode}/h1`);
  }

  async getAllBidsReport(auctionCode: string) {
    return this.request<ApiRecord>(`/reports/auctions/${auctionCode}/all-bids`);
  }

  async getAllBiddersReport(auctionCode: string) {
    return this.request<ApiRecord>(`/reports/auctions/${auctionCode}/all-bidders`);
  }

  async getAuditLogs(params: Record<string, unknown> = {}) {
    const query = toQueryString(params);
    return this.request<ApiRecord>(`/audit-logs${query ? `?${query}` : ""}`);
  }
}

export const adminApi = new ScrapifyAdminApiClient();
