import { Fragment, useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { Building2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Loader2, Mail, MessageSquareText, RefreshCw, Search } from 'lucide-react';
import { API_CONFIG } from '@/config/api';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface ProjectEnquiry {
  _id: string;
  name: string;
  email: string;
  company: string;
  scope: string;
  createdAt: string;
}

interface Pagination {
  page: number;
  total: number;
  totalPages: number;
}

const PAGE_SIZE = 20;

export default function ProjectEnquiries() {
  const { token, isAuthenticated, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const [enquiries, setEnquiries] = useState<ProjectEnquiry[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, total: 0, totalPages: 1 });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchEnquiries = useCallback(async () => {
    if (!isAuthenticated || !isAdmin) {
      navigate('/login');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const response = await fetch(`${API_CONFIG.ENDPOINTS.PROJECT_ENQUIRIES}?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (response.status === 401) {
        logout();
        navigate('/login');
        return;
      }

      const result = await response.json();
      if (!response.ok || !result.success || !Array.isArray(result.data) || !result.pagination) {
        throw new Error(result.error || 'The server returned invalid enquiry data');
      }

      setEnquiries(result.data);
      setPagination(result.pagination);
      setExpandedId(null);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : 'Failed to load project enquiries');
      setEnquiries([]);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, isAdmin, navigate, page, search, token, logout]);

  useEffect(() => {
    const timer = window.setTimeout(fetchEnquiries, search.trim() ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [fetchEnquiries, search]);

  const formatReceivedDate = (date: string) => {
    const parsedDate = new Date(date);
    return Number.isNaN(parsedDate.getTime()) ? 'Unknown date' : format(parsedDate, 'MMM d, yyyy · h:mm a');
  };

  return (
    <div className="space-y-6 px-1">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-700">
              <MessageSquareText className="h-5 w-5" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-gray-900">Trizen Enquiries</h1>
          </div>
          <p className="mt-2 text-sm text-gray-500">
            Project enquiries submitted through the Trizen website.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={fetchEnquiries}
          disabled={loading}
          className="gap-2"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <Card className="overflow-hidden shadow-sm ring-1 ring-gray-100">
        <CardHeader className="flex flex-col gap-4 border-b border-gray-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">All enquiries</CardTitle>
            <CardDescription className="mt-1">
              {pagination.total} {pagination.total === 1 ? 'enquiry' : 'enquiries'} received
            </CardDescription>
          </div>
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search enquiries..."
              aria-label="Search enquiries"
              className="pl-9"
            />
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading enquiries...
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <p className="text-sm text-red-600">{error}</p>
              <Button variant="outline" onClick={fetchEnquiries}>Try again</Button>
            </div>
          ) : enquiries.length === 0 ? (
            <div className="py-16 text-center">
              <MessageSquareText className="mx-auto h-8 w-8 text-gray-300" />
              <p className="mt-3 text-sm font-medium text-gray-700">
                {search.trim() ? 'No enquiries match your search.' : 'No project enquiries yet.'}
              </p>
              <p className="mt-1 text-xs text-gray-400">
                New submissions from the Trizen website will appear here.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-gray-50/70 hover:bg-gray-50/70">
                      <TableHead className="pl-5">Name</TableHead>
                      <TableHead>Company</TableHead>
                      <TableHead>Work email</TableHead>
                      <TableHead>Received</TableHead>
                      <TableHead className="pr-5 text-right">Details</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {enquiries.map((enquiry) => {
                      const expanded = expandedId === enquiry._id;
                      return (
                        <Fragment key={enquiry._id}>
                          <TableRow className="hover:bg-slate-50/70">
                            <TableCell className="pl-5 font-medium text-gray-900">{enquiry.name}</TableCell>
                            <TableCell className="text-gray-600">{enquiry.company || '—'}</TableCell>
                            <TableCell>
                              <a
                                href={`mailto:${enquiry.email}`}
                                className="inline-flex items-center gap-1.5 text-sm text-brand-primary hover:underline"
                              >
                                <Mail className="h-3.5 w-3.5" />
                                {enquiry.email}
                              </a>
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-gray-500">
                              {formatReceivedDate(enquiry.createdAt)}
                            </TableCell>
                            <TableCell className="pr-5 text-right">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setExpandedId(expanded ? null : enquiry._id)}
                                aria-expanded={expanded}
                              >
                                {expanded ? 'Hide' : 'View'}
                                {expanded
                                  ? <ChevronUp className="ml-1 h-4 w-4" />
                                  : <ChevronDown className="ml-1 h-4 w-4" />}
                              </Button>
                            </TableCell>
                          </TableRow>
                          {expanded && (
                            <TableRow className="bg-slate-50/70 hover:bg-slate-50/70">
                              <TableCell colSpan={5} className="px-5 py-5">
                                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_2fr]">
                                  <div className="space-y-3 text-sm">
                                    <p className="flex items-center gap-2 font-medium text-gray-800">
                                      <Mail className="h-4 w-4 text-gray-400" />
                                      <a href={`mailto:${enquiry.email}`} className="text-brand-primary hover:underline">
                                        {enquiry.email}
                                      </a>
                                    </p>
                                    {enquiry.company && (
                                      <p className="flex items-center gap-2 text-gray-600">
                                        <Building2 className="h-4 w-4 text-gray-400" />
                                        {enquiry.company}
                                      </p>
                                    )}
                                    <p className="text-xs text-gray-400">
                                      Received {formatReceivedDate(enquiry.createdAt)}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                                      Project scope
                                    </p>
                                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">
                                      {enquiry.scope}
                                    </p>
                                  </div>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3">
                <p className="text-xs text-gray-500">
                  Page {pagination.page} of {pagination.totalPages}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                    disabled={page <= 1 || loading}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((current) => Math.min(pagination.totalPages, current + 1))}
                    disabled={page >= pagination.totalPages || loading}
                    aria-label="Next page"
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
