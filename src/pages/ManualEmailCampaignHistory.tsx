import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle2, Clock, Download, History, Loader2, Mail, RefreshCw, RotateCcw, Search, Upload, Users, XCircle } from "lucide-react";
import { API_CONFIG } from "@/config/api";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type ManualEmailCampaign = {
  _id: string;
  subject: string;
  createdAt: string;
  recipientCount: number;
  successCount: number;
  failedCount: number;
  pendingCount?: number;
  recipients: string[];
  recipientStatuses?: Array<{ email: string; status: "sent" | "failed" | "pending" | "sending" | "retrying"; error?: string }>;
  errors: string[];
  isHtml: boolean;
  resumable: boolean;
  campaignStatus?: "completed" | "queued" | "running" | "paused" | "rate_limited";
  nextAttemptAt?: string | null;
};

const escapeCsvValue = (value: string) => `"${value.replace(/"/g, '""')}"`;

const downloadFailedRecipientsCsv = (
  campaign: ManualEmailCampaign,
  failedRecipients: Array<{ email: string; error: string }>
) => {
  const rows = [
    ["email", "error"],
    ...failedRecipients.map(({ email, error }) => [email, error]),
  ];
  const csv = rows.map(row => row.map(escapeCsvValue).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `failed-recipients-${campaign._id}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

export default function ManualEmailCampaignHistory() {
  const { token, logout } = useAuth();
  const navigate = useNavigate();
  const [campaigns, setCampaigns] = useState<ManualEmailCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "failed" | "pending" | "successful">("all");
  const [resumingCampaignId, setResumingCampaignId] = useState<string | null>(null);
  const [resumeError, setResumeError] = useState("");
  const [resumeErrorCampaignId, setResumeErrorCampaignId] = useState<string | null>(null);

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_HISTORY, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.status === 401) {
        logout();
        navigate("/login");
        return;
      }

      const result = await response.json();
      if (!response.ok || !result.success || !Array.isArray(result.data)) {
        throw new Error(result.error || `Could not load campaign history (${response.status}).`);
      }
      setCampaigns(result.data);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load campaign history.");
    } finally {
      setLoading(false);
    }
  }, [token, logout, navigate]);

  useEffect(() => {
    loadCampaigns();
  }, [loadCampaigns]);

  const handleResumeCampaign = async (campaign: ManualEmailCampaign) => {
    setResumingCampaignId(campaign._id);
    setResumeError("");
    setResumeErrorCampaignId(campaign._id);
    try {
      const response = await fetch(
        `${API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_HISTORY}/${encodeURIComponent(campaign._id)}/resume`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (response.status === 401) {
        logout();
        navigate("/login");
        return;
      }

      const result = await response.json();
      if (!response.ok || !result.success || !result.data) {
        throw new Error(result.error || `Could not resume campaign (${response.status}).`);
      }

      navigate("/bulk-email-upload", { state: { resumeCampaign: result.data } });
    } catch (requestError) {
      setResumeError(requestError instanceof Error ? requestError.message : "Could not load campaign for resume.");
    } finally {
      setResumingCampaignId(null);
    }
  };

  const totals = campaigns.reduce((summary, campaign) => ({
    recipients: summary.recipients + campaign.recipientCount,
    delivered: summary.delivered + campaign.successCount,
    failed: summary.failed + campaign.failedCount,
    pending: summary.pending + (campaign.pendingCount || 0),
  }), { recipients: 0, delivered: 0, failed: 0, pending: 0 });

  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredCampaigns = campaigns.filter((campaign) => {
    const matchesSearch = !normalizedSearch
      || campaign.subject.toLowerCase().includes(normalizedSearch)
      || campaign.recipients.some((recipient) => recipient.toLowerCase().includes(normalizedSearch));
    const matchesStatus = statusFilter === "all"
      || (statusFilter === "failed" && campaign.failedCount > 0)
      || (statusFilter === "pending" && (campaign.pendingCount || 0) > 0)
      || (statusFilter === "successful" && campaign.failedCount === 0 && (campaign.pendingCount || 0) === 0);
    return matchesSearch && matchesStatus;
  });

  const statCards = [
    { label: "Campaigns", value: campaigns.length, icon: Mail, color: "text-blue-700 bg-blue-50" },
    { label: "Recipients", value: totals.recipients, icon: Users, color: "text-indigo-700 bg-indigo-50" },
    { label: "Delivered", value: totals.delivered, icon: CheckCircle2, color: "text-green-700 bg-green-50" },
    { label: "Failed", value: totals.failed, icon: XCircle, color: "text-red-700 bg-red-50" },
    { label: "Pending", value: totals.pending, icon: Clock, color: "text-amber-700 bg-amber-50" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-100 bg-white p-5 shadow-sm sm:p-6">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary">
            <History className="h-4 w-4" />
            Send now
          </div>
          <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Manual Campaign History</h1>
          <p className="mt-1 text-sm text-gray-500">Review delivery results for your latest manual email campaigns.</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={loadCampaigns} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button asChild>
            <Link to="/bulk-email-upload">
              <Upload className="mr-2 h-4 w-4" />
              Send campaign
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {statCards.map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="border-0 shadow-sm ring-1 ring-gray-100">
            <CardContent className="flex items-center gap-3 p-4 sm:p-5">
              <div className={`rounded-lg p-2.5 ${color}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-gray-500">{label}</p>
                <p className="text-xl font-bold text-gray-900">{value.toLocaleString()}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="border-0 shadow-sm ring-1 ring-gray-100">
        <CardHeader className="gap-4 border-b border-gray-100 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-lg">Campaigns</CardTitle>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search subject or recipient"
                aria-label="Search campaigns by subject or recipient"
                className="pl-9"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
              aria-label="Filter campaigns by delivery status"
              className="h-10 rounded-md border border-input bg-background px-3 text-sm text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">All campaigns</option>
              <option value="failed">With failures</option>
              <option value="pending">With pending recipients</option>
              <option value="successful">No failures</option>
            </select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {error && (
            <div role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {error}
            </div>
          )}
          {loading ? (
            <p className="p-8 text-center text-sm text-gray-500">Loading campaign history…</p>
          ) : campaigns.length === 0 ? (
            <div className="p-10 text-center">
              <History className="mx-auto mb-3 h-8 w-8 text-gray-300" />
              <p className="font-medium text-gray-700">No manual campaigns yet</p>
              <p className="mt-1 text-sm text-gray-500">Campaigns you send will appear here.</p>
            </div>
          ) : filteredCampaigns.length === 0 ? (
            <p className="p-8 text-center text-sm text-gray-500">No campaigns match these filters.</p>
          ) : (
            <div className="divide-y divide-gray-100">
              {filteredCampaigns.map((campaign) => {
                const successRate = campaign.recipientCount > 0
                  ? (campaign.successCount / campaign.recipientCount) * 100
                  : 0;
                const hasFailures = campaign.failedCount > 0;
                const parsedErrors = campaign.errors.map((campaignError) => {
                  const separator = campaignError.indexOf(": ");
                  return separator === -1
                    ? { recipient: "", message: campaignError }
                    : {
                        recipient: campaignError.slice(0, separator),
                        message: campaignError.slice(separator + 2),
                      };
                });
                const failedRecipients = new Set(
                  parsedErrors.map((campaignError) => campaignError.recipient.toLowerCase()).filter(Boolean)
                );
                const recipientStatuses = new Map(
                  (campaign.recipientStatuses || []).map(result => [result.email.toLowerCase(), result])
                );
                const failedRecipientRows = campaign.recipients
                  .filter(recipient => (
                    recipientStatuses.get(recipient.toLowerCase())?.status === "failed"
                    || failedRecipients.has(recipient.toLowerCase())
                  ))
                  .map(email => ({
                    email,
                    error: recipientStatuses.get(email.toLowerCase())?.error
                      || parsedErrors.find(
                        campaignError => campaignError.recipient.toLowerCase() === email.toLowerCase()
                      )?.message
                      || "",
                  }));
                const hasPending = (campaign.pendingCount || 0) > 0;
                const resumableRecipientCount = campaign.failedCount + (campaign.pendingCount || 0);
                const isActive = ["queued", "running", "rate_limited"].includes(campaign.campaignStatus || "");
                const campaignLabel = campaign.campaignStatus === "rate_limited"
                  ? "Rate limited"
                  : isActive
                    ? "Sending"
                    : campaign.campaignStatus === "paused"
                      ? "Paused"
                      : hasPending
                        ? "Pending"
                        : hasFailures
                          ? "Issues"
                          : "Sent";
                return (
                  <article key={campaign._id} className="p-4 sm:p-5">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="break-words font-semibold text-gray-900">
                            {campaign.subject || "(No subject)"}
                          </h2>
                          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                            campaign.campaignStatus === "rate_limited" || campaign.campaignStatus === "paused" || hasPending
                              ? "bg-amber-50 text-amber-700"
                              : isActive
                                ? "bg-blue-50 text-blue-700"
                              : hasFailures
                                ? "bg-red-50 text-red-700"
                                : "bg-green-50 text-green-700"
                          }`}>
                            {campaignLabel}
                          </span>
                          {isActive && (
                            <Button asChild type="button" size="sm" variant="outline">
                              <Link to="/bulk-email-upload">View progress</Link>
                            </Button>
                          )}
                          {resumableRecipientCount > 0 && !isActive && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleResumeCampaign(campaign)}
                              disabled={resumingCampaignId !== null}
                            >
                              {resumingCampaignId === campaign._id
                                ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                : <RotateCcw className="mr-2 h-4 w-4" />}
                              {campaign.resumable
                                ? `Resume ${resumableRecipientCount} failed/pending`
                                : `Retry ${resumableRecipientCount} failed/pending`}
                            </Button>
                          )}
                          {failedRecipientRows.length > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => downloadFailedRecipientsCsv(campaign, failedRecipientRows)}
                            >
                              <Download className="mr-2 h-4 w-4" />
                              Download {failedRecipientRows.length} failed as CSV
                            </Button>
                          )}
                        </div>
                        {!campaign.resumable && resumableRecipientCount > 0 && (
                          <p className="mt-2 text-xs text-amber-700">
                            Original email content was not saved. Retry opens Send now with only this campaign’s failed and pending recipients; enter the message again before sending.
                          </p>
                        )}
                        {campaign.campaignStatus === "rate_limited" && campaign.nextAttemptAt && (
                          <p className="mt-2 text-xs text-amber-700">
                            The backend will retry after {new Date(campaign.nextAttemptAt).toLocaleString()}.
                          </p>
                        )}
                        {resumeError && resumeErrorCampaignId === campaign._id && (
                          <p role="alert" className="mt-2 text-xs text-red-700">{resumeError}</p>
                        )}
                        <p className="mt-1 text-xs text-gray-500">
                          {new Date(campaign.createdAt).toLocaleString()} · {campaign.isHtml ? "HTML" : "Plain text"}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4 lg:w-[30rem]">
                        <div>
                          <p className="text-xs text-gray-500">Recipients</p>
                          <p className="font-semibold text-gray-900">{campaign.recipientCount.toLocaleString()}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500">Delivered</p>
                          <p className="font-semibold text-green-700">{campaign.successCount.toLocaleString()}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500">Failed</p>
                          <p className={`font-semibold ${hasFailures ? "text-red-700" : "text-gray-700"}`}>
                            {campaign.failedCount.toLocaleString()}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500">Pending</p>
                          <p className={`font-semibold ${hasPending ? "text-amber-700" : "text-gray-700"}`}>
                            {(campaign.pendingCount || 0).toLocaleString()}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className="mb-1 flex justify-between text-xs text-gray-500">
                        <span>Delivery rate</span>
                        <span>{Math.round(successRate)}%</span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`Delivery rate ${Math.round(successRate)} percent`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(successRate)}
                        className="h-1.5 overflow-hidden rounded-full bg-gray-100"
                      >
                        <div className="h-full rounded-full bg-green-500" style={{ width: `${successRate}%` }} />
                      </div>
                    </div>

                    <details className="mt-4">
                      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm font-semibold text-gray-800 hover:bg-slate-50">
                        <span>Delivery details</span>
                        <span className="flex items-center gap-3 text-xs font-medium text-gray-500">
                          <span>{campaign.recipients.length} recipients</span>
                          <span className={campaign.errors.length ? "text-red-600" : "text-green-700"}>
                            {campaign.errors.length} errors
                          </span>
                        </span>
                      </summary>
                      <div className="mt-3 space-y-4">
                        <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                          <div className="flex items-center justify-between border-b border-gray-100 bg-slate-50 px-4 py-3">
                            <h3 className="font-semibold text-gray-800">Recipients</h3>
                            <span className="text-xs text-gray-500">{campaign.recipients.length} total</span>
                          </div>
                          <div className="max-h-64 overflow-auto">
                            <table className="w-full text-left text-sm">
                              <thead className="sticky top-0 bg-white text-xs uppercase tracking-wide text-gray-500 shadow-sm">
                                <tr>
                                  <th scope="col" className="px-4 py-2.5 font-semibold">Email</th>
                                  <th scope="col" className="w-28 px-4 py-2.5 text-right font-semibold">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-100">
                                {campaign.recipients.map((recipient, index) => {
                                  const recipientStatus = recipientStatuses.get(recipient.toLowerCase())?.status
                                    || (failedRecipients.has(recipient.toLowerCase()) ? "failed" : "sent");
                                  const statusStyle = recipientStatus === "pending"
                                    ? "bg-amber-50 text-amber-700"
                                    : recipientStatus === "failed"
                                      ? "bg-red-50 text-red-700"
                                      : "bg-green-50 text-green-700";
                                  return (
                                    <tr key={`${campaign._id}-recipient-${index}`} className="hover:bg-slate-50">
                                      <td className="break-all px-4 py-2.5 text-gray-700">{recipient}</td>
                                      <td className="px-4 py-2.5 text-right">
                                        <span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${
                                          statusStyle
                                        }`}>
                                          {recipientStatus === "pending" ? "Pending" : recipientStatus === "failed" ? "Failed" : "Sent"}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </section>

                        {parsedErrors.length > 0 && (
                          <section className="overflow-hidden rounded-lg border border-red-200 bg-white">
                            <div className="flex items-center justify-between border-b border-red-100 bg-red-50 px-4 py-3">
                              <h3 className="font-semibold text-red-800">Delivery errors</h3>
                              <span className="text-xs font-medium text-red-700">{parsedErrors.length} total</span>
                            </div>
                            <div className="max-h-64 divide-y divide-red-50 overflow-y-auto">
                              {parsedErrors.map((campaignError, index) => (
                                <div
                                  key={`${campaign._id}-error-${index}`}
                                  className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(12rem,0.8fr)_2fr] sm:gap-4"
                                >
                                  <p className="break-all text-sm font-medium text-gray-800">
                                    {campaignError.recipient || "Recipient"}
                                  </p>
                                  <p className="break-words text-sm text-red-700">{campaignError.message}</p>
                                </div>
                              ))}
                            </div>
                          </section>
                        )}
                      </div>
                    </details>
                  </article>
                );
              })}
            </div>
          )}
          {!loading && campaigns.length > 0 && (
            <p className="border-t border-gray-100 px-5 py-3 text-xs text-gray-500">
              Showing {filteredCampaigns.length} of {campaigns.length} recent campaigns.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
