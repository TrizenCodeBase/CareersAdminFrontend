import { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { API_CONFIG } from "@/config/api";
import EmailAutomation from "./EmailAutomation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Mail,
  Upload,
  Download,
  FileText,
  Image as ImageIcon,
  History,
  Clock,
  Users,
  CheckCircle,
  XCircle,
  RotateCcw,
  Save,
  Eye,
  Pencil,
  Trash2,
  Pause,
  Check,
  Loader2,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import * as XLSX from "xlsx";

type UploadRow = {
  email: string;
};

type RecipientStatus = "pending" | "sending" | "retrying" | "sent" | "failed";

type RecipientProgress = {
  email: string;
  status: RecipientStatus;
  error?: string;
};

type EmailAttachment = {
  filename: string;
  content: string;
  contentType: string;
  cid?: string;
};

type EmailCampaignTemplate = {
  _id: string;
  subject: string;
  message: string;
  isHtml: boolean;
  attachments: EmailAttachment[];
};

type EmailHistory = {
  id: string;
  timestamp: string;
  subject: string;
  recipientCount: number;
  successCount: number;
  failedCount: number;
  pendingCount: number;
  recipients: string[];
  recipientStatuses: RecipientProgress[];
  errors: string[];
  isHtml: boolean;
};

type PersistedEmailHistory = Omit<EmailHistory, "id" | "timestamp" | "pendingCount" | "recipientStatuses"> & {
  _id: string;
  createdAt: string;
  pendingCount?: number;
  recipientStatuses?: RecipientProgress[];
};

const toEmailHistory = (entry: PersistedEmailHistory): EmailHistory => ({
  id: entry._id,
  timestamp: entry.createdAt,
  subject: entry.subject,
  recipientCount: entry.recipientCount,
  successCount: entry.successCount,
  failedCount: entry.failedCount,
  pendingCount: entry.pendingCount || 0,
  recipients: entry.recipients,
  recipientStatuses: entry.recipientStatuses || [],
  errors: entry.errors,
  isHtml: entry.isHtml,
});

type ActiveCampaign = {
  id: string;
  historyId?: string;
  subject: string;
  message: string;
  isHtml: boolean;
  recipients: UploadRow[];
  attachments: EmailAttachment[];
  progress: RecipientProgress[];
  campaignStatus?: "completed" | "queued" | "running" | "paused" | "rate_limited";
  campaignError?: string;
  nextAttemptAt?: string | null;
};

type ResumeCampaign = ActiveCampaign & {
  requiresComposition?: boolean;
};

const normalizeCampaignProgressForHistory = (progress: RecipientProgress[]): RecipientProgress[] =>
  progress.map((recipient) => (
    recipient.status === "sending" || recipient.status === "retrying"
      ? {
          email: recipient.email,
          status: "pending",
          error: recipient.error || "Delivery was not confirmed before the campaign paused.",
        }
      : recipient
  ));

const DEFAULT_EMAIL_BODY = `Hello,

We wanted to share an update with you. Please find the details below.

- Bullet point 1
- Bullet point 2
- Bullet point 3

Thanks,
Extrahand Team`;

export default function BulkEmailUpload() {
  const { token, isAuthenticated, isAdmin, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') === 'automation' ? 'automation' : 'send';
  const workspaceTabs = (
    <div role="tablist" aria-label="Bulk email options" className="flex gap-2 rounded-xl border bg-white p-2 shadow-sm">
      <Button
        type="button"
        role="tab"
        aria-selected={activeTab === 'send'}
        variant={activeTab === 'send' ? 'default' : 'outline'}
        onClick={() => setSearchParams({})}
      >
        <Mail className="mr-2 h-4 w-4" /> Send now
      </Button>
      <Button
        type="button"
        role="tab"
        aria-selected={activeTab === 'automation'}
        variant={activeTab === 'automation' ? 'default' : 'outline'}
        onClick={() => setSearchParams({ tab: 'automation' })}
      >
        <Clock className="mr-2 h-4 w-4" /> Automate
      </Button>
    </div>
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [sending, setSending] = useState(false);
  const [pauseRequested, setPauseRequested] = useState(false);
  const [pauseNotice, setPauseNotice] = useState("");
  const [sendSummary, setSendSummary] = useState<{
    success: number;
    failed: number;
    pending: number;
    errors: string[];
  } | null>(null);
  const [activeCampaign, setActiveCampaign] = useState<ActiveCampaign | null>(null);
  const [requiresCampaignComposition, setRequiresCampaignComposition] = useState(false);
  const [backendCampaignActive, setBackendCampaignActive] = useState(false);
  const sendingLock = useRef(false);
  const campaignRef = useRef<ActiveCampaign | null>(null);
  const [emailHistory, setEmailHistory] = useState<EmailHistory[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [campaignTemplates, setCampaignTemplates] = useState<EmailCampaignTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [templateAttachments, setTemplateAttachments] = useState<EmailAttachment[]>([]);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [templateMessage, setTemplateMessage] = useState("");
  const [previewTemplate, setPreviewTemplate] = useState<EmailCampaignTemplate | null>(null);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [recipientPagination, setRecipientPagination] = useState<Record<string, number>>({});
  const [errorPagination, setErrorPagination] = useState<Record<string, number>>({});

  const RECIPIENTS_PER_PAGE = 20;
  const ERRORS_PER_PAGE = 20;

  // Template and attachments
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState(DEFAULT_EMAIL_BODY);
  const [useHtmlTemplate, setUseHtmlTemplate] = useState(false);

  // Generate email template with domain selection link
  const generateEmailTemplate = () => {
    const link = `https://academy.projects.trizenventures.com/projects`;

    return `Hi,

Get your FREE PDF with 20+ project ideas! 🚀

Select your domain and fill the form:
${link}

Start building your final year project today!

Best regards,
Trizen Academy`;
  };

  // Generate simple HTML email template with image and WhatsApp button
  const generateHtmlEmailTemplate = () => {
    const whatsappLink = `https://wa.me/918247422730`;
    return `
    <div style="text-align: center; padding: 0; font-family: Arial, sans-serif;">
      <div style="text-align: center; padding: 30px 20px; background-color: #ffffff;">
        <p style="font-size: 16px; color: #000000; margin: 0 0 20px 0; line-height: 1.6; font-weight: bold;">
          For paper drafting, project development, or complete project mentorship services, connect with us on WhatsApp. Get expert assistance at affordable pricing!
        </p>
        <a href="${whatsappLink}" style="display: inline-block; background-color: #25D366; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-size: 16px; font-weight: bold; margin-top: 10px;">
          <svg xmlns="http://www.w3.org/2000/svg" x="0px" y="0px" width="20" height="20" viewBox="0 0 30 30" style="vertical-align: middle; margin-right: 8px; display: inline-block;">
            <path fill="currentColor" d="M 15 3 C 8.373 3 3 8.373 3 15 C 3 17.251208 3.6323415 19.350068 4.7109375 21.150391 L 3.1074219 27 L 9.0820312 25.431641 C 10.829354 26.425062 12.84649 27 15 27 C 21.627 27 27 21.627 27 15 C 27 8.373 21.627 3 15 3 z M 10.892578 9.4023438 C 11.087578 9.4023438 11.287937 9.4011562 11.460938 9.4101562 C 11.674938 9.4151563 11.907859 9.4308281 12.130859 9.9238281 C 12.395859 10.509828 12.972875 11.979906 13.046875 12.128906 C 13.120875 12.277906 13.173313 12.453437 13.070312 12.648438 C 12.972312 12.848437 12.921344 12.969484 12.777344 13.146484 C 12.628344 13.318484 12.465078 13.532109 12.330078 13.662109 C 12.181078 13.811109 12.027219 13.974484 12.199219 14.271484 C 12.371219 14.568484 12.968563 15.542125 13.851562 16.328125 C 14.986562 17.342125 15.944188 17.653734 16.242188 17.802734 C 16.540187 17.951734 16.712766 17.928516 16.884766 17.728516 C 17.061766 17.533516 17.628125 16.864406 17.828125 16.566406 C 18.023125 16.268406 18.222188 16.319969 18.492188 16.417969 C 18.766188 16.515969 20.227391 17.235766 20.525391 17.384766 C 20.823391 17.533766 21.01875 17.607516 21.09375 17.728516 C 21.17075 17.853516 21.170828 18.448578 20.923828 19.142578 C 20.676828 19.835578 19.463922 20.505734 18.919922 20.552734 C 18.370922 20.603734 17.858562 20.7995 15.351562 19.8125 C 12.327563 18.6215 10.420484 15.524219 10.271484 15.324219 C 10.122484 15.129219 9.0605469 13.713906 9.0605469 12.253906 C 9.0605469 10.788906 9.8286563 10.071437 10.097656 9.7734375 C 10.371656 9.4754375 10.692578 9.4023438 10.892578 9.4023438 z"></path>
          </svg>
          WhatsApp Chat
        </a>
      </div>
    </div>
    `.trim();
  };
  const [attachments, setAttachments] = useState<File[]>([]);
  const [headerLogo, setHeaderLogo] = useState<File | null>(null);
  const [headerLogoUrl, setHeaderLogoUrl] = useState<string>("");
  const [useHeaderLogoUrl, setUseHeaderLogoUrl] = useState<boolean>(false);

  // Attachment URLs (for large files hosted elsewhere)
  const [attachmentUrls, setAttachmentUrls] = useState<string>("");
  const handledResumeCampaignId = useRef<string | null>(null);

  useEffect(() => {
    const resumeCampaign = (location.state as { resumeCampaign?: ResumeCampaign } | null)?.resumeCampaign;
    if (!resumeCampaign || handledResumeCampaignId.current === resumeCampaign.id) return;

    handledResumeCampaignId.current = resumeCampaign.id;
    campaignRef.current = resumeCampaign;
    setActiveCampaign(resumeCampaign);
    setRows(resumeCampaign.recipients.filter((recipient, index) => (
      resumeCampaign.progress[index]?.status === "failed"
      || resumeCampaign.progress[index]?.status === "pending"
    )));
    setEmailSubject(resumeCampaign.subject);
    setEmailBody(resumeCampaign.message);
    setUseHtmlTemplate(resumeCampaign.isHtml);
    setTemplateAttachments(resumeCampaign.attachments || []);
    setAttachments([]);
    setSendSummary(null);
    setUploadError(null);
    setRequiresCampaignComposition(Boolean(resumeCampaign.requiresComposition));
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location.pathname, location.search, location.state, navigate]);

  // Load saved campaign history from the backend.
  useEffect(() => {
    if (!isAuthenticated || !isAdmin) {
      navigate('/login');
      return;
    }

    let active = true;
    const loadHistory = async () => {
      setHistoryError(null);
      try {
        const response = await fetch(API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_HISTORY, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (response.status === 401) {
          logout();
          navigate('/login');
          return;
        }
        const result = await response.json();
        if (!response.ok || !result.success || !Array.isArray(result.data)) {
          throw new Error(result.error || `Could not load campaign history (${response.status}).`);
        }
        if (active) {
          const serverHistory = result.data.map(toEmailHistory);
          let previousBrowserHistory: EmailHistory[] = [];
          const storedHistory = localStorage.getItem("bulk-email-history");
          if (storedHistory) {
            try {
              const parsedHistory: unknown = JSON.parse(storedHistory);
              if (Array.isArray(parsedHistory)) {
                previousBrowserHistory = parsedHistory;
              }
            } catch (error) {
              console.error("Failed to load previous browser campaign history:", error);
            }
          }
          setEmailHistory([...serverHistory, ...previousBrowserHistory]);

          try {
            const activeResponse = await fetch(
              `${API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_HISTORY}/active`,
              { headers: token ? { Authorization: `Bearer ${token}` } : {} }
            );
            if (activeResponse.status === 401) {
              logout();
              navigate('/login');
              return;
            }
            const activeResult = await activeResponse.json();
            if (!activeResponse.ok || !activeResult.success) {
              throw new Error(activeResult.error || `Could not load active campaign (${activeResponse.status}).`);
            }
            if (active && activeResult.data) {
              const campaign = activeResult.data as ActiveCampaign;
              campaignRef.current = campaign;
              setActiveCampaign(campaign);
              setRows(campaign.recipients.filter((_, index) => (
                campaign.progress[index]?.status === "pending"
                || campaign.progress[index]?.status === "failed"
              )));
              setEmailSubject(campaign.subject);
              setEmailBody(campaign.message);
              setUseHtmlTemplate(campaign.isHtml);
              setTemplateAttachments(campaign.attachments || []);
              const isRunning = ["queued", "running", "rate_limited"].includes(campaign.campaignStatus || "");
              setSending(isRunning);
              setBackendCampaignActive(isRunning);
              setPauseNotice(campaign.campaignStatus === "rate_limited"
                ? `Provider rate limit reached. The backend will resume at ${campaign.nextAttemptAt ? new Date(campaign.nextAttemptAt).toLocaleString() : "the next available retry time"}.`
                : campaign.campaignStatus === "paused"
                  ? "Campaign is paused on the server. Resume it when ready."
                  : "");
            }
          } catch (activeError) {
            if (active) {
              setHistoryError(activeError instanceof Error ? activeError.message : "Could not load active campaign.");
            }
          }
        }
      } catch (error) {
        if (active) {
          setHistoryError(error instanceof Error ? error.message : 'Could not load campaign history.');
        }
      }
    };

    loadHistory();
    return () => {
      active = false;
    };
  }, [isAuthenticated, isAdmin, navigate, token, logout]);

  useEffect(() => {
    const historyId = activeCampaign?.historyId;
    if (!backendCampaignActive || !historyId) return;

    let active = true;
    let checking = false;
    const pollCampaignStatus = async () => {
      if (checking) return;
      checking = true;
      try {
        const response = await fetch(
          `${API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_HISTORY}/${encodeURIComponent(historyId)}/status`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} },
        );
        if (response.status === 401) {
          logout();
          navigate("/login");
          setBackendCampaignActive(false);
          setSending(false);
          return;
        }
        const result = await response.json();
        if (!response.ok || !result.success || !result.data) {
          throw new Error(result.error || `Could not load campaign progress (${response.status}).`);
        }
        if (!active) return;

        const serverData = result.data as {
          campaignStatus: ActiveCampaign["campaignStatus"];
          campaignError?: string;
          nextAttemptAt?: string | null;
          recipientStatuses: RecipientProgress[];
          successCount: number;
          failedCount: number;
          pendingCount: number;
        };
        const updatedCampaign = {
          ...campaignRef.current!,
          progress: serverData.recipientStatuses,
          campaignStatus: serverData.campaignStatus,
          campaignError: serverData.campaignError,
          nextAttemptAt: serverData.nextAttemptAt,
        };
        campaignRef.current = updatedCampaign;
        setActiveCampaign(updatedCampaign);

        if (serverData.campaignStatus === "rate_limited") {
          setPauseNotice(`Provider rate limit reached. The backend will resume at ${serverData.nextAttemptAt ? new Date(serverData.nextAttemptAt).toLocaleString() : "the next available retry time"}.`);
          return;
        }
        if (serverData.campaignStatus === "queued" || serverData.campaignStatus === "running") {
          if (!pauseRequested) {
            setPauseNotice("Campaign is running on the server. It will continue if this page disconnects.");
          }
          return;
        }

        if (serverData.campaignStatus === "completed" && serverData.pendingCount > 0) {
          setSending(false);
          setBackendCampaignActive(false);
          setPauseNotice("Campaign progress is saved, but the server did not confirm that sending started. Resume to try again.");
          return;
        }

        const errors = serverData.recipientStatuses
          .filter(({ status, error }) => (status === "failed" || status === "pending") && error)
          .map(({ email, error }) => `${email}: ${error}`);
        setSendSummary({
          success: serverData.successCount,
          failed: serverData.failedCount,
          pending: serverData.pendingCount,
          errors,
        });
        setEmailHistory(current => current.map(entry => (
          entry.id === historyId
            ? {
                ...entry,
                successCount: serverData.successCount,
                failedCount: serverData.failedCount,
                pendingCount: serverData.pendingCount,
                recipientStatuses: serverData.recipientStatuses,
                errors,
              }
            : entry
        )));
        setSending(false);
        setPauseRequested(false);
        setBackendCampaignActive(false);
        setPauseNotice(serverData.campaignStatus === "paused"
          ? serverData.campaignError || "Campaign paused and progress saved on the server. Resume when you are ready."
          : "Campaign completed on the server.");
      } catch {
        if (active) {
          setPauseNotice("Connection to the server was interrupted. The backend campaign continues; checking again automatically.");
        }
      } finally {
        checking = false;
      }
    };

    void pollCampaignStatus();
    const timer = window.setInterval(() => void pollCampaignStatus(), 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activeCampaign?.historyId, backendCampaignActive, logout, navigate, pauseRequested, token]);

  useEffect(() => {
    if (!isAuthenticated || !isAdmin) return;
    let active = true;
    const loadCampaignTemplates = async () => {
      try {
        const response = await fetch(API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_TEMPLATES, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (response.status === 401) {
          logout();
          navigate("/login");
          return;
        }
        const result = await response.json();
        if (!response.ok || !result.success || !Array.isArray(result.data)) {
          throw new Error(result.error || `Could not load email templates (${response.status}).`);
        }
        if (active) setCampaignTemplates(result.data);
      } catch (error) {
        if (active) {
          setTemplateMessage(error instanceof Error ? error.message : "Could not load email templates.");
        }
      }
    };
    loadCampaignTemplates();
    return () => {
      active = false;
    };
  }, [isAuthenticated, isAdmin, logout, navigate, token]);

  // Pagination helpers
  const getRecipientPage = (entryId: string) => recipientPagination[entryId] || 1;
  const setRecipientPage = (entryId: string, page: number) => {
    setRecipientPagination(prev => ({ ...prev, [entryId]: page }));
  };

  const getRecipientPageData = (entry: EmailHistory) => {
    const currentPage = getRecipientPage(entry.id);
    const startIndex = (currentPage - 1) * RECIPIENTS_PER_PAGE;
    const endIndex = startIndex + RECIPIENTS_PER_PAGE;
    const totalPages = Math.ceil(entry.recipients.length / RECIPIENTS_PER_PAGE);
    const paginatedRecipients = entry.recipients.slice(startIndex, endIndex);

    return {
      currentPage,
      totalPages,
      paginatedRecipients,
      startIndex: startIndex + 1,
      endIndex: Math.min(endIndex, entry.recipients.length),
    };
  };

  const getErrorPage = (entryId: string) => errorPagination[entryId] || 1;
  const setErrorPage = (entryId: string, page: number) => {
    setErrorPagination(prev => ({ ...prev, [entryId]: page }));
  };

  const getErrorPageData = (entry: EmailHistory) => {
    const currentPage = getErrorPage(entry.id);
    const startIndex = (currentPage - 1) * ERRORS_PER_PAGE;
    const endIndex = startIndex + ERRORS_PER_PAGE;
    const totalPages = Math.ceil(entry.errors.length / ERRORS_PER_PAGE);
    const paginatedErrors = entry.errors.slice(startIndex, endIndex);

    return {
      currentPage,
      totalPages,
      paginatedErrors,
      startIndex: startIndex + 1,
      endIndex: Math.min(endIndex, entry.errors.length),
    };
  };

  const handleFile = async (file: File) => {
    if (campaignRef.current?.progress.some(
      ({ status }) => status === "pending" || status === "failed" || status === "retrying" || status === "sending"
    )) {
      setUploadError("Resume or finish the pending campaign before loading a different recipient list.");
      return;
    }
    setUploadError(null);
    setSendSummary(null);
    setUploading(true);
    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const json: UploadRow[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });
      const normalized = json
        .map((r) => ({
          email: (r.email || (r as any).Email || "").trim(),
        }))
        .filter((r) => r.email);

      if (normalized.length === 0) {
        setUploadError("No valid email addresses found in the file");
      } else {
        campaignRef.current = null;
        setActiveCampaign(null);
        setRows(normalized);
      }
    } catch (err: any) {
      setUploadError(err?.message || "Failed to parse file");
    } finally {
      setUploading(false);
    }
  };

  // Convert file to base64
  const fileToBase64 = (file: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        if (typeof reader.result !== "string") {
          reject(new Error("Could not read attachment content"));
          return;
        }
        resolve(reader.result);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  const urlToAttachment = async (value: string, fallbackFilename?: string): Promise<EmailAttachment> => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`Invalid attachment URL: ${value}`);
    }

    if (!["http:", "https:"].includes(url.protocol)) {
      throw new Error("Attachment URLs must use HTTP or HTTPS.");
    }

    let response: Response;
    try {
      response = await fetch(url.href);
    } catch {
      throw new Error("Could not load an attachment URL. Check that the link is public and allows cross-origin access (CORS).");
    }
    if (!response.ok) {
      throw new Error(`Could not load attachment URL (HTTP ${response.status}).`);
    }

    const blob = await response.blob();
    const rawFilename = url.pathname.split("/").pop() || "attachment";
    let filename = rawFilename;
    try {
      filename = decodeURIComponent(rawFilename);
    } catch {
      // Keep the encoded filename if the URL contains malformed escaping.
    }
    filename = fallbackFilename || filename;
    const contentType = response.headers.get("content-type")?.split(";")[0] || blob.type || "application/octet-stream";
    const dataUrl = await fileToBase64(blob);

    return {
      filename,
      content: dataUrl.slice(dataUrl.indexOf(",") + 1),
      contentType,
    };
  };

  const buildAttachmentData = async (): Promise<EmailAttachment[]> => {
    const attachmentData = [...templateAttachments];
    attachmentData.push(...await Promise.all(
      attachments.map(async (file) => ({
        filename: file.name,
        content: (await fileToBase64(file)).split(",")[1],
        contentType: file.type || "application/octet-stream",
      }))
    ));

    if (useHtmlTemplate) {
      if (useHeaderLogoUrl && headerLogoUrl.trim()) {
        attachmentData.unshift({
          ...(await urlToAttachment(headerLogoUrl.trim(), "header-logo.png")),
          cid: "company-logo",
        });
      } else if (headerLogo) {
        attachmentData.unshift({
          filename: "header-logo.png",
          content: (await fileToBase64(headerLogo)).split(",")[1],
          contentType: headerLogo.type || "image/png",
          cid: "company-logo",
        });
      }
    }

    if (attachmentUrls.trim()) {
      const urls = attachmentUrls
        .split("\n")
        .map((url) => url.trim())
        .filter((url) => url.length > 0);
      attachmentData.push(...await Promise.all(urls.map((url) => urlToAttachment(url))));
    }

    return attachmentData;
  };

  const persistCampaignTemplate = async (
    template: Pick<ActiveCampaign, "subject" | "message" | "isHtml" | "attachments">,
    templateId?: string | null,
  ) => {
    const response = await fetch(
      templateId
        ? `${API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_TEMPLATES}/${encodeURIComponent(templateId)}`
        : API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_TEMPLATES,
      {
      method: templateId ? "PUT" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(template),
      }
    );
    if (response.status === 401) {
      logout();
      navigate("/login");
      throw new Error("Your session expired. Please sign in again.");
    }
    const result = await response.json();
    if (!response.ok || !result.success || !result.data) {
      throw new Error(result.error || `Could not save email template (${response.status}).`);
    }
    setCampaignTemplates(current => [
      result.data,
      ...current.filter(savedTemplate => savedTemplate._id !== result.data._id),
    ]);
    setSelectedTemplateId(result.data._id);
    return result.data as EmailCampaignTemplate;
  };

  const handleSelectCampaignTemplate = async (templateId: string) => {
    setSelectedTemplateId(templateId);
    setPreviewTemplate(null);
    setEditingTemplateId(null);
    setTemplateMessage("");
    if (!templateId) {
      setTemplateAttachments([]);
      return;
    }

    setTemplateBusy(true);
    try {
      const response = await fetch(`${API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_TEMPLATES}/${encodeURIComponent(templateId)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.status === 401) {
        logout();
        navigate("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success || !result.data) {
        throw new Error(result.error || `Could not load email template (${response.status}).`);
      }
      const template = result.data as EmailCampaignTemplate;
      setEmailSubject(template.subject);
      setEmailBody(template.message);
      setUseHtmlTemplate(template.isHtml);
      setTemplateAttachments(template.attachments || []);
      setAttachments([]);
      setHeaderLogo(null);
      setHeaderLogoUrl("");
      setUseHeaderLogoUrl(false);
      setAttachmentUrls("");
    } catch (error) {
      setTemplateMessage(error instanceof Error ? error.message : "Could not load email template.");
      setSelectedTemplateId("");
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleViewSelectedTemplate = async () => {
    if (!selectedTemplateId) return;
    setTemplateBusy(true);
    setTemplateMessage("");
    try {
      const response = await fetch(
        `${API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_TEMPLATES}/${encodeURIComponent(selectedTemplateId)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (response.status === 401) {
        logout();
        navigate("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success || !result.data) {
        throw new Error(result.error || `Could not load email template (${response.status}).`);
      }
      setPreviewTemplate(result.data as EmailCampaignTemplate);
    } catch (error) {
      setTemplateMessage(error instanceof Error ? error.message : "Could not view email template.");
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleEditSelectedTemplate = async () => {
    if (!selectedTemplateId) return;
    setTemplateBusy(true);
    setTemplateMessage("");
    try {
      const response = await fetch(
        `${API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_TEMPLATES}/${encodeURIComponent(selectedTemplateId)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (response.status === 401) {
        logout();
        navigate("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success || !result.data) {
        throw new Error(result.error || `Could not load email template (${response.status}).`);
      }
      const template = result.data as EmailCampaignTemplate;
      setEmailSubject(template.subject);
      setEmailBody(template.message);
      setUseHtmlTemplate(template.isHtml);
      setTemplateAttachments(template.attachments || []);
      setAttachments([]);
      setHeaderLogo(null);
      setHeaderLogoUrl("");
      setUseHeaderLogoUrl(false);
      setAttachmentUrls("");
      setEditingTemplateId(template._id);
      setPreviewTemplate(null);
      setTemplateMessage(`Editing "${template.subject}". Save your changes using the button above.`);
    } catch (error) {
      setTemplateMessage(error instanceof Error ? error.message : "Could not edit email template.");
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleDeleteSelectedTemplate = async () => {
    const selectedTemplate = campaignTemplates.find(template => template._id === selectedTemplateId);
    if (!selectedTemplate || !window.confirm(`Delete the template "${selectedTemplate.subject}"?`)) return;

    setTemplateBusy(true);
    setTemplateMessage("");
    try {
      const response = await fetch(
        `${API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_TEMPLATES}/${encodeURIComponent(selectedTemplateId)}`,
        {
          method: "DELETE",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }
      );
      if (response.status === 401) {
        logout();
        navigate("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || `Could not delete email template (${response.status}).`);
      }
      setCampaignTemplates(current => current.filter(template => template._id !== selectedTemplateId));
      setSelectedTemplateId("");
      setTemplateAttachments([]);
      setPreviewTemplate(null);
      setEditingTemplateId(null);
      setTemplateMessage(`Deleted "${selectedTemplate.subject}".`);
    } catch (error) {
      setTemplateMessage(error instanceof Error ? error.message : "Could not delete email template.");
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleSaveCurrentTemplate = async () => {
    setTemplateBusy(true);
    setTemplateMessage("");
    try {
      const saved = await persistCampaignTemplate(
        {
          subject: emailSubject,
          message: emailBody,
          isHtml: useHtmlTemplate,
          attachments: await buildAttachmentData(),
        },
        editingTemplateId,
      );
      setTemplateAttachments(saved.attachments || []);
      setAttachments([]);
      setHeaderLogo(null);
      setHeaderLogoUrl("");
      setUseHeaderLogoUrl(false);
      setAttachmentUrls("");
      setEditingTemplateId(null);
      setTemplateMessage(`Saved "${saved.subject}" as a reusable template.`);
    } catch (error) {
      setTemplateMessage(error instanceof Error ? error.message : "Could not save email template.");
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleSendAll = async () => {
    if (sendingLock.current) return;
    const savedCampaign = campaignRef.current;
    const hasRecipientsToResume = savedCampaign?.progress.some(
      ({ status }) => status === "pending" || status === "failed"
    ) || false;
    if (savedCampaign && !hasRecipientsToResume) return;
    if (!savedCampaign && !rows.length) return;

    sendingLock.current = true;
    setPauseRequested(false);
    setPauseNotice("");
    setSendSummary(null);
    setUploadError(null);
    setSending(true);
    setBackendCampaignActive(false);
    let startRequestPending = false;

    try {
      let campaign = campaignRef.current;
      if (!campaign) {
        let attachmentData: EmailAttachment[];
        try {
          attachmentData = await buildAttachmentData();
        } catch (error) {
          setUploadError(error instanceof Error ? error.message : "Failed to process attachments.");
          setSending(false);
          return;
        }

        campaign = {
          id: crypto.randomUUID(),
          subject: emailSubject,
          message: emailBody,
          isHtml: useHtmlTemplate,
          recipients: rows.map(({ email }) => ({ email })),
          attachments: attachmentData,
          progress: rows.map(({ email }) => ({ email, status: "pending" })),
        };
        campaignRef.current = campaign;
        setActiveCampaign(campaign);
      }

      if (requiresCampaignComposition) {
        if (!emailSubject.trim() || !emailBody.trim()) {
          setUploadError("Enter the subject and message for the failed recipients before retrying.");
          setSending(false);
          return;
        }

        let attachmentData: EmailAttachment[];
        try {
          attachmentData = await buildAttachmentData();
        } catch (error) {
          setUploadError(error instanceof Error ? error.message : "Failed to process attachments.");
          setSending(false);
          return;
        }

        campaign = {
          ...campaign,
          subject: emailSubject.trim(),
          message: emailBody,
          isHtml: useHtmlTemplate,
          attachments: attachmentData,
        };
        campaignRef.current = campaign;
        setActiveCampaign(campaign);
        setRequiresCampaignComposition(false);
      }

      try {
        await persistCampaignTemplate(campaign, editingTemplateId);
      } catch (error) {
        setUploadError(`Campaign was not sent because its template could not be saved: ${error instanceof Error ? error.message : "Unknown error"}`);
        setSending(false);
        return;
      }

      const progress = normalizeCampaignProgressForHistory(campaign.progress);
      const successCount = progress.filter(({ status }) => status === "sent").length;
      const failedCount = progress.filter(({ status }) => status === "failed").length;
      const pendingCount = progress.filter(({ status }) => status === "pending").length;
      const errors = progress
        .filter(({ status, error }) => (status === "failed" || status === "pending") && error)
        .map(({ email, error }) => `${email}: ${error}`);
      const historyEntry = {
        campaignId: campaign.id,
        ...(campaign.historyId ? { historyId: campaign.historyId } : {}),
        subject: campaign.subject,
        recipientCount: campaign.recipients.length,
        successCount,
        failedCount,
        pendingCount,
        recipients: campaign.recipients.map(({ email }) => email),
        recipientStatuses: progress,
        errors,
        isHtml: campaign.isHtml,
        message: campaign.message,
        attachments: campaign.attachments,
      };
      const historyBody = JSON.stringify(historyEntry);
      const contentSize = new Blob([JSON.stringify({ message: campaign.message, attachments: campaign.attachments })]).size;
      if (contentSize > 7 * 1024 * 1024 || new Blob([historyBody]).size > 9 * 1024 * 1024) {
        throw new Error("Campaign message and attachments exceed the server's resumable storage limit.");
      }

      const saveResponse = await fetch(API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_HISTORY, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: historyBody,
      });
      if (saveResponse.status === 401) {
        logout();
        navigate("/login");
        throw new Error("Your session expired. Please sign in again.");
      }
      const savedResult = await saveResponse.json();
      if (!saveResponse.ok || !savedResult.success) {
        const error = new Error(savedResult.error || `Could not save campaign (${saveResponse.status}).`) as Error & { status?: number };
        error.status = saveResponse.status;
        throw error;
      }
      if (!savedResult.data.resumable) {
        throw new Error("Campaign content could not be stored on the server, so server-side sending cannot start.");
      }

      const historyId = savedResult.data._id as string;
      campaign = { ...campaign, historyId, progress, campaignStatus: "queued" };
      campaignRef.current = campaign;
      setActiveCampaign(campaign);
      setEmailHistory(current => [
        toEmailHistory(savedResult.data),
        ...current.filter(entry => entry.id !== historyId),
      ].slice(0, 50));

      startRequestPending = true;
      const action = savedCampaign?.historyId ? "resume" : "start";
      const startResponse = await fetch(
        `${API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_HISTORY}/${encodeURIComponent(historyId)}/${action}`,
        {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        },
      );
      if (startResponse.status === 401) {
        logout();
        navigate("/login");
        const error = new Error("Your session expired. Sign in again to start the campaign.") as Error & { status?: number };
        error.status = 401;
        throw error;
      }
      const startResult = await startResponse.json();
      if (!startResponse.ok || !startResult.success) {
        const error = new Error(startResult.error || `Could not start campaign (${startResponse.status}).`) as Error & { status?: number };
        error.status = startResponse.status;
        throw error;
      }

      startRequestPending = false;
      setBackendCampaignActive(true);
      setPauseNotice("Campaign is running on the server. It will continue if this page disconnects.");
      setHistoryError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      const status = (error as Error & { status?: number }).status;
      if (startRequestPending && !status && campaignRef.current?.historyId) {
        setBackendCampaignActive(true);
        setPauseNotice("Browser lost confirmation of the start request. The server may already be sending; checking its status.");
      } else {
        setUploadError(message);
        setSending(false);
      }
    } finally {
      sendingLock.current = false;
    }
  };

  const handlePauseCampaign = async () => {
    const historyId = campaignRef.current?.historyId;
    if (!historyId) {
      setPauseNotice("The campaign is not yet registered on the server.");
      return;
    }
    setPauseRequested(true);
    setPauseNotice("Pause requested. The server will finish the current email request before stopping.");
    try {
      const response = await fetch(
        `${API_CONFIG.ENDPOINTS.EMAIL_CAMPAIGN_HISTORY}/${encodeURIComponent(historyId)}/pause`,
        {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        },
      );
      if (response.status === 401) {
        logout();
        navigate("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || `Could not pause campaign (${response.status}).`);
      }
      setPauseNotice(result.message || "Pause requested. The server will finish the current email request before stopping.");
    } catch (error) {
      setPauseRequested(false);
      setPauseNotice(`Pause request could not be confirmed: ${error instanceof Error ? error.message : "Server connection failed."}`);
    }
  };

  const handleDownloadTemplate = () => {
    const sample = [
      { email: "jane.doe@example.com" },
      { email: "john.smith@example.com" },
      { email: "candidate@example.com" },
    ];
    const sheet = XLSX.utils.json_to_sheet(sample);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Emails");
    XLSX.writeFile(workbook, "email-upload-template.xlsx");
  };

  const getStepStatus = () => {
    if (sending) return 3;
    if (sendSummary) return 4;
    if (rows.length > 0) return 2;
    return 1;
  };

  const currentStep = getStepStatus();
  const campaignStatusCounts = activeCampaign?.progress.reduce((counts, recipient) => {
    counts[recipient.status] += 1;
    return counts;
  }, { pending: 0, sending: 0, retrying: 0, sent: 0, failed: 0 });
  const pendingCampaignRecipients = campaignStatusCounts?.pending || 0;
  const failedCampaignRecipients = campaignStatusCounts?.failed || 0;
  const resumableCampaignRecipients = pendingCampaignRecipients + failedCampaignRecipients;

  if (activeTab === 'automation') {
    return (
      <div className="mx-auto max-w-6xl space-y-6 pb-12">
        {workspaceTabs}
        {requiresCampaignComposition && activeCampaign && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" role="status">
            The original message for this older campaign was not stored. Enter the email content below, then choose
            <strong> Retry {activeCampaign.progress.filter(({ status }) => status === "failed" || status === "pending").length} failed/pending recipients</strong>.
            Confirmed successful recipients are excluded from the retry.
          </div>
        )}
        <EmailAutomation embedded />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8 pb-12">
      {workspaceTabs}
      {/* Page Header */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="h-1.5 w-full bg-gradient-to-r from-primary to-[#0077b6]" />
        <div className="px-6 py-6 sm:py-8">
          <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-accent text-primary rounded-xl shrink-0">
                <Mail className="h-8 w-8" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">Bulk Email Upload</h1>
                <p className="text-sm text-gray-500 mt-1">Send a campaign now or schedule a saved recipient list.</p>
              </div>
            </div>
            <Link
              to="/manual-campaign-history"
              className="inline-flex items-center gap-2 self-start rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-primary shadow-sm transition-colors hover:bg-slate-50 sm:self-center"
            >
              <History className="h-4 w-4" />
              Campaign History
            </Link>
          </div>
          
          {/* Progress Indicator */}
          <div className="flex flex-col sm:flex-row justify-between gap-4">
            <div className={`flex items-center gap-3 ${currentStep >= 1 ? 'text-primary' : 'text-gray-400'}`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm ${currentStep >= 1 ? 'bg-primary text-white' : 'bg-gray-100'}`}>
                {currentStep > 1 ? <Check className="w-5 h-5" /> : '1'}
              </div>
              <span className="font-semibold text-sm">Compose</span>
            </div>
            <div className="hidden sm:block flex-1 h-[2px] bg-gray-100 mt-4 mx-4">
              <div className={`h-full bg-primary transition-all duration-500 ${currentStep >= 2 ? 'w-full' : 'w-0'}`} />
            </div>
            <div className={`flex items-center gap-3 ${currentStep >= 2 ? 'text-primary' : 'text-gray-400'}`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm ${currentStep >= 2 ? 'bg-primary text-white' : 'bg-gray-100'}`}>
                {currentStep > 2 ? <Check className="w-5 h-5" /> : '2'}
              </div>
              <span className="font-semibold text-sm">Upload List</span>
            </div>
            <div className="hidden sm:block flex-1 h-[2px] bg-gray-100 mt-4 mx-4">
               <div className={`h-full bg-primary transition-all duration-500 ${currentStep >= 3 ? 'w-full' : 'w-0'}`} />
            </div>
            <div className={`flex items-center gap-3 ${currentStep >= 3 ? 'text-primary' : 'text-gray-400'}`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm ${currentStep >= 3 ? 'bg-primary text-white' : 'bg-gray-100'}`}>
                {currentStep > 3 ? <Check className="w-5 h-5" /> : '3'}
              </div>
              <span className="font-semibold text-sm">Send</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">
          {/* Email Content */}
          <Card className="border-0 shadow-sm ring-1 ring-gray-100 overflow-hidden">
            <CardHeader className="bg-slate-50 border-b border-gray-100 px-6 py-4 flex flex-row items-center gap-3">
              <div className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">1</div>
              <CardTitle className="text-lg">Compose Email</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6 p-6">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <div className="min-w-0">
                  <label htmlFor="saved-campaign-template" className="mb-2 block text-sm font-semibold text-gray-800">
                    Saved email templates
                  </label>
                  <select
                    id="saved-campaign-template"
                    value={selectedTemplateId}
                    onChange={(event) => handleSelectCampaignTemplate(event.target.value)}
                    disabled={templateBusy || sending}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="">Choose a saved template</option>
                    {campaignTemplates.map(template => (
                      <option key={template._id} value={template._id}>{template.subject}</option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSaveCurrentTemplate}
                  disabled={templateBusy || sending || !emailSubject.trim() || !emailBody.trim()}
                >
                  {templateBusy
                    ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    : <Save className="mr-2 h-4 w-4" />}
                  {editingTemplateId ? "Save changes" : "Save as template"}
                </Button>
              </div>
              {selectedTemplateId && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleViewSelectedTemplate}
                    disabled={templateBusy || sending}
                  >
                    <Eye className="mr-2 h-4 w-4" /> View
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleEditSelectedTemplate}
                    disabled={templateBusy || sending}
                  >
                    <Pencil className="mr-2 h-4 w-4" /> Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleDeleteSelectedTemplate}
                    disabled={templateBusy || sending}
                    className="text-red-700 hover:text-red-800"
                  >
                    <Trash2 className="mr-2 h-4 w-4" /> Delete
                  </Button>
                  {editingTemplateId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingTemplateId(null);
                        setTemplateMessage("Template edit cancelled. Unsaved changes remain in the composer.");
                      }}
                      disabled={templateBusy || sending}
                    >
                      Cancel edit
                    </Button>
                  )}
                </div>
              )}
              {previewTemplate && (
                <section className="space-y-3 rounded-lg border border-gray-200 bg-slate-50 p-4" aria-label="Template preview">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Template preview</p>
                      <h3 className="mt-1 font-semibold text-gray-900">{previewTemplate.subject}</h3>
                    </div>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setPreviewTemplate(null)}>
                      Close
                    </Button>
                  </div>
                  <p className="text-xs text-gray-500">
                    {previewTemplate.isHtml ? "HTML email" : "Plain-text email"} · {previewTemplate.attachments.length} attachment(s)
                  </p>
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-white p-3 text-sm text-gray-700">
                    {previewTemplate.message}
                  </pre>
                  {previewTemplate.attachments.length > 0 && (
                    <ul className="list-inside list-disc text-sm text-gray-600">
                      {previewTemplate.attachments.map((attachment, index) => (
                        <li key={`${attachment.filename}-${index}`}>{attachment.filename}</li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
              {templateMessage && (
                <p className="text-sm text-blue-800" role="status">{templateMessage}</p>
              )}
              <p className="text-xs text-gray-500">
                Sending a campaign also saves or updates its template by subject. Attachments are included; the complete template must be 7 MB or smaller.
              </p>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 transition-colors hover:border-primary/20">
                <Label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useHtmlTemplate}
                    onChange={(e) => {
                      setUseHtmlTemplate(e.target.checked);
                      if (e.target.checked) {
                        setEmailBody(generateHtmlEmailTemplate());
                        setEmailSubject("Trizen Academy - Academic Projects");
                      } else {
                        setEmailBody(generateEmailTemplate());
                        setEmailSubject("Trizen Update");
                      }
                    }}
                    className="w-4 h-4 accent-primary rounded border-gray-300"
                  />
                  <span className="font-medium text-gray-800">
                    Use Pre-built HTML Template (with WhatsApp CTA)
                  </span>
                </Label>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800 mb-2">Email Subject</label>
                <Input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  placeholder="Enter email subject line"
                  className="bg-white focus-visible:ring-primary/30"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800 mb-2">
                  Header Logo (shown in HTML emails only)
                </label>
                <div className="flex items-center mb-3">
                  <button
                    type="button"
                    onClick={() => {
                      setUseHeaderLogoUrl(false);
                      setHeaderLogoUrl("");
                    }}
                    className={`px-4 py-2 text-sm font-medium border rounded-l-lg transition-colors ${!useHeaderLogoUrl
                      ? "bg-accent border-primary/20 text-primary z-10"
                      : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                      }`}
                  >
                    Upload File
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUseHeaderLogoUrl(true);
                      setHeaderLogo(null);
                    }}
                    className={`px-4 py-2 text-sm font-medium border rounded-r-lg -ml-px transition-colors ${useHeaderLogoUrl
                      ? "bg-accent border-primary/20 text-primary z-10"
                      : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                      }`}
                  >
                    Use URL
                  </button>
                </div>

                {useHeaderLogoUrl ? (
                  <div className="space-y-3">
                    <Input
                      type="url"
                      value={headerLogoUrl}
                      onChange={(e) => setHeaderLogoUrl(e.target.value)}
                      placeholder="https://..."
                      className="bg-white focus-visible:ring-primary/30"
                    />
                    {headerLogoUrl && (
                      <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 flex items-center justify-center">
                        <img
                          src={headerLogoUrl}
                          alt="Header logo preview"
                          className="max-h-24 object-contain"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = "none";
                          }}
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <label className="flex items-center gap-3 px-4 py-3 rounded-lg border-2 border-dashed border-gray-200 cursor-pointer hover:bg-slate-50 hover:border-primary/40 transition-colors">
                      <ImageIcon className="h-5 w-5 text-gray-400" />
                      <span className="text-sm font-medium text-gray-700">
                        {headerLogo ? headerLogo.name : "Choose an image file..."}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => setHeaderLogo(e.target.files?.[0] || null)}
                      />
                    </label>
                    {headerLogo && (
                      <div className="mt-3 p-3 bg-slate-50 rounded-lg border border-slate-100 flex items-center justify-center">
                        <img
                          src={URL.createObjectURL(headerLogo)}
                          alt="Header logo preview"
                          className="max-h-24 object-contain"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800 mb-2">
                  {useHtmlTemplate ? 'HTML Content' : 'Email Body (Plain Text)'}
                </label>
                <Textarea
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  placeholder="Message body..."
                  rows={useHtmlTemplate ? 16 : 12}
                  className="w-full font-mono text-sm bg-white focus-visible:ring-primary/30 resize-y"
                />
              </div>

              <div className="pt-4 border-t border-gray-100">
                <label className="block text-sm font-semibold text-gray-800 mb-3">
                  Attachments
                </label>
                <div className="space-y-4">
                  <label className="flex flex-col items-center justify-center gap-2 min-h-[100px] rounded-xl border-2 border-dashed border-gray-200 bg-slate-50 cursor-pointer hover:bg-slate-100 hover:border-primary/30 transition-colors">
                    <Upload className="h-6 w-6 text-primary/60" />
                    <span className="text-sm font-medium text-gray-700">Click to upload small files</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*,.pdf,.doc,.docx"
                      onChange={(e) => setAttachments(Array.from(e.target.files || []))}
                      className="hidden"
                    />
                  </label>
                  {attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {attachments.map((f, i) => (
                        <div key={i} className="px-3 py-1.5 bg-accent/50 text-primary text-xs font-medium rounded-lg border border-primary/10">
                          {f.name}
                        </div>
                      ))}
                    </div>
                  )}
                  
                  <div className="pt-2">
                    <label className="block text-xs font-medium text-gray-500 mb-2">
                      Or paste public HTTP(S) file URLs (one per line; the host must allow browser access)
                    </label>
                    <Textarea
                      value={attachmentUrls}
                      onChange={(e) => setAttachmentUrls(e.target.value)}
                      placeholder="https://..."
                      rows={2}
                      className="font-mono text-xs focus-visible:ring-primary/30 bg-white"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2">
                <Button variant="ghost" onClick={() => {
                  setEmailBody(DEFAULT_EMAIL_BODY);
                  setEmailSubject("Trizen Update");
                  setHeaderLogo(null);
                  setHeaderLogoUrl("");
                  setUseHeaderLogoUrl(false);
                }} className="text-gray-500 hover:text-gray-900 gap-2 font-medium">
                  <RotateCcw className="h-4 w-4" /> Reset Form
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Recipient List Upload */}
          <Card className="border-0 shadow-sm ring-1 ring-gray-100 overflow-hidden">
            <CardHeader className="bg-slate-50 border-b border-gray-100 px-6 py-4 flex flex-row items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">2</div>
                <CardTitle className="text-lg">Recipients List</CardTitle>
              </div>
              <Button variant="outline" size="sm" onClick={handleDownloadTemplate} className="gap-2 bg-white">
                <Download className="h-4 w-4" /> Template
              </Button>
            </CardHeader>
            <CardContent className="space-y-6 p-6">
              <label className="flex flex-col items-center justify-center gap-3 min-h-[140px] rounded-xl border-2 border-dashed border-primary/20 bg-accent/10 cursor-pointer hover:bg-accent/30 hover:border-primary/40 transition-colors">
                <div className="p-3 bg-white rounded-full shadow-sm">
                  <FileText className="h-6 w-6 text-primary" />
                </div>
                <div className="text-center">
                  <span className="text-sm font-bold text-primary block">Upload Excel/CSV File</span>
                  <span className="text-xs font-medium text-gray-500 mt-1">Requires a column named 'email'</span>
                </div>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFile(file);
                    e.target.value = "";
                  }}
                />
              </label>

              {uploadError && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 font-medium flex items-center gap-2">
                  <XCircle className="h-5 w-5 shrink-0" />
                  {uploadError}
                </div>
              )}

              {rows.length > 0 && (
                <div className="space-y-4">
                  <div className="p-4 bg-green-50 border border-green-200 rounded-xl flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <CheckCircle className="h-6 w-6 text-green-600" />
                      <div>
                        <p className="font-bold text-green-900">List Processed Successfully</p>
                        <p className="text-sm text-green-700 mt-0.5">{rows.length} valid email addresses found</p>
                      </div>
                    </div>
                  </div>
                  
                  <div className="rounded-xl border border-gray-200 overflow-hidden">
                    <div className="bg-slate-50 px-4 py-2 border-b border-gray-200 text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Preview (First 10)
                    </div>
                    <div className="divide-y divide-gray-100 max-h-48 overflow-y-auto bg-white">
                      {rows.slice(0, 10).map((r, idx) => (
                        <div key={idx} className="px-4 py-2.5 flex items-center gap-3 text-sm text-gray-700 hover:bg-slate-50">
                          <span className="w-5 text-gray-400 text-right text-xs">{idx + 1}.</span>
                          <span className="font-medium">{r.email}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 border-t border-gray-100 pt-4 sm:flex-row">
                    <Button
                      onClick={handleSendAll}
                      disabled={sending || uploading || Boolean(activeCampaign && resumableCampaignRecipients === 0)}
                      className="h-12 flex-1 gap-2 rounded-xl bg-primary text-base font-bold text-white shadow-md hover:bg-primary/90"
                    >
                      {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mail className="h-5 w-5" />}
                      {sending
                        ? "Sending Campaign..."
                        : resumableCampaignRecipients > 0
                          ? `Resume ${resumableCampaignRecipients} Pending/Failed Recipients`
                          : activeCampaign
                            ? "Campaign Already Processed"
                            : `Send to ${rows.length} Recipients`}
                    </Button>
                    {sending && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={pauseRequested}
                        onClick={handlePauseCampaign}
                        className="h-12 gap-2 border-amber-300 text-amber-900 hover:bg-amber-50"
                      >
                        {pauseRequested
                          ? <Loader2 className="h-4 w-4 animate-spin" />
                          : <Pause className="h-4 w-4" />}
                        {pauseRequested ? "Pausing..." : "Pause campaign"}
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {pauseNotice && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
                  {pauseNotice}
                </p>
              )}

              {activeCampaign && campaignStatusCounts && (
                <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-3" aria-live="polite">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-blue-950">Campaign progress</p>
                      <p className="text-sm text-blue-800">
                        {campaignStatusCounts.sent} of {activeCampaign.progress.length} accepted by the email provider
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-blue-900">
                      {Math.round((campaignStatusCounts.sent / Math.max(1, activeCampaign.progress.length)) * 100)}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-blue-100">
                    <div
                      className="h-full bg-blue-600 transition-all"
                      style={{ width: `${(campaignStatusCounts.sent / Math.max(1, activeCampaign.progress.length)) * 100}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                    <span className="text-green-800">Sent: {campaignStatusCounts.sent}</span>
                    <span className="text-red-800">Failed: {campaignStatusCounts.failed}</span>
                    <span className="text-amber-800">Pending: {campaignStatusCounts.pending}</span>
                    <span className="text-blue-800">Sending: {campaignStatusCounts.sending}</span>
                    <span className="text-purple-800">Retrying: {campaignStatusCounts.retrying}</span>
                  </div>
                  {activeCampaign.campaignStatus === "rate_limited" && activeCampaign.nextAttemptAt && (
                    <p className="text-sm font-medium text-amber-900" role="status">
                      Provider rate limit detected. The server will retry after {new Date(activeCampaign.nextAttemptAt).toLocaleString()}.
                    </p>
                  )}
                  {!sending && resumableCampaignRecipients > 0 && (
                    <p className="text-sm text-amber-900" role="status">
                      Campaign has {pendingCampaignRecipients} pending and {failedCampaignRecipients} failed recipient(s). Resume to retry these recipients without resending successful emails.
                    </p>
                  )}
                </div>
              )}
              
              {sendSummary && (
                <div className="p-6 bg-slate-50 rounded-xl border border-gray-200 space-y-4 animate-in slide-in-from-bottom-2">
                  <h3 className="font-bold text-gray-900 text-lg flex items-center gap-2">
                    <CheckCircle className="h-5 w-5 text-primary" /> Campaign Summary
                  </h3>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                    <div className="p-4 bg-white rounded-lg border border-green-100 shadow-sm text-center">
                      <p className="text-4xl font-black text-green-600">{sendSummary.success}</p>
                      <p className="text-sm font-semibold text-gray-600 mt-1">Sent</p>
                    </div>
                    <div className="p-4 bg-white rounded-lg border border-red-100 shadow-sm text-center">
                      <p className="text-4xl font-black text-red-600">{sendSummary.failed}</p>
                      <p className="text-sm font-semibold text-gray-600 mt-1">Failed</p>
                    </div>
                    <div className="p-4 bg-white rounded-lg border border-amber-100 shadow-sm text-center">
                      <p className="text-4xl font-black text-amber-600">{sendSummary.pending}</p>
                      <p className="text-sm font-semibold text-gray-600 mt-1">Pending</p>
                    </div>
                  </div>
                  {sendSummary.errors.length > 0 && (
                    <details className="mt-2 text-sm text-red-700">
                      <summary className="font-medium cursor-pointer py-2">View Error Details</summary>
                      <ul className="pl-5 space-y-1 list-disc mt-2">
                        {sendSummary.errors.map((e, i) => <li key={i}>{e}</li>)}
                      </ul>
                    </details>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-8">
          {/* Instructions */}
          <Card className="border-0 shadow-sm ring-1 ring-gray-100 bg-accent/20">
            <CardHeader className="pb-3 border-b border-primary/10">
              <CardTitle className="text-base text-primary">How to use</CardTitle>
            </CardHeader>
            <CardContent className="p-5 text-sm text-gray-700">
              <div className="space-y-4">
                <div className="flex gap-3">
                  <div className="w-5 h-5 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold shrink-0 mt-0.5 text-xs">1</div>
                  <p>Write your subject and message body. Use the HTML template for better visual presentation.</p>
                </div>
                <div className="flex gap-3">
                  <div className="w-5 h-5 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold shrink-0 mt-0.5 text-xs">2</div>
                  <p>Upload attachments or paste public file URLs. URL hosts must allow browser access (CORS).</p>
                </div>
                <div className="flex gap-3">
                  <div className="w-5 h-5 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold shrink-0 mt-0.5 text-xs">3</div>
                  <p>Upload an Excel/CSV file with a column named <code className="bg-white px-1.5 py-0.5 rounded text-primary font-bold border border-primary/20">email</code>.</p>
                </div>
                <div className="flex gap-3">
                  <div className="w-5 h-5 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold shrink-0 mt-0.5 text-xs">4</div>
                  <p>Review the processed list and start the campaign. Sending continues on the server if your browser disconnects.</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Email History */}
          <Card className="border-0 shadow-sm ring-1 ring-gray-100 overflow-hidden">
            <CardHeader className="bg-slate-50 border-b border-gray-100 px-5 py-4 flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="h-4 w-4 text-gray-500" /> Recent Campaigns
              </CardTitle>
              <Link
                to="/manual-campaign-history"
                className="text-xs font-semibold text-primary hover:underline"
              >
                View all
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {historyError && (
                <div className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {historyError}
                </div>
              )}
              {emailHistory.length === 0 ? (
                <div className="text-center py-10 px-4">
                  <p className="text-sm text-gray-500 font-medium">No history yet.</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-100 max-h-[600px] overflow-y-auto">
                  {emailHistory.map((entry) => {
                    const successRate = entry.recipientCount > 0 ? (entry.successCount / entry.recipientCount) * 100 : 0;
                    return (
                      <div key={entry.id} className="p-5 hover:bg-slate-50 transition-colors">
                        <div className="flex justify-between items-start mb-2">
                          <h4 className="font-semibold text-gray-900 text-sm line-clamp-2 pr-2">{entry.subject || "(No subject)"}</h4>
                          <span className="text-[10px] uppercase font-bold tracking-wider text-gray-400 shrink-0 whitespace-nowrap mt-1">
                            {new Date(entry.timestamp).toLocaleDateString()}
                          </span>
                        </div>
                        
                        <div className="mb-3">
                          <div className="flex justify-between text-xs font-medium mb-1">
                            <span className="text-gray-600">{entry.recipientCount} emails</span>
                            <span className="text-green-600">{Math.round(successRate)}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div className="h-full bg-green-500" style={{ width: `${successRate}%` }} />
                          </div>
                        </div>

                        <details className="text-xs group">
                          <summary className="font-medium text-primary cursor-pointer hover:underline">View details</summary>
                          <div className="mt-3 space-y-3 bg-white p-3 rounded border border-gray-100 shadow-sm">
                            <div>
                              <p className="font-semibold text-gray-700 mb-1">Recipients ({entry.recipients.length})</p>
                              <div className="max-h-32 overflow-y-auto text-gray-500 space-y-1">
                                {entry.recipients.map((em, i) => <div key={i}>{em}</div>)}
                              </div>
                            </div>
                            {entry.errors.length > 0 && (
                              <div>
                                <p className="font-semibold text-red-700 mb-1">Errors ({entry.errors.length})</p>
                                <div className="max-h-32 overflow-y-auto text-red-600 space-y-1">
                                  {entry.errors.map((err, i) => <div key={i}>{err}</div>)}
                                </div>
                              </div>
                            )}
                          </div>
                        </details>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
