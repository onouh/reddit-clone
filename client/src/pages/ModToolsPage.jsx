import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ThinkingOrb } from 'thinking-orbs';
import {
  ArrowLeft,
  Shield,
  Flag,
  Sparkles,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  BookOpen,
  Tag,
  Ban,
  Plus,
  Trash2,
  Loader2,
  RotateCcw,
  ExternalLink,
  Search,
} from 'lucide-react';
import communityApi from '../api/communityApi.js';
import reportApi from '../api/reportApi.js';
import searchApi from '../api/searchApi.js';
import { extractApiError } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import AppShell from '../components/layout/AppShell.jsx';
import Avatar from '../components/common/Avatar.jsx';
import PaginationBar from '../components/post/PaginationBar.jsx';
import { useToast } from '../components/common/Toast.jsx';
import { formatRelativeTime } from '../components/common/formatUtils.js';

const FLAIR_COLORS = [
  '#FF4500',
  '#0045AC',
  '#008A10',
  '#7E53C1',
  '#DB0064',
  '#008985',
  '#C48B00',
  '#576F76',
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,6}$/;
const MAX_RULES = 15;
const MAX_FLAIRS = 20;

function formatProviderLabel(provider) {
  const key = String(provider || '').trim().toLowerCase();
  if (!key) return '';
  if (key.includes('gemini')) return 'Gemini';
  if (key.includes('openai') || key.includes('gpt')) return 'OpenAI';
  if (key.includes('extract') || key.includes('local') || key.includes('fallback')) {
    return 'Local Extractive';
  }
  return provider;
}

function getTargetPostLink(communityName, report) {
  if (!report) return null;
  if (report.targetType === 'Post') {
    const id = report.targetId?._id || report.targetId || report.target?._id || report.target?.id;
    return id ? `/r/${encodeURIComponent(communityName)}/posts/${encodeURIComponent(id)}` : null;
  }
  const postId =
    report.target?.post?._id ||
    report.target?.post ||
    report.targetId?.post?._id ||
    report.targetId?.post ||
    report.postId;
  return postId
    ? `/r/${encodeURIComponent(communityName)}/posts/${encodeURIComponent(postId)}`
    : null;
}

function renderAssistValue(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return '';
}

/**
 * Community Moderator Tools workspace (`/r/:name/mod`):
 * - Reports Queue w/ human-in-the-loop AI Mod-Assist
 * - Rules & Flairs editor
 * - Banned Users management
 */
