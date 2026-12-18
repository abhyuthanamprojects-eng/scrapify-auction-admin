import { useEffect, useState } from "react";
import { adminApi } from "./api-client";

export interface AuctionEvent {
  id: string;
  name: string;
  kind: string;
  template: string;
  customerName: string;
  category: string;
  direction: "Forward" | "Reverse";
  status: string;
  currentPrice: number;
  participants: Array<{ name: string }>;
  bidCount: number;
  risk: "low" | "medium" | "high";
  startAt: string;
  endAt: string;
  createdAt: string;
  owner: string;
  value: number;
}

function responseRows(payload: any): any[] {
  const candidates = [
    payload,
    payload?.data,
    payload?.data?.data,
    payload?.data?.items,
    payload?.data?.auctions,
    payload?.items,
    payload?.auctions,
    payload?.results,
  ];
  return candidates.find(Array.isArray) ?? [];
}

function labelValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return String(record.name ?? record.title ?? record.label ?? "");
  }
  return "";
}

export function useAuctionEventsState() {
  const [events, setEvents] = useState<AuctionEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await adminApi.getAuctions({ per_page: 100 });
      const auctions = responseRows(response);
      const mapped = auctions.map((a: any) => ({
        id: a.code ?? String(a.id ?? ""),
        name: a.title ?? "Untitled auction",
        kind: labelValue(a.kind) || String(a.lot_type ?? ""),
        template: labelValue(a.template) || String(a.template_name ?? ""),
        customerName:
          a.customer?.company_name ??
          a.organization?.name ??
          a.company ??
          a.company_name ??
          "",
        category: labelValue(a.category) || String(a.category_name ?? ""),
        direction: normalizeDirection(a.direction),
        status: normalizeStatus(a.status),
        currentPrice: a.current_highest_inr || a.reserve_price_inr || 0,
        participants: Array.from(
          { length: Number(a.bidders ?? a.bidders_count ?? 0) },
          (_, index) => ({ name: `Bidder ${index + 1}` }),
        ),
        bidCount: a.bids_count || 0,
        risk: calculateRisk(a),
        startAt: a.published_at ?? a.schedule_start ?? a.created_at ?? "",
        endAt: a.schedule_end ?? a.closed_at ?? "",
        createdAt: a.created_at ?? "",
        owner: a.owner?.name ?? a.owner_name ?? a.submitted_by_name ?? "",
        value: a.final_price_inr || a.current_highest_inr || a.reserve_price_inr || 0,
      }));
      setEvents(mapped);
    } catch (cause) {
      console.error("Failed to fetch auction events:", cause);
      setEvents([]);
      setError(cause instanceof Error ? cause.message : "Failed to load auction events.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refetch();
  }, []);

  return { events, loading, error, refetch };
}

export function useAuctionEvents(): AuctionEvent[] {
  return useAuctionEventsState().events;
}

function normalizeDirection(direction: unknown): "Forward" | "Reverse" {
  return String(direction ?? "").toLowerCase() === "reverse" ? "Reverse" : "Forward";
}

function normalizeStatus(status: unknown): string {
  const value = String(status ?? "").toLowerCase();
  const labels: Record<string, string> = {
    pending_approval: "Pending Approval",
    sent_back: "Sent Back",
    approved: "Approved",
    published: "Scheduled",
    scheduled: "Scheduled",
    live: "Live", expired: "Expired", needs_action: "Needs Action",
    closed: "Closed",
    cancelled: "Cancelled",
    draft: "Draft",
  };
  return labels[value] ?? value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function calculateRisk(auction: any): "low" | "medium" | "high" {
  if (!auction.bids_count || auction.bids_count < 2) return "high";
  if (auction.current_price < auction.reserve_price * 0.8) return "high";
  if (auction.current_price < auction.reserve_price * 0.95) return "medium";
  return "low";
}
