import { ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as XLSX from 'xlsx';
import { API_CONFIG } from '@/config/api';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { CheckCircle, Clock, Download, Eye, FileText, Loader2, Pause, Pencil, Play, Trash2, Upload, X, XCircle } from 'lucide-react';

type AutomationFile = {
  key: string;
  filename: string;
  name?: string;
  branch?: string;
  college?: string;
  size: number;
  contentType: string;
  lastModified?: string;
  recipientCount?: number;
};

type EmailTemplate = {
  subject: string;
  message: string;
  isHtml: boolean;
  attachments: AutomationFile[];
};

type EmailSchedule = {
  _id: string;
  name: string;
  csvKey: string;
  csvFilename: string;
  branch?: string;
  college?: string;
  daysOfWeek: number[];
  times?: string[];
  time: string;
  timezone: string;
  templateMode: 'shared' | 'custom';
  templateId?: string;
  template: EmailTemplate;
  reportRecipients: string[];
  active: boolean;
};

type RecipientResult = {
  email: string;
  status: 'sent' | 'failed' | 'skipped' | 'pending' | 'retrying';
  error?: string;
};

type EmailRun = {
  _id: string;
  scheduleName: string;
  csvFilename: string;
  scheduledFor: string;
  status: 'running' | 'completed' | 'failed' | 'paused';
  totalRecipients: number;
  successCount: number;
  failedCount: number;
  pendingCount?: number;
  skippedCount: number;
  failureReason?: string;
  reportSent: boolean;
  reportError?: string;
  recipients: RecipientResult[];
};

type AutomationSection = 'lists' | 'templates' | 'schedules' | 'runs';

const AUTOMATION_SECTIONS: { id: AutomationSection; label: string }[] = [
  { id: 'schedules', label: 'Schedules' },
  { id: 'lists', label: 'CSV Files' },
  { id: 'templates', label: 'Email Templates' },
  { id: 'runs', label: 'Automation History' },
];

const WEEKDAYS = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

const emptyTemplate = (): EmailTemplate => ({
  subject: '',
  message: '',
  isHtml: false,
  attachments: [],
});

const formatBytes = (size: number) => {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

export default function EmailAutomation({ embedded = false }: { embedded?: boolean }) {
  const { token, isAuthenticated, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [csvFiles, setCsvFiles] = useState<AutomationFile[]>([]);
  const [csvSearch, setCsvSearch] = useState('');
  const [previewFile, setPreviewFile] = useState<AutomationFile | null>(null);
  const [previewColumns, setPreviewColumns] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<string[][]>([]);
  const [previewTotalRows, setPreviewTotalRows] = useState(0);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const previewRequestId = useRef(0);
  const [pendingCsvFile, setPendingCsvFile] = useState<File | null>(null);
  const [csvName, setCsvName] = useState('');
  const [csvBranch, setCsvBranch] = useState('');
  const [csvCollege, setCsvCollege] = useState('');
  const [csvMetadataEdit, setCsvMetadataEdit] = useState<{
    key: string;
    filename: string;
    name: string;
    branch: string;
    college: string;
  } | null>(null);
  const [templates, setTemplates] = useState<(EmailTemplate & { _id: string; name: string })[]>([]);
  const [templateDraft, setTemplateDraft] = useState<EmailTemplate>(emptyTemplate());
  const [templateName, setTemplateName] = useState('');
  const [editingTemplateId, setEditingTemplateId] = useState('');
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [schedules, setSchedules] = useState<EmailSchedule[]>([]);
  const [runs, setRuns] = useState<EmailRun[]>([]);
  const [automationSection, setAutomationSection] = useState<AutomationSection>('schedules');
  const [editingScheduleId, setEditingScheduleId] = useState('');
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [selectedCsvKey, setSelectedCsvKey] = useState('');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([]);
  const [sendTimes, setSendTimes] = useState(['09:00']);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateMode, setTemplateMode] = useState<'shared' | 'custom'>('shared');
  const [customTemplate, setCustomTemplate] = useState<EmailTemplate>(emptyTemplate());
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  const handleAutomationTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    currentSection: AutomationSection,
  ) => {
    const currentIndex = AUTOMATION_SECTIONS.findIndex(section => section.id === currentSection);
    let targetIndex: number | undefined;
    if (event.key === 'ArrowRight') targetIndex = (currentIndex + 1) % AUTOMATION_SECTIONS.length;
    if (event.key === 'ArrowLeft') targetIndex = (currentIndex - 1 + AUTOMATION_SECTIONS.length) % AUTOMATION_SECTIONS.length;
    if (event.key === 'Home') targetIndex = 0;
    if (event.key === 'End') targetIndex = AUTOMATION_SECTIONS.length - 1;
    if (targetIndex === undefined) return;

    event.preventDefault();
    const targetSection = AUTOMATION_SECTIONS[targetIndex].id;
    setAutomationSection(targetSection);
    document.getElementById(`automation-tab-${targetSection}`)?.focus();
  };
  const matchingCsvFiles = csvFiles.filter(file => (
    `${file.name} ${file.branch} ${file.college} ${file.filename}`
      .toLowerCase()
      .includes(csvSearch.trim().toLowerCase())
  ));

  const apiRequest = useCallback(async (path: string, options: RequestInit = {}) => {
    const response = await fetch(`${API_CONFIG.ENDPOINTS.EMAIL_AUTOMATION}${path}`, {
      ...options,
      headers: {
        ...(options.headers || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (response.status === 401) {
      logout();
      navigate('/login');
      throw new Error('Your session expired. Please sign in again.');
    }

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || `Request failed with status ${response.status}.`);
    }
    return data.data;
  }, [token, logout, navigate]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [csv, templateData, scheduleData, runData] = await Promise.all([
        apiRequest('/files?kind=csv'),
        apiRequest('/templates'),
        apiRequest('/schedules'),
        apiRequest('/runs'),
      ]);
      setCsvFiles(csv);
      setTemplates(templateData);
      setSelectedTemplateId(current => (
        templateData.some((template: { _id: string }) => template._id === current)
          ? current
          : templateData[0]?._id || ''
      ));
      setSchedules(scheduleData);
      setRuns(runData);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Failed to load automation data.');
    } finally {
      setLoading(false);
    }
  }, [apiRequest]);

  useEffect(() => {
    if (!isAuthenticated || !isAdmin) {
      navigate('/login');
      return;
    }
    loadData();
  }, [isAuthenticated, isAdmin, navigate, loadData]);

  const uploadFile = async (
    event: ChangeEvent<HTMLInputElement>,
    kind: 'csv' | 'attachment',
    target: 'draft' | 'custom' = 'draft',
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (kind === 'csv') {
      setPendingCsvFile(file);
      setCsvName(file.name.replace(/\.csv$/i, ''));
      setCsvBranch('');
      setCsvCollege('');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('kind', 'attachment');
      const uploaded = await apiRequest('/files', { method: 'POST', body: formData });
      const updateTemplate = target === 'draft' ? setTemplateDraft : setCustomTemplate;
      updateTemplate(current => ({
        ...current,
        attachments: [...current.attachments, uploaded],
      }));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'File upload failed.');
    } finally {
      setSaving(false);
    }
  };

  const saveCsvUpload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pendingCsvFile) return;

    setSaving(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', pendingCsvFile);
      formData.append('kind', 'csv');
      formData.append('name', csvName);
      formData.append('branch', csvBranch);
      formData.append('college', csvCollege);
      const uploaded = await apiRequest('/files', { method: 'POST', body: formData });
      setCsvFiles(current => [uploaded, ...current]);
      setSelectedCsvKey(uploaded.key);
      setCsvSearch('');
      setPendingCsvFile(null);
      setCsvName('');
      setCsvBranch('');
      setCsvCollege('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'CSV upload failed.');
    } finally {
      setSaving(false);
    }
  };

  const editCsvMetadata = (file: AutomationFile) => {
    setCsvMetadataEdit({
      key: file.key,
      filename: file.filename,
      name: file.name || file.filename.replace(/\.csv$/i, ''),
      branch: file.branch || '',
      college: file.college || '',
    });
  };

  const saveCsvMetadata = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!csvMetadataEdit) return;

    setSaving(true);
    setError('');
    try {
      const updated = await apiRequest('/files/metadata', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(csvMetadataEdit),
      });
      setCsvFiles(current => current.map(file => (
        file.key === updated.key ? { ...file, ...updated } : file
      )));
      setCsvMetadataEdit(null);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not update CSV details.');
    } finally {
      setSaving(false);
    }
  };

  const saveTemplate = async () => {
    setSaving(true);
    setError('');
    try {
      const template = await apiRequest(editingTemplateId ? `/templates/${editingTemplateId}` : '/templates', {
        method: editingTemplateId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...templateDraft, name: templateName }),
      });
      setTemplates(current => [
        template,
        ...current.filter(item => item._id !== template._id),
      ]);
      setSelectedTemplateId(template._id);
      setEditingTemplateId(template._id);
      setTemplateName(template.name);
      setTemplateDraft(template);
      setTemplateDialogOpen(false);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not save template.');
    } finally {
      setSaving(false);
    }
  };

  const resetTemplateForm = () => {
    setEditingTemplateId('');
    setTemplateName('');
    setTemplateDraft(emptyTemplate());
  };

  const startNewTemplate = () => {
    resetTemplateForm();
    setTemplateDialogOpen(true);
  };

  const editTemplate = (template: EmailTemplate & { _id: string; name: string }) => {
    setEditingTemplateId(template._id);
    setTemplateName(template.name);
    setTemplateDraft({
      subject: template.subject,
      message: template.message,
      isHtml: template.isHtml,
      attachments: template.attachments,
    });
    setTemplateDialogOpen(true);
  };

  const deleteTemplate = async (template: EmailTemplate & { _id: string; name: string }) => {
    if (!window.confirm(`Delete the "${template.name}" template?`)) return;
    setError('');
    try {
      await apiRequest(`/templates/${template._id}`, { method: 'DELETE' });
      if (editingTemplateId === template._id) {
        resetTemplateForm();
        setTemplateDialogOpen(false);
      }
      await loadData();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not delete template.');
    }
  };

  const saveAutomation = async (event: React.FormEvent) => {
    event.preventDefault();
    if (daysOfWeek.length === 0) {
      setError('Choose at least one weekday for this automation.');
      return;
    }
    if (
      sendTimes.length === 0
      || new Set(sendTimes).size !== sendTimes.length
      || sendTimes.some(time => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    ) {
      setError('Choose one or more different valid send times.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const path = editingScheduleId ? `/schedules/${editingScheduleId}` : '/schedules';
      await apiRequest(path, {
        method: editingScheduleId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          csvKey: selectedCsvKey,
          daysOfWeek,
          times: sendTimes,
          timezone,
          templateMode,
          templateId: templateMode === 'shared' ? selectedTemplateId : undefined,
          template: templateMode === 'custom' ? customTemplate : undefined,
        }),
      });
      setEditingScheduleId('');
      setSelectedCsvKey('');
      setDaysOfWeek([]);
      setCustomTemplate(emptyTemplate());
      setScheduleDialogOpen(false);
      await loadData();
    } catch (requestError) {
      setError(requestError instanceof Error
        ? requestError.message
        : `Could not ${editingScheduleId ? 'update' : 'create'} automation.`);
    } finally {
      setSaving(false);
    }
  };

  const cancelScheduleEdit = () => {
    setEditingScheduleId('');
    setSelectedCsvKey('');
    setDaysOfWeek([]);
    setSendTimes(['09:00']);
    setTemplateMode('shared');
    setCustomTemplate(emptyTemplate());
    setScheduleDialogOpen(false);
    setError('');
  };

  const startNewSchedule = () => {
    setEditingScheduleId('');
    setCsvSearch('');
    setSelectedCsvKey('');
    setDaysOfWeek([]);
    setSendTimes(['09:00']);
    setTemplateMode('shared');
    setCustomTemplate(emptyTemplate());
    setError('');
    setScheduleDialogOpen(true);
  };

  const editSchedule = (schedule: EmailSchedule) => {
    setEditingScheduleId(schedule._id);
    setCsvSearch('');
    setSelectedCsvKey(schedule.csvKey);
    setDaysOfWeek([...schedule.daysOfWeek]);
    setSendTimes(schedule.times?.length ? [...schedule.times] : [schedule.time]);
    setTemplateMode(schedule.templateMode);
    setSelectedTemplateId(schedule.templateId || '');
    setCustomTemplate(schedule.template || emptyTemplate());
    setError('');
    setScheduleDialogOpen(true);
  };

  const toggleSchedule = async (schedule: EmailSchedule) => {
    setError('');
    try {
      await apiRequest(`/schedules/${schedule._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !schedule.active }),
      });
      await loadData();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not update automation.');
    }
  };

  const deleteSchedule = async (schedule: EmailSchedule) => {
    if (!window.confirm(`Delete the "${schedule.name}" automation? Its run history will be retained.`)) return;
    setError('');
    try {
      await apiRequest(`/schedules/${schedule._id}`, { method: 'DELETE' });
      if (editingScheduleId === schedule._id) cancelScheduleEdit();
      await loadData();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not delete automation.');
    }
  };

  const downloadCsv = async (file: AutomationFile) => {
    setError('');
    try {
      const response = await fetch(
        `${API_CONFIG.ENDPOINTS.EMAIL_AUTOMATION}/files/${encodeURIComponent(file.key)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      );
      if (!response.ok) throw new Error(`Download failed with status ${response.status}.`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not download CSV.');
    }
  };

  const viewCsv = async (file: AutomationFile) => {
    const requestId = ++previewRequestId.current;
    setPreviewFile(file);
    setPreviewColumns([]);
    setPreviewRows([]);
    setPreviewTotalRows(0);
    setPreviewError('');
    setPreviewLoading(true);
    try {
      const response = await fetch(
        `${API_CONFIG.ENDPOINTS.EMAIL_AUTOMATION}/files/${encodeURIComponent(file.key)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      );
      if (!response.ok) throw new Error(`Preview failed with status ${response.status}.`);
      const workbook = XLSX.read(await response.text(), { type: 'string' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) throw new Error('This CSV file has no data to preview.');

      const parsedRows = XLSX.utils.sheet_to_json<string[]>(firstSheet, {
        header: 1,
        raw: false,
        defval: '',
      });
      if (requestId !== previewRequestId.current) return;
      const columns = (parsedRows[0] || []).map(value => String(value));
      const dataRows = parsedRows.slice(1);
      setPreviewColumns(columns);
      setPreviewRows(dataRows.slice(0, 20).map(row => columns.map((_, index) => String(row[index] ?? ''))));
      setPreviewTotalRows(dataRows.length);
    } catch (requestError) {
      if (requestId === previewRequestId.current) {
        setPreviewError(requestError instanceof Error ? requestError.message : 'Could not preview CSV.');
      }
    } finally {
      if (requestId === previewRequestId.current) setPreviewLoading(false);
    }
  };

  const closeCsvPreview = (open: boolean) => {
    if (open) return;
    previewRequestId.current += 1;
    setPreviewFile(null);
    setPreviewLoading(false);
    setPreviewError('');
  };

  const updateTemplate = (
    target: 'draft' | 'custom',
    field: keyof EmailTemplate,
    value: string | boolean,
  ) => {
    const update = target === 'draft' ? setTemplateDraft : setCustomTemplate;
    update(current => ({ ...current, [field]: value }));
  };

  const removeAttachment = (target: 'draft' | 'custom', key: string) => {
    const update = target === 'draft' ? setTemplateDraft : setCustomTemplate;
    update(current => ({
      ...current,
      attachments: current.attachments.filter(attachment => attachment.key !== key),
    }));
  };

  const templateFields = (target: 'draft' | 'custom', template: EmailTemplate) => (
    <div className="space-y-4">
      <div>
        <Label>Subject</Label>
        <Input
          className="mt-1"
          value={template.subject}
          maxLength={200}
          onChange={event => updateTemplate(target, 'subject', event.target.value)}
          placeholder="Email subject"
        />
      </div>
      <div>
        <Label>Message body</Label>
        <Textarea
          className="mt-1 min-h-40"
          value={template.message}
          maxLength={5000}
          onChange={event => updateTemplate(target, 'message', event.target.value)}
          placeholder="Email message"
        />
      </div>
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={template.isHtml}
          onChange={event => updateTemplate(target, 'isHtml', event.target.checked)}
        />
        Treat message body as HTML
      </label>
      <div>
        <Label>Attachments (optional)</Label>
        <input
          type="file"
          accept="image/*,.pdf,.doc,.docx"
          className="mt-2 block w-full text-sm"
          disabled={saving}
          onChange={event => uploadFile(event, 'attachment', target)}
        />
        {template.attachments.length > 0 && (
          <ul className="mt-2 space-y-1">
            {template.attachments.map(attachment => (
              <li key={attachment.key} className="flex items-center justify-between text-sm text-gray-600">
                <span>{attachment.filename} ({formatBytes(attachment.size)})</span>
                <button
                  type="button"
                  className="text-red-600 hover:underline"
                  onClick={() => removeAttachment(target, attachment.key)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );

  if (loading) {
    return <div className="flex items-center justify-center py-16"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {!embedded && <div>
        <h1 className="text-2xl font-bold text-gray-900">Bulk Email Automation</h1>
        <p className="mt-1 text-sm text-gray-500">Save labeled recipient lists, create email templates, and schedule sends.</p>
      </div>}
      {embedded && <div>
        <h1 className="text-2xl font-bold text-gray-900">Automate email</h1>
        <p className="mt-1 text-sm text-gray-500">Manage recipient lists, templates, schedules, and delivery reports in separate sections.</p>
      </div>}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div role="tablist" aria-label="Email automation sections" className="flex flex-wrap gap-2 rounded-xl border bg-white p-2 shadow-sm">
        {AUTOMATION_SECTIONS.map(section => (
          <Button
            key={section.id}
            type="button"
            role="tab"
            id={`automation-tab-${section.id}`}
            aria-selected={automationSection === section.id}
            aria-controls={`automation-panel-${section.id}`}
            tabIndex={automationSection === section.id ? 0 : -1}
            variant={automationSection === section.id ? 'default' : 'outline'}
            onClick={() => setAutomationSection(section.id)}
            onKeyDown={event => handleAutomationTabKeyDown(event, section.id)}
          >
            {section.label}
            {section.id === 'schedules' && <span className="ml-2 text-xs opacity-75">{schedules.length}</span>}
            {section.id === 'runs' && <span className="ml-2 text-xs opacity-75">{runs.length}</span>}
          </Button>
        ))}
      </div>

      <section hidden={automationSection !== 'lists'} role="tabpanel" id="automation-panel-lists" aria-labelledby="automation-tab-lists" className="space-y-6">
      <Card>
        <CardHeader><CardTitle>CSV Files</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-gray-600">Upload a new list or search for CSV files already stored in MinIO.</p>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-primary">
            <Upload className="h-4 w-4" /> Upload a new CSV
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              disabled={saving}
              onChange={event => uploadFile(event, 'csv')}
            />
          </label>
          {pendingCsvFile && (
            <form onSubmit={saveCsvUpload} className="space-y-3 rounded-lg border bg-gray-50 p-4">
              <p className="text-sm font-medium">Add details for {pendingCsvFile.name}</p>
              <div>
                <Label>List name</Label>
                <Input
                  className="mt-1"
                  value={csvName}
                  onChange={event => setCsvName(event.target.value)}
                  maxLength={100}
                  required
                  placeholder="e.g. 2026 Computer Science graduates"
                />
                <p className="mt-1 text-xs text-gray-500">Defaults to the uploaded filename; you can change it.</p>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <Label>Branch (optional)</Label>
                  <Input
                    className="mt-1"
                    value={csvBranch}
                    onChange={event => setCsvBranch(event.target.value)}
                    maxLength={100}
                    placeholder="e.g. Computer Science"
                  />
                </div>
                <div>
                  <Label>College (optional)</Label>
                  <Input
                    className="mt-1"
                    value={csvCollege}
                    onChange={event => setCsvCollege(event.target.value)}
                    maxLength={150}
                    placeholder="e.g. Example College"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="submit" disabled={saving || !csvName.trim()}>
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Save CSV list
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setPendingCsvFile(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
          <Input
            value={csvSearch}
            onChange={event => setCsvSearch(event.target.value)}
            placeholder="Search lists by name, branch, or college"
            aria-label="Search recipient CSV lists"
          />
          <div className="divide-y rounded-lg border">
            {matchingCsvFiles.length === 0 ? (
              <p className="p-4 text-sm text-gray-500">
                {csvFiles.length ? 'No saved lists match that search.' : 'No CSV lists uploaded yet.'}
              </p>
            ) : matchingCsvFiles.map(file => (
              <div key={file.key} className="flex items-center justify-between gap-3 p-3">
                <div className="flex min-w-0 items-center gap-3">
                  <FileText className="h-5 w-5 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{file.name}</p>
                    <p className="truncate text-xs text-gray-500">
                      {[file.branch, file.college, file.filename].filter(Boolean).join(' · ')} · {formatBytes(file.size)}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => viewCsv(file)}>
                    <Eye className="mr-1 h-4 w-4" /> View
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => editCsvMetadata(file)}>
                    <Pencil className="mr-1 h-4 w-4" /> Edit
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => downloadCsv(file)}>
                    <Download className="mr-1 h-4 w-4" /> Download
                  </Button>
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-gray-500">CSV must have an <code>email</code> column; up to 5,000 rows per file.</p>
        </CardContent>
      </Card>
      </section>

      <DialogPrimitive.Root
        open={Boolean(csvMetadataEdit)}
        onOpenChange={open => {
          if (!open) setCsvMetadataEdit(null);
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
          <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 w-[95vw] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-white p-5 shadow-xl">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <DialogPrimitive.Title className="text-lg font-semibold">Edit recipient list details</DialogPrimitive.Title>
                <DialogPrimitive.Description className="text-sm text-gray-500">
                  Update the searchable name, branch, and college for {csvMetadataEdit?.filename}.
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close asChild>
                <Button type="button" variant="ghost" size="sm" aria-label="Close recipient list editor">
                  <X className="h-4 w-4" />
                </Button>
              </DialogPrimitive.Close>
            </div>
            {csvMetadataEdit && (
              <form onSubmit={saveCsvMetadata} className="space-y-4">
                <div>
                  <Label>List name</Label>
                  <Input
                    className="mt-1"
                    value={csvMetadataEdit.name}
                    onChange={event => setCsvMetadataEdit(current => current && ({ ...current, name: event.target.value }))}
                    maxLength={100}
                    required
                  />
                </div>
                <div>
                  <Label>Branch (optional)</Label>
                  <Input
                    className="mt-1"
                    value={csvMetadataEdit.branch}
                    onChange={event => setCsvMetadataEdit(current => current && ({ ...current, branch: event.target.value }))}
                    maxLength={100}
                  />
                </div>
                <div>
                  <Label>College (optional)</Label>
                  <Input
                    className="mt-1"
                    value={csvMetadataEdit.college}
                    onChange={event => setCsvMetadataEdit(current => current && ({ ...current, college: event.target.value }))}
                    maxLength={150}
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={saving || !csvMetadataEdit.name.trim()}>
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    Save changes
                  </Button>
                  <Button type="button" variant="outline" disabled={saving} onClick={() => setCsvMetadataEdit(null)}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <section hidden={automationSection !== 'templates'} role="tabpanel" id="automation-panel-templates" aria-labelledby="automation-tab-templates" className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <CardTitle>Email Templates</CardTitle>
            <p className="mt-1 text-sm text-gray-500">Manage templates used by scheduled emails.</p>
          </div>
          <Button type="button" onClick={startNewTemplate}>New template</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {templates.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-gray-500">
              No templates yet. Create one to use it in an automation.
            </p>
          ) : templates.map(template => (
            <div key={template._id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{template.name}</p>
                <p className="truncate text-xs text-gray-500">{template.subject}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => editTemplate(template)}>Edit</Button>
                <Button type="button" variant="outline" size="sm" aria-label={`Delete ${template.name}`} onClick={() => deleteTemplate(template)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
          <p className="text-xs text-gray-500">
            Editing a shared template updates future runs. CSV-specific templates remain saved with their automation.
          </p>
        </CardContent>
      </Card>
      </section>

      <DialogPrimitive.Root open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
          <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[95vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-white p-5 shadow-xl">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <DialogPrimitive.Title className="text-lg font-semibold">
                  {editingTemplateId ? 'Edit email template' : 'New email template'}
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="text-sm text-gray-500">
                  Save a reusable message for your email automations.
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close asChild>
                <Button type="button" variant="ghost" size="sm" aria-label="Close template form">
                  <X className="h-4 w-4" />
                </Button>
              </DialogPrimitive.Close>
            </div>
            <div className="space-y-4">
              <div>
                <Label>Template name</Label>
                <Input
                  className="mt-1"
                  value={templateName}
                  onChange={event => setTemplateName(event.target.value)}
                  maxLength={100}
                  placeholder="e.g. Candidate follow-up"
                />
              </div>
              {templateFields('draft', templateDraft)}
              <div className="flex flex-wrap gap-2">
                <Button onClick={saveTemplate} disabled={saving || !templateName.trim()}>
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {editingTemplateId ? 'Update template' : 'Save template'}
                </Button>
                <Button type="button" variant="outline" onClick={() => setTemplateDialogOpen(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <section hidden={automationSection !== 'schedules'} role="tabpanel" id="automation-panel-schedules" aria-labelledby="automation-tab-schedules" className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <CardTitle>Scheduled automations</CardTitle>
            <p className="mt-1 text-sm text-gray-500">Review and manage your existing email schedules.</p>
          </div>
          <Button type="button" className="w-full sm:w-auto" onClick={startNewSchedule}>
            <Clock className="mr-2 h-4 w-4" /> Schedule new email automation
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {schedules.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-gray-500">
              No automations configured yet. Create one to get started.
            </p>
          ) : schedules.map(schedule => (
            <div key={schedule._id} className="flex flex-col gap-3 rounded-lg border p-4 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{schedule.name}</p>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${schedule.active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>
                    {schedule.active ? 'Active' : 'Paused'}
                  </span>
                </div>
                <p className="text-sm text-gray-600">
                  {[schedule.branch, schedule.college, schedule.csvFilename].filter(Boolean).join(' · ')} · {schedule.daysOfWeek.map(day => WEEKDAYS.find(item => item.value === day)?.label).join(' / ')} at {(schedule.times?.length ? schedule.times : [schedule.time]).join(', ')} local time
                </p>
                <p className="text-xs text-gray-500">{schedule.templateMode === 'shared' ? 'Shared template' : 'CSV-specific template'}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => editSchedule(schedule)}>
                  <Pencil className="mr-1 h-4 w-4" /> Edit
                </Button>
                <Button variant="outline" size="sm" onClick={() => toggleSchedule(schedule)}>
                  {schedule.active ? <><Pause className="mr-1 h-4 w-4" /> Pause</> : <><Play className="mr-1 h-4 w-4" /> Resume</>}
                </Button>
                <Button variant="outline" size="sm" onClick={() => deleteSchedule(schedule)}>
                  <Trash2 className="mr-1 h-4 w-4" /> Delete
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <DialogPrimitive.Root open={scheduleDialogOpen} onOpenChange={setScheduleDialogOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
          <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[95vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between gap-3">
              <DialogPrimitive.Title className="text-lg font-semibold">
                {editingScheduleId ? 'Edit scheduled automation' : 'Schedule a CSV list'}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close asChild>
                <Button type="button" variant="ghost" size="sm" aria-label="Close schedule form">
                  <X className="h-4 w-4" />
                </Button>
              </DialogPrimitive.Close>
            </div>
      <div>
        <Card className="border-0 shadow-none">
          <CardContent className="p-0">
            <form onSubmit={saveAutomation} className="space-y-5">
            <div>
              <Label>Recipient list</Label>
              <select
                className="mt-1 h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-sm"
                value={selectedCsvKey}
                onChange={event => setSelectedCsvKey(event.target.value)}
                required
              >
                <option value="">Select a saved CSV list</option>
                {matchingCsvFiles.map(file => (
                  <option key={file.key} value={file.key}>
                    {[file.name, file.branch, file.college].filter(Boolean).join(' · ')}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Label>Run on (choose any weekdays)</Label>
              <div className="mt-2 flex flex-wrap gap-2">
                {WEEKDAYS.map(day => {
                  const selected = daysOfWeek.includes(day.value);
                  return (
                    <label key={day.value} className={`cursor-pointer rounded-md border px-3 py-2 text-sm ${selected ? 'border-primary bg-primary/10 text-primary' : 'border-gray-200 text-gray-600'}`}>
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={selected}
                        onChange={() => setDaysOfWeek(current => (
                          selected
                            ? current.filter(value => value !== day.value)
                            : [...current, day.value]
                        ))}
                      />
                      {day.label}
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <div>
                <Label>Send times</Label>
                <div className="mt-1 space-y-2">
                  {sendTimes.map((time, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <Input
                        type="time"
                        value={time}
                        onChange={event => setSendTimes(current => current.map((value, itemIndex) => (
                          itemIndex === index ? event.target.value : value
                        )))}
                        required
                      />
                      {sendTimes.length > 1 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Remove send time ${index + 1}`}
                          onClick={() => setSendTimes(current => current.filter((_, itemIndex) => itemIndex !== index))}
                        >
                          <XCircle className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                  <Button type="button" variant="outline" size="sm" onClick={() => setSendTimes(current => [...current, '12:00'])}>
                    Add another time
                  </Button>
                </div>
              </div>
              <p className="mt-1 text-xs text-gray-500">Each time runs on every selected weekday in your local time zone ({timezone}).</p>
            </div>

            <div>
              <Label>Email template</Label>
              <div className="mt-2 flex gap-5 text-sm">
                <label className="flex items-center gap-2">
                  <input type="radio" checked={templateMode === 'shared'} onChange={() => setTemplateMode('shared')} />
                  Use shared template
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={templateMode === 'custom'} onChange={() => setTemplateMode('custom')} />
                  Use a template for this CSV
                </label>
              </div>
            </div>

            {templateMode === 'shared' && (
              <div>
                <Label>Choose shared template</Label>
                <select
                  className="mt-1 h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-sm"
                  value={selectedTemplateId}
                  onChange={event => setSelectedTemplateId(event.target.value)}
                  required
                >
                  <option value="">Select a saved template</option>
                  {templates.map(template => <option key={template._id} value={template._id}>{template.name}</option>)}
                </select>
                {templates.length === 0 && (
                  <p className="mt-1 text-xs text-amber-700">Save a reusable template above before creating this automation.</p>
                )}
              </div>
            )}

            {templateMode === 'custom' && (
              <div className="rounded-lg border bg-gray-50 p-4">
                {templateFields('custom', customTemplate)}
              </div>
            )}

            <div className="rounded-md bg-blue-50 p-3 text-sm text-blue-800">
              Run reports are saved in this page and emailed to active Careers Admin accounts. Failed recipients are reported without automatic retries.
            </div>
              <div className="flex gap-2">
                <Button type="submit" disabled={saving || !csvFiles.length}>
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Clock className="mr-2 h-4 w-4" />}
                  {editingScheduleId ? 'Save changes' : 'Create automation'}
                </Button>
                {editingScheduleId && (
                  <Button type="button" variant="outline" onClick={cancelScheduleEdit}>
                    Cancel edit
                  </Button>
                )}
                {!editingScheduleId && (
                  <Button type="button" variant="outline" onClick={cancelScheduleEdit}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      </section>

      <section hidden={automationSection !== 'runs'} role="tabpanel" id="automation-panel-runs" aria-labelledby="automation-tab-runs" className="space-y-6">
      <Card>
        <CardHeader><CardTitle>Automation History</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {runs.length === 0 ? (
            <p className="text-sm text-gray-500">Scheduled run reports will appear here.</p>
          ) : runs.map(run => (
            <details key={run._id} className="rounded-lg border p-4">
              <summary className="cursor-pointer list-none">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">{run.scheduleName} <span className="font-normal text-gray-500">· {run.csvFilename}</span></p>
                    <p className="text-xs text-gray-500">{new Date(run.scheduledFor).toLocaleString()}</p>
                  </div>
                  <div className="flex flex-wrap gap-3 text-sm">
                    <span className="text-green-700"><CheckCircle className="mr-1 inline h-4 w-4" />{run.successCount} sent</span>
                    <span className="text-red-700"><XCircle className="mr-1 inline h-4 w-4" />{run.failedCount} failed</span>
                    <span className="text-amber-700"><Clock className="mr-1 inline h-4 w-4" />{run.pendingCount || 0} pending</span>
                    <span className="text-gray-500">{run.skippedCount} skipped</span>
                  </div>
                </div>
              </summary>
              <div className="mt-3 space-y-2 border-t pt-3 text-sm">
                <p>Status: {run.status} · Report emailed: {run.reportSent ? 'Yes' : 'No'}</p>
                {run.failureReason && (
                  <p className={run.status === 'paused' ? 'text-amber-800' : 'text-red-700'}>
                    {run.status === 'paused' ? 'Run paused: ' : 'Run error: '}{run.failureReason}
                  </p>
                )}
                {run.reportError && <p className="text-red-700">Report error: {run.reportError}</p>}
                {run.recipients.filter(result => result.status !== 'sent').length > 0 && (
                  <div className="max-h-56 overflow-y-auto rounded bg-amber-50 p-3 text-amber-900">
                    {run.recipients.filter(result => result.status !== 'sent').map((result, index) => (
                      <p key={`${result.email}-${index}`}>{result.email}: {result.error || result.status}</p>
                    ))}
                  </div>
                )}
              </div>
            </details>
          ))}
        </CardContent>
      </Card>
      </section>

      <DialogPrimitive.Root open={Boolean(previewFile)} onOpenChange={closeCsvPreview}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
          <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[95vw] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border bg-white shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
              <div className="min-w-0">
                <DialogPrimitive.Title className="truncate font-semibold">
                  {previewFile?.name || previewFile?.filename || 'CSV preview'}
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="text-sm text-gray-500">
                  {previewLoading ? 'Loading preview…' : `${previewTotalRows} recipient rows · showing up to 20`}
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close asChild>
                <Button type="button" variant="ghost" size="sm" aria-label="Close CSV preview">
                  <X className="h-4 w-4" />
                </Button>
              </DialogPrimitive.Close>
            </div>
            <div className="min-h-40 flex-1 overflow-auto p-4">
              {previewLoading && (
                <div className="flex h-40 items-center justify-center gap-2 text-sm text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading CSV preview
                </div>
              )}
              {!previewLoading && previewError && (
                <p className="py-12 text-center text-sm text-red-700">{previewError}</p>
              )}
              {!previewLoading && !previewError && previewColumns.length > 0 && (
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="sticky top-0 bg-gray-50">
                    <tr>
                      <th className="border px-3 py-2 font-medium text-gray-500">#</th>
                      {previewColumns.map((column, index) => (
                        <th key={`${column}-${index}`} className="whitespace-nowrap border px-3 py-2 font-semibold">
                          {column || `Column ${index + 1}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row, rowIndex) => (
                      <tr key={rowIndex} className="odd:bg-white even:bg-gray-50">
                        <td className="border px-3 py-2 text-gray-500">{rowIndex + 1}</td>
                        {row.map((value, columnIndex) => (
                          <td key={columnIndex} className="max-w-xs break-all border px-3 py-2">
                            {value || <span className="text-gray-300">—</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {previewRows.length === 0 && (
                      <tr>
                        <td colSpan={previewColumns.length + 1} className="border px-3 py-8 text-center text-gray-500">
                          No recipient rows found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  );
}