export function ModToolsPage() {
  const { name } = useParams();
  const { isAuthenticated, isModeratorOf, openAuthModal } = useAuth();
  const { isDark } = useTheme();
  const { toast } = useToast();

  const [community, setCommunity] = useState(null);
  const [loadingCommunity, setLoadingCommunity] = useState(true);
  const [communityError, setCommunityError] = useState('');

  const [tab, setTab] = useState('reports'); // 'reports' | 'settings' | 'bans'

  // Reports state
  const [reportStatusFilter, setReportStatusFilter] = useState('open');
  const [reportPage, setReportPage] = useState(1);
  const [reports, setReports] = useState([]);
  const [reportsPagination, setReportsPagination] = useState(null);
  const [loadingReports, setLoadingReports] = useState(false);
  const [reportsError, setReportsError] = useState('');
  const [assistByReport, setAssistByReport] = useState({});
  const [assistingId, setAssistingId] = useState('');
  const [resolvingId, setResolvingId] = useState('');

  // Rules & Flairs state
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState([]);
  const [flairs, setFlairs] = useState([]);
  const [newRuleTitle, setNewRuleTitle] = useState('');
  const [newRuleDesc, setNewRuleDesc] = useState('');
  const [newFlairText, setNewFlairText] = useState('');
  const [newFlairColor, setNewFlairColor] = useState(FLAIR_COLORS[0]);
  const [savingSettings, setSavingSettings] = useState(false);

  // Bans state
  const [banUsername, setBanUsername] = useState('');
  const [banSuggestions, setBanSuggestions] = useState([]);
  const [banSearching, setBanSearching] = useState(false);
  const [banDropdownOpen, setBanDropdownOpen] = useState(false);
  const [banActiveIndex, setBanActiveIndex] = useState(-1);
  const [banning, setBanning] = useState(false);
  const [unbanning, setUnbanning] = useState('');
  const banComboRef = useRef(null);
  const banSearchReqIdRef = useRef(0);

  const fetchCommunity = useCallback(async () => {
    if (!name) return;
    setLoadingCommunity(true);
    setCommunityError('');
    try {
      const data = await communityApi.getByName(name);
      const comm = data?.community || null;
      setCommunity(comm);
      setDescription(comm?.description || '');
      setRules(
        Array.isArray(comm?.rules)
          ? comm.rules.map((r) => ({ title: r.title || '', description: r.description || '' }))
          : [],
      );
      setFlairs(
        Array.isArray(comm?.flairs)
          ? comm.flairs.map((f) => ({
              text: f.text || '',
              color: HEX_COLOR_RE.test(String(f.color || '')) ? f.color : FLAIR_COLORS[0],
            }))
          : [],
      );
    } catch (err) {
      setCommunity(null);
      setCommunityError(extractApiError(err, 'Community not found.'));
    } finally {
      setLoadingCommunity(false);
    }
  }, [name]);

  const fetchReports = useCallback(async () => {
    if (!name || !isAuthenticated) return;
    setLoadingReports(true);
    setReportsError('');
    try {
      const data = await reportApi.listByCommunity(name, {
        status: reportStatusFilter,
        page: reportPage,
        limit: 15,
      });
      const items = Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.reports)
          ? data.reports
          : [];
      setReports(items);
      setReportsPagination(data?.pagination || null);
    } catch (err) {
      setReports([]);
      setReportsPagination(null);
      setReportsError(extractApiError(err, 'Could not load reports queue.'));
    } finally {
      setLoadingReports(false);
    }
  }, [name, isAuthenticated, reportStatusFilter, reportPage]);

  useEffect(() => {
    setReportPage(1);
  }, [name, reportStatusFilter]);

  useEffect(() => {
    fetchCommunity();
  }, [fetchCommunity]);

  const isViewerMod = Boolean(community && isAuthenticated && isModeratorOf(community));

  useEffect(() => {
    if (isViewerMod && tab === 'reports') {
      fetchReports();
    }
  }, [isViewerMod, tab, fetchReports]);

  const handleRequestAssist = async (reportId) => {
    if (!reportId || assistingId) return;
    setAssistingId(reportId);
    try {
      const data = await reportApi.assist(name, reportId);
      const assist = data?.assist || data?.recommendation || data;
      setAssistByReport((prev) => ({
        ...prev,
        [reportId]: {
          ...assist,
          provider: data?.provider || assist?.provider || null,
          cached: Boolean(data?.cached),
        },
      }));
    } catch (err) {
      toast.error(extractApiError(err, 'Could not generate AI moderation assistance.'));
    } finally {
      setAssistingId('');
    }
  };

  const handleResolveReport = async (reportId, status, resolutionAction) => {
    if (!reportId || resolvingId) return;
    setResolvingId(reportId);
    try {
      await reportApi.resolve(name, reportId, { status, resolutionAction });
      toast.success(
        resolutionAction === 'remove'
          ? 'Content removed & report resolved'
          : status === 'dismissed'
            ? 'Report dismissed'
            : 'Report marked resolved',
      );
      setReports((prev) =>
        prev.filter((r) => String(r._id || r.id) !== String(reportId)),
      );
    } catch (err) {
      toast.error(extractApiError(err, 'Could not update report status.'));
    } finally {
      setResolvingId('');
    }
  };

  const handleAddRule = () => {
    const title = newRuleTitle.trim();
    if (!title) return;
    if (rules.length >= MAX_RULES) {
      toast.error(`Maximum of ${MAX_RULES} rules allowed.`);
      return;
    }
    setRules((prev) => [...prev, { title, description: newRuleDesc.trim() }]);
    setNewRuleTitle('');
    setNewRuleDesc('');
  };

  const handleAddFlair = () => {
    const text = newFlairText.trim();
    if (!text) return;
    if (flairs.length >= MAX_FLAIRS) {
      toast.error(`Maximum of ${MAX_FLAIRS} flairs allowed.`);
      return;
    }
    setFlairs((prev) => [...prev, { text, color: newFlairColor }]);
    setNewFlairText('');
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (savingSettings) return;
    setSavingSettings(true);
    try {
      const cleanedRules = rules
        .map((r) => ({ title: r.title.trim(), description: r.description.trim() }))
        .filter((r) => r.title);
      const cleanedFlairs = flairs
        .map((f) => ({
          text: f.text.trim(),
          color: HEX_COLOR_RE.test(f.color) ? f.color : FLAIR_COLORS[0],
        }))
        .filter((f) => f.text);

      const data = await communityApi.updateSettings(name, {
        description: description.trim(),
        rules: cleanedRules,
        flairs: cleanedFlairs,
      });
      if (data?.community) {
        setCommunity(data.community);
      }
      toast.success('Community settings saved');
    } catch (err) {
      toast.error(extractApiError(err, 'Could not save community settings.'));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleBanUser = async (e) => {
    e.preventDefault();
    const cleaned = banUsername.trim().replace(/^u\//i, '');
    if (!cleaned || banning) return;
    setBanning(true);
    try {
      const data = await communityApi.banUser(name, cleaned);
      if (data?.community) {
        setCommunity(data.community);
      } else {
        await fetchCommunity();
      }
      setBanUsername('');
      setBanSuggestions([]);
      setBanDropdownOpen(false);
      setBanActiveIndex(-1);
      toast.success(`Banned u/${cleaned} from r/${name}`);
    } catch (err) {
      toast.error(extractApiError(err, 'Could not ban user.'));
    } finally {
      setBanning(false);
    }
  };

  const handleUnbanUser = async (username) => {
    if (!username || unbanning) return;
    setUnbanning(username);
    try {
      const data = await communityApi.unbanUser(name, username);
      if (data?.community) {
        setCommunity(data.community);
      } else {
        setCommunity((prev) =>
          prev
            ? {
                ...prev,
                bannedUsers: (prev.bannedUsers || []).filter((u) => {
                  const uName = typeof u === 'object' ? u.username : String(u);
                  return uName.toLowerCase() !== username.toLowerCase();
                }),
                bannedUserDetails: (prev.bannedUserDetails || []).filter(
                  (u) => String(u.username || '').toLowerCase() !== username.toLowerCase(),
                ),
              }
            : prev,
        );
      }
      toast.success(`Unbanned u/${username}`);
    } catch (err) {
      toast.error(extractApiError(err, 'Could not unban user.'));
    } finally {
      setUnbanning('');
    }
  };

  const bannedList = useMemo(
    () =>
      Array.isArray(community?.bannedUserDetails) && community.bannedUserDetails.length > 0
        ? community.bannedUserDetails
        : Array.isArray(community?.bannedUsers)
          ? community.bannedUsers
          : [],
    [community],
  );

  // Close ban autocomplete dropdown when clicking outside
  useEffect(() => {
    const handleOutside = (event) => {
      if (banComboRef.current && !banComboRef.current.contains(event.target)) {
        setBanDropdownOpen(false);
        setBanActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Debounced user search for ban autocomplete
  useEffect(() => {
    if (tab !== 'bans' || !isViewerMod) return undefined;
    const cleaned = banUsername.trim().replace(/^u\//i, '');
    if (!cleaned) {
      setBanSuggestions([]);
      setBanSearching(false);
      setBanActiveIndex(-1);
      return undefined;
    }

    const reqId = ++banSearchReqIdRef.current;
    const timer = window.setTimeout(async () => {
      setBanSearching(true);
      try {
        const data = await searchApi.search({
          q: cleaned,
          type: 'users',
          page: 1,
          limit: 8,
        });
        if (reqId !== banSearchReqIdRef.current) return;
        const rawUsers = Array.isArray(data?.users)
          ? data.users
          : Array.isArray(data?.items)
            ? data.items
            : [];
        const bannedNames = new Set(
          bannedList
            .map((entry) =>
              typeof entry === 'object' && entry !== null
                ? String(entry.username || '').toLowerCase()
                : String(entry || '').toLowerCase(),
            )
            .filter(Boolean),
        );
        const modIds = new Set(
          (Array.isArray(community?.moderators) ? community.moderators : [])
            .map((m) => (typeof m === 'object' && m !== null ? String(m._id || m.id || '') : String(m || '')))
            .filter(Boolean),
        );
        const creatorId =
          community?.creator && typeof community.creator === 'object'
            ? String(community.creator._id || community.creator.id || '')
            : String(community?.creator || '');
        if (creatorId) modIds.add(creatorId);

        const filtered = rawUsers.filter((candidate) => {
          if (!candidate || typeof candidate.username !== 'string') return false;
          const unameLower = candidate.username.toLowerCase();
          const cid = String(candidate._id || candidate.id || '');
          if (bannedNames.has(unameLower)) return false;
          if (cid && modIds.has(cid)) return false;
          return true;
        });
        setBanSuggestions(filtered);
        setBanActiveIndex(-1);
      } catch {
        if (reqId === banSearchReqIdRef.current) {
          setBanSuggestions([]);
        }
      } finally {
        if (reqId === banSearchReqIdRef.current) {
          setBanSearching(false);
        }
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [banUsername, tab, isViewerMod, bannedList, community]);

  const handleSelectBanCandidate = (candidate) => {
    if (!candidate?.username) return;
    setBanUsername(candidate.username);
    setBanDropdownOpen(false);
    setBanActiveIndex(-1);
    setBanSuggestions([]);
  };

  const handleBanInputKeyDown = (event) => {
    if (!banDropdownOpen || banSuggestions.length === 0) {
      if (event.key === 'Escape') {
        setBanDropdownOpen(false);
      }
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setBanActiveIndex((prev) => (prev + 1) % banSuggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setBanActiveIndex((prev) => (prev <= 0 ? banSuggestions.length - 1 : prev - 1));
    } else if (event.key === 'Enter' && banActiveIndex >= 0) {
      event.preventDefault();
      handleSelectBanCandidate(banSuggestions[banActiveIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setBanDropdownOpen(false);
      setBanActiveIndex(-1);
    }
  };

  if (loadingCommunity) {
    return (
      <AppShell wide>
        <div className="space-y-4 py-6" aria-busy="true">
          <div className="shreddit-shimmer h-8 w-56 rounded-full" />
          <div className="shreddit-shimmer h-10 w-80 rounded-full" />
          <div className="shreddit-shimmer h-40 w-full rounded-2xl" />
        </div>
      </AppShell>
    );
  }

  if (communityError || !community) {
    return (
      <AppShell>
        <div
          className="my-8 flex flex-col items-center gap-3 rounded-2xl p-10 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <ShieldAlert className="h-10 w-10" style={{ color: 'var(--danger)' }} />
          <h1 className="text-[20px] font-bold text-text-strong">Community not found</h1>
          <p className="text-[14px] text-text-weak">{communityError}</p>
          <Link
            to="/popular"
            className="shreddit-pill h-10 px-5 text-[14px] text-white"
            style={{ backgroundColor: 'var(--brand-cta)' }}
          >
            Browse Popular
          </Link>
        </div>
      </AppShell>
    );
  }

  if (!isAuthenticated || !isViewerMod) {
    return (
      <AppShell>
        <div
          className="my-8 flex flex-col items-center gap-3 rounded-2xl p-10 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <Shield className="h-10 w-10" style={{ color: 'var(--mod-green)' }} />
          <h1 className="text-[20px] font-bold text-text-strong">Moderator access required</h1>
          <p className="max-w-md text-[14px] text-text-weak">
            Only moderators of r/{community.name} can access this workspace.
          </p>
          <div className="mt-2 flex items-center gap-2">
            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="shreddit-pill h-10 px-5 text-[14px] text-white"
                style={{ backgroundColor: 'var(--brand-cta)' }}
              >
                Log In
              </button>
            )}
            <Link
              to={`/r/${encodeURIComponent(community.name)}`}
              className="shreddit-pill h-10 px-5 text-[14px] hover:bg-bg-hover"
              style={{
                backgroundColor: 'var(--bg-pill)',
                color: 'var(--text-strong)',
              }}
            >
              Back to r/{community.name}
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell wide>
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to={`/r/${encodeURIComponent(community.name)}`}
            aria-label={`Back to r/${community.name}`}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-bg-hover"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--text-strong)',
            }}
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2.2} />
          </Link>
          <Avatar fileId={community.iconFileId} name={community.name} size={36} kind="community" />
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-[22px] font-bold text-text-strong truncate">
              <span>r/{community.name} Mod Tools</span>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                style={{
                  color: 'var(--mod-green)',
                  backgroundColor: 'var(--bg-pill)',
                }}
              >
                <Shield className="h-3 w-3" strokeWidth={2.4} />
                MOD
              </span>
            </h1>
            <p className="text-[12px] text-text-weak">
              Review reports with AI guidance, manage rules &amp; flairs, and moderate members.
            </p>
          </div>
        </div>
      </div>

      {/* Pill Tabs */}
      <div
        className="mb-5 flex flex-wrap items-center gap-2 border-b border-border-weak pb-3"
        role="tablist"
        aria-label="Moderator tools sections"
      >
        {[
          { key: 'reports', label: 'Reports Queue', icon: Flag },
          { key: 'settings', label: 'Rules & Flairs', icon: BookOpen },
          { key: 'bans', label: `Banned Users (${bannedList.length})`, icon: Ban },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.key)}
              className="shreddit-pill h-10 px-4 text-[13px] transition-colors"
              style={{
                backgroundColor: active ? 'var(--bg-selected)' : 'var(--bg-pill)',
                color: active ? 'var(--text-strong)' : 'var(--text-weak)',
              }}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: REPORTS QUEUE */}
      {tab === 'reports' && (
        <section aria-label="Reports queue" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {['open', 'resolved', 'dismissed'].map((statusKey) => {
                const active = reportStatusFilter === statusKey;
                return (
                  <button
                    key={statusKey}
                    type="button"
                    onClick={() => setReportStatusFilter(statusKey)}
                    className="shreddit-pill h-8 px-3 text-[12px] capitalize"
                    style={{
                      backgroundColor: active ? 'var(--btn-primary-bg)' : 'var(--bg-pill)',
                      color: active ? 'var(--btn-primary-text)' : 'var(--text-strong)',
                    }}
                  >
                    {statusKey}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={fetchReports}
              className="shreddit-pill h-8 px-3 text-[12px] hover:bg-bg-hover"
              style={{
                backgroundColor: 'var(--bg-pill)',
                color: 'var(--text-strong)',
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          {loadingReports && (
            <div className="space-y-3" aria-busy="true">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className="shreddit-shimmer h-28 w-full rounded-2xl" />
              ))}
            </div>
          )}

          {!loadingReports && reportsError && (
            <div
              role="alert"
              className="rounded-2xl p-6 text-center text-[14px]"
              style={{
                backgroundColor: 'var(--danger-bg)',
                color: 'var(--danger)',
              }}
            >
              {reportsError}
            </div>
          )}

          {!loadingReports && !reportsError && reports.length === 0 && (
            <div
              className="rounded-2xl p-10 text-center"
              style={{
                backgroundColor: 'var(--bg-weak)',
                border: '1px solid var(--border-weak)',
              }}
            >
              <CheckCircle2
                className="mx-auto h-9 w-9"
                style={{ color: 'var(--mod-green)' }}
              />
              <h2 className="mt-2 text-[17px] font-bold text-text-strong">
                All clear in {reportStatusFilter} reports
              </h2>
              <p className="mt-1 text-[13px] text-text-weak">
                No {reportStatusFilter} reports to review right now.
              </p>
            </div>
          )}

          {!loadingReports && !reportsError && reports.length > 0 && (
            <div className="space-y-3">
              {reports.map((report) => {
                const reportId = String(report._id || report.id);
                const reporterName =
                  typeof report.reporter === 'object' ? report.reporter?.username : '';
                const targetLink = getTargetPostLink(community.name, report);
                const cachedAssist = report.aiAssistCache || null;
                const assist = assistByReport[reportId] || cachedAssist;
                const isAssisting = assistingId === reportId;
                const isResolving = resolvingId === reportId;
                const targetSnippet =
                  report.target?.title ||
                  report.target?.body ||
                  report.targetSnippet ||
                  '';

                return (
                  <article
                    key={reportId}
                    className="rounded-2xl p-4 space-y-3"
                    style={{
                      backgroundColor: 'var(--bg-weak)',
                      border: '1px solid var(--border-default)',
                    }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-[12px]">
                          <span
                            className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                            style={{
                              backgroundColor: 'var(--bg-pill)',
                              color: 'var(--text-strong)',
                            }}
                          >
                            {report.targetType}
                          </span>
                          {reporterName && (
                            <span className="text-text-weak">
                              Reported by{' '}
                              <Link
                                to={`/u/${encodeURIComponent(reporterName)}`}
                                className="font-semibold text-text-strong hover:underline"
                              >
                                u/{reporterName}
                              </Link>
                            </span>
                          )}
                          <span className="text-text-weak">
                            · {formatRelativeTime(report.createdAt)}
                          </span>
                        </div>
                        <p className="text-[14px] font-semibold text-text-strong break-words">
                          Reason: {report.reason}
                        </p>
                        {targetSnippet && (
                          <p className="text-[13px] text-text-weak line-clamp-2 break-words">
                            &ldquo;{targetSnippet}&rdquo;
                          </p>
                        )}
                      </div>

                      {targetLink && (
                        <Link
                          to={targetLink}
                          className="shreddit-pill h-8 shrink-0 px-3 text-[12px] hover:bg-bg-hover"
                          style={{
                            backgroundColor: 'var(--bg-pill)',
                            color: 'var(--link-blue)',
                          }}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          View
                        </Link>
                      )}
                    </div>

                    {/* Human-in-the-loop AI Mod-Assist Recommendation */}
                    {assist && (
                      <div
                        className="rounded-xl p-3 space-y-1.5"
                        style={{
                          backgroundColor: 'var(--bg-page)',
                          border: '1px solid var(--border-weak)',
                        }}
                      >
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1 font-bold text-link-blue uppercase tracking-wide">
                            <Sparkles className="h-3.5 w-3.5" />
                            AI Mod-Assist (Advisory Only)
                          </span>
                          {(assist.suggestedAction || assist.recommendation) && (
                            <span
                              className="rounded-full px-2 py-0.5 font-bold uppercase"
                              style={{
                                backgroundColor: 'var(--bg-pill)',
                                color: 'var(--text-strong)',
                              }}
                            >
                              {renderAssistValue(assist.suggestedAction || assist.recommendation)}
                            </span>
                          )}
                          {assist.confidence && (
                            <span className="text-text-weak">
                              Confidence: {renderAssistValue(assist.confidence)}
                            </span>
                          )}
                          {assist.provider && (
                            <span
                              className="rounded-full px-2 py-0.5 font-semibold"
                              style={{
                                backgroundColor: 'var(--bg-pill)',
                                color: 'var(--link-blue)',
                              }}
                            >
                              {formatProviderLabel(assist.provider)}
                            </span>
                          )}
                        </div>
                        <p className="text-[13px] leading-relaxed text-text-default break-words">
                          {renderAssistValue(
                            assist.rationale || assist.reasoning || assist.summary || assist,
                          )}
                        </p>
                      </div>
                    )}

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleRequestAssist(reportId)}
                        disabled={isAssisting}
                        className="shreddit-pill h-8 px-3 text-[12px] hover:bg-bg-hover disabled:opacity-60"
                        style={{
                          backgroundColor: 'var(--bg-pill)',
                          color: 'var(--link-blue)',
                        }}
                      >
                        {isAssisting ? (
                          <ThinkingOrb
                            state="searching"
                            size={20}
                            theme={isDark ? 'dark' : 'light'}
                            aria-label="Analyzing report"
                          />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        {assist ? 'Re-run AI Assist' : 'AI Mod-Assist'}
                      </button>

                      {reportStatusFilter === 'open' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleResolveReport(reportId, 'resolved', 'remove')}
                            disabled={isResolving}
                            className="shreddit-pill h-8 px-3 text-[12px] text-white disabled:opacity-60"
                            style={{ backgroundColor: 'var(--brand-cta)' }}
                          >
                            {isResolving ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ShieldAlert className="h-3.5 w-3.5" />
                            )}
                            Remove Content
                          </button>

                          <button
                            type="button"
                            onClick={() => handleResolveReport(reportId, 'resolved', 'approve')}
                            disabled={isResolving}
                            className="shreddit-pill h-8 px-3 text-[12px] text-white disabled:opacity-60"
                            style={{ backgroundColor: 'var(--mod-green)' }}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Mark Resolved
                          </button>

                          <button
                            type="button"
                            onClick={() => handleResolveReport(reportId, 'dismissed', 'dismiss')}
                            disabled={isResolving}
                            className="shreddit-pill h-8 px-3 text-[12px] hover:bg-bg-hover disabled:opacity-60"
                            style={{
                              backgroundColor: 'var(--bg-pill)',
                              color: 'var(--text-strong)',
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Dismiss
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
              <PaginationBar
                pagination={reportsPagination}
                onPageChange={(nextPage) => {
                  setReportPage(nextPage);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                disabled={loadingReports}
              />
            </div>
          )}
        </section>
      )}

      {/* TAB 2: RULES & FLAIRS */}
      {tab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="space-y-6 pb-10">
          {/* Description */}
          <section className="shreddit-rail-card space-y-2">
            <label
              htmlFor="mod-community-desc"
              className="text-[14px] font-bold text-text-strong"
            >
              Community Description
            </label>
            <textarea
              id="mod-community-desc"
              rows={3}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full resize-y rounded-2xl px-3.5 py-2.5 text-[14px] text-text-default focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-page)',
                border: '1px solid var(--border-default)',
              }}
            />
          </section>

          {/* Rules Editor */}
          <section className="shreddit-rail-card space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-[15px] font-bold text-text-strong">
                <BookOpen className="h-4 w-4 text-text-weak" />
                Community Rules ({rules.length}/{MAX_RULES})
              </h2>
            </div>

            {rules.length > 0 && (
              <ol className="space-y-2">
                {rules.map((rule, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 rounded-xl p-3"
                    style={{
                      backgroundColor: 'var(--bg-page)',
                      border: '1px solid var(--border-weak)',
                    }}
                  >
                    <span className="mt-0.5 text-[12px] font-bold text-text-weak">
                      {idx + 1}.
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-[13.5px] font-semibold text-text-strong break-words">
                        {rule.title}
                      </div>
                      {rule.description && (
                        <div className="text-[12px] text-text-weak break-words">
                          {rule.description}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove rule ${idx + 1}`}
                      onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                      className="shreddit-icon-btn h-7 w-7 text-text-weak hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ol>
            )}

            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={newRuleTitle}
                onChange={(e) => setNewRuleTitle(e.target.value)}
                maxLength={100}
                placeholder="New rule title"
                className="h-10 rounded-xl px-3 text-[13px] text-text-strong placeholder:text-text-weak focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  border: '1px solid var(--border-default)',
                }}
              />
              <input
                type="text"
                value={newRuleDesc}
                onChange={(e) => setNewRuleDesc(e.target.value)}
                maxLength={300}
                placeholder="Description (optional)"
                className="h-10 rounded-xl px-3 text-[13px] text-text-strong placeholder:text-text-weak focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  border: '1px solid var(--border-default)',
                }}
              />
            </div>
            <button
              type="button"
              onClick={handleAddRule}
              disabled={!newRuleTitle.trim() || rules.length >= MAX_RULES}
              className="shreddit-pill h-8 px-4 text-[12px] hover:bg-bg-hover disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-pill)',
                color: 'var(--text-strong)',
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Rule
            </button>
          </section>

          {/* Flairs Editor */}
          <section className="shreddit-rail-card space-y-4">
            <h2 className="flex items-center gap-2 text-[15px] font-bold text-text-strong">
              <Tag className="h-4 w-4 text-text-weak" />
              Post Flairs ({flairs.length}/{MAX_FLAIRS})
            </h2>

            {flairs.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {flairs.map((flair, idx) => (
                  <span
                    key={`${flair.text}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-full pl-3 pr-1.5 py-1 text-[12px] font-semibold text-white"
                    style={{
                      backgroundColor: HEX_COLOR_RE.test(flair.color)
                        ? flair.color
                        : FLAIR_COLORS[0],
                    }}
                  >
                    <span>{flair.text}</span>
                    <button
                      type="button"
                      aria-label={`Remove flair ${flair.text}`}
                      onClick={() => setFlairs((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-black/20 hover:bg-black/35"
                    >
                      <XCircle className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newFlairText}
                onChange={(e) => setNewFlairText(e.target.value)}
                maxLength={30}
                placeholder="Flair label (e.g. Discussion)"
                className="h-10 min-w-[200px] flex-1 rounded-xl px-3 text-[13px] text-text-strong placeholder:text-text-weak focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  border: '1px solid var(--border-default)',
                }}
              />
              <div className="flex items-center gap-1.5">
                {FLAIR_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Select color ${hex}`}
                    onClick={() => setNewFlairColor(hex)}
                    className="h-6 w-6 rounded-full transition-transform"
                    style={{
                      backgroundColor: hex,
                      transform: newFlairColor === hex ? 'scale(1.18)' : 'scale(1)',
                      boxShadow:
                        newFlairColor === hex ? '0 0 0 2px var(--text-strong)' : 'none',
                    }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={handleAddFlair}
                disabled={!newFlairText.trim() || flairs.length >= MAX_FLAIRS}
                className="shreddit-pill h-9 px-4 text-[12px] hover:bg-bg-hover disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  color: 'var(--text-strong)',
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Flair
              </button>
            </div>
          </section>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="shreddit-pill h-10 px-6 text-[14px] text-white disabled:opacity-60"
              style={{ backgroundColor: 'var(--brand-cta)' }}
            >
              {savingSettings && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: BANNED USERS */}
      {tab === 'bans' && (
        <section aria-label="Banned users" className="space-y-4 pb-10">
          <form onSubmit={handleBanUser} className="shreddit-rail-card flex flex-wrap gap-2">
            <div ref={banComboRef} className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-weak" />
              <input
                type="text"
                role="combobox"
                aria-expanded={banDropdownOpen && banUsername.trim().length > 0}
                aria-controls="ban-user-listbox"
                aria-activedescendant={
                  banDropdownOpen && banActiveIndex >= 0
                    ? `ban-option-${banActiveIndex}`
                    : undefined
                }
                aria-autocomplete="list"
                value={banUsername}
                onChange={(e) => {
                  setBanUsername(e.target.value);
                  setBanDropdownOpen(true);
                }}
                onFocus={() => {
                  if (banUsername.trim()) setBanDropdownOpen(true);
                }}
                onKeyDown={handleBanInputKeyDown}
                autoComplete="off"
                placeholder="Search username to ban (e.g. troll_user)"
                aria-label="Username to ban"
                className="h-10 w-full rounded-full pl-9 pr-4 text-[13px] text-text-strong placeholder:text-text-weak focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  border: '1px solid var(--border-default)',
                }}
              />

              {banDropdownOpen && banUsername.trim().replace(/^u\//i, '').length > 0 && (
                <div
                  id="ban-user-listbox"
                  role="listbox"
                  aria-label="Matching users to ban"
                  className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-64 overflow-y-auto rounded-2xl p-1.5"
                  style={{
                    backgroundColor: 'var(--bg-modal)',
                    border: '1px solid var(--border-default)',
                    boxShadow: 'var(--shadow-popover)',
                  }}
                >
                  {banSearching ? (
                    <div className="flex items-center justify-center gap-2 py-4 text-[12px] text-text-weak">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Searching users...</span>
                    </div>
                  ) : banSuggestions.length === 0 ? (
                    <p className="px-3 py-3 text-center text-[12px] text-text-weak">
                      No matching users found
                    </p>
                  ) : (
                    banSuggestions.map((candidate, idx) => {
                      const active = idx === banActiveIndex;
                      return (
                        <button
                          key={String(candidate._id || candidate.id || candidate.username)}
                          id={`ban-option-${idx}`}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onMouseEnter={() => setBanActiveIndex(idx)}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectBanCandidate(candidate);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--bg-hover)' : 'transparent',
                          }}
                        >
                          <Avatar
                            fileId={candidate.avatarFileId}
                            name={candidate.displayName || candidate.username}
                            size={30}
                            kind="user"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-semibold text-text-strong">
                              u/{candidate.username}
                            </p>
                            {candidate.displayName &&
                              candidate.displayName.toLowerCase() !==
                                candidate.username.toLowerCase() && (
                                <p className="truncate text-[11px] text-text-weak">
                                  {candidate.displayName}
                                </p>
                              )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
            <button
              type="submit"
              disabled={banning || !banUsername.trim()}
              className="shreddit-pill h-10 px-5 text-[13px] text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-cta)' }}
            >
              {banning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Ban className="h-4 w-4" />
              )}
              Ban User
            </button>
          </form>

          {bannedList.length === 0 ? (
            <div
              className="rounded-2xl p-8 text-center text-[14px] text-text-weak"
              style={{
                backgroundColor: 'var(--bg-weak)',
                border: '1px solid var(--border-weak)',
              }}
            >
              No users are currently banned from r/{community.name}.
            </div>
          ) : (
            <ul className="space-y-2">
              {bannedList.map((entry, idx) => {
                const isObj = typeof entry === 'object' && entry !== null;
                const username = isObj ? entry.username || '' : String(entry);
                const key = isObj ? String(entry._id || entry.id || idx) : `${entry}-${idx}`;
                return (
                  <li
                    key={key}
                    className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3"
                    style={{
                      backgroundColor: 'var(--bg-weak)',
                      border: '1px solid var(--border-weak)',
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        fileId={isObj ? entry.avatarFileId : null}
                        name={username}
                        size={32}
                        kind="user"
                      />
                      <span className="text-[14px] font-semibold text-text-strong truncate">
                        u/{username}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={unbanning === username}
                      onClick={() => handleUnbanUser(username)}
                      className="shreddit-pill h-8 px-4 text-[12px] hover:bg-bg-hover disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--bg-pill)',
                        color: 'var(--text-strong)',
                      }}
                    >
                      {unbanning === username ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : null}
                      Unban
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </AppShell>
  );
}

export default ModToolsPage;
