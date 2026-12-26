import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Loader2, Search, Scissors, Upload, X } from 'lucide-react';
import type { AppRoute, DropRecord, GalleryFilter } from './types';
import {
  auth,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  PUBLIC_DROPS_PAGE_SIZE,
  deleteDrop,
  fetchFullImageDataUrl,
  fetchPublicDropsCount,
  fetchPublicDropsPage,
  type DropCursor,
} from './lib/dropsService';
import {
  copyImageToClipboard,
  copyTextToClipboard,
  downloadImageAsPng,
  downloadTextFile,
  sanitizeSlugFilename,
  urlToDataUrl,
} from './lib/imageUtils';
import { HERO_FEATURE_IMAGE, STARTER_DROPS } from './lib/starterDrops';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { DropCard } from './components/DropCard';
import { DropDetailModal } from './components/DropDetailModal';
import { UploadComposer } from './components/UploadComposer';
import { CutoutStudio } from './components/CutoutStudio';
import { ToastBanner, type ToastMessage } from './components/ToastBanner';

const FILTER_TABS: Array<{ id: GalleryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'photo', label: 'Photos' },
  { id: 'cutout', label: 'Cutouts' },
  { id: 'text', label: 'Texts' },
];

export default function App() {
  const [route, setRoute] = useState<AppRoute>('gallery');
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'title'>('newest');

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [drops, setDrops] = useState<DropRecord[]>([]);
  const [totalLiveCount, setTotalLiveCount] = useState<number | null>(null);
  const [lastCursor, setLastCursor] = useState<DropCursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingDrops, setLoadingDrops] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const loadingMoreLockRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const [selectedDrop, setSelectedDrop] = useState<DropRecord | null>(null);
  const [studioImageUrl, setStudioImageUrl] = useState<string>(
    STARTER_DROPS[0].starterAssetUrl || '',
  );
  const [studioTitle, setStudioTitle] = useState<string>(
    `${STARTER_DROPS[0].title} cutout`,
  );

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const notify = useCallback((kind: 'success' | 'error', text: string) => {
    const id = Date.now() + Math.random();
    setToast({ id, kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3200);
  }, []);

  // Boot Firebase auth state + connection check
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const parseFriendlyError = (err: unknown, fallback: string) => {
    const msg = err instanceof Error ? err.message : fallback;
    try {
      const parsed = JSON.parse(msg);
      if (parsed?.error) return String(parsed.error);
    } catch {
      // leave as-is
    }
    return msg;
  };

  // Fetch initial page of public drops and exact server count for EVERY visitor (logged in or not)
  const loadPublicBoard = useCallback(async () => {
    setLoadingDrops(true);
    setLoadError(null);
    setLoadMoreError(null);
    loadingMoreLockRef.current = false;

    const [pageResult, countResult] = await Promise.allSettled([
      fetchPublicDropsPage({ pageSize: PUBLIC_DROPS_PAGE_SIZE }),
      fetchPublicDropsCount(),
    ]);

    if (pageResult.status === 'fulfilled') {
      setDrops(pageResult.value.items);
      setLastCursor(pageResult.value.lastDoc);
      setHasMore(pageResult.value.hasMore);
    } else {
      setLoadError(
        parseFriendlyError(pageResult.reason, 'Unable to load shared drops right now.'),
      );
    }

    if (countResult.status === 'fulfilled') {
      setTotalLiveCount(countResult.value);
    } else if (pageResult.status === 'fulfilled' && !pageResult.value.hasMore) {
      setTotalLiveCount(pageResult.value.items.length);
    }

    setLoadingDrops(false);
  }, []);

  const loadNextPage = useCallback(async () => {
    if (loadingMoreLockRef.current || !hasMore || !lastCursor) return;
    loadingMoreLockRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const next = await fetchPublicDropsPage({
        pageSize: PUBLIC_DROPS_PAGE_SIZE,
        cursor: lastCursor,
      });
      setDrops((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const appended = next.items.filter((item) => !seen.has(item.id));
        return appended.length > 0 ? [...prev, ...appended] : prev;
      });
      setLastCursor(next.lastDoc);
      setHasMore(next.hasMore);
    } catch (err) {
      setLoadMoreError(
        parseFriendlyError(err, 'Could not load older uploads. Please try again.'),
      );
    } finally {
      loadingMoreLockRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore, lastCursor]);

  useEffect(() => {
    void loadPublicBoard();
  }, [loadPublicBoard]);

  // Automatically fetch the next batch of 60 uploads as visitors approach the bottom
  useEffect(() => {
    if (route !== 'gallery' && route !== 'texts') return;
    if (!hasMore || loadingDrops || loadingMore || loadMoreError) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadNextPage();
        }
      },
      { rootMargin: '400px 0px' },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [route, hasMore, loadingDrops, loadingMore, loadMoreError, loadNextPage]);

  const handleSignIn = useCallback(async () => {
    try {
      await signInWithGoogle();
      notify('success', 'Signed in with Google.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled.';
      if (!msg.includes('popup-closed-by-user')) {
        notify('error', 'Could not complete Google sign-in.');
      }
    }
  }, [notify]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutUser();
      notify('success', 'Signed out.');
    } catch {
      notify('error', 'Could not sign out.');
    }
  }, [notify]);

  const handleNavigate = (next: AppRoute) => {
    setRoute(next);
    if (next === 'texts') {
      setFilter('text');
    } else if (next === 'gallery' && filter === 'text') {
      setFilter('all');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Show starter examples right away when the live board is empty, or tucked after all live pages load
  const showStarterExamples = drops.length === 0 || !hasMore;

  const combinedDrops = useMemo(() => {
    return showStarterExamples ? [...drops, ...STARTER_DROPS] : drops;
  }, [drops, showStarterExamples]);

  const galleryPhotos = useMemo(() => {
    return combinedDrops.filter((d) => d.type === 'photo' || d.type === 'cutout');
  }, [combinedDrops]);

  const activeFilter: GalleryFilter = route === 'texts' ? 'text' : filter;

  const filteredDrops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = combinedDrops.filter((item) => {
      if (activeFilter !== 'all' && item.type !== activeFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.bodyText.toLowerCase().includes(q) ||
        item.ownerName.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
    if (sortBy === 'title') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return [...list].sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [activeFilter, combinedDrops, searchQuery, sortBy]);

  const handleCopyDrop = async (drop: DropRecord) => {
    try {
      if (drop.type === 'text') {
        await copyTextToClipboard(drop.bodyText);
        notify('success', 'Text copied to clipboard.');
      } else {
        const src = await fetchFullImageDataUrl(drop);
        await copyImageToClipboard(src);
        notify('success', 'PNG image copied to clipboard.');
      }
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Clipboard copy is blocked by the browser.',
      );
      throw err;
    }
  };

  const handleDownloadDrop = async (drop: DropRecord) => {
    try {
      const slug = sanitizeSlugFilename(drop.title);
      if (drop.type === 'text') {
        downloadTextFile(drop.bodyText, `${slug}.txt`);
      } else {
        const src = await fetchFullImageDataUrl(drop);
        await downloadImageAsPng(src, `${slug}.png`);
      }
    } catch {
      notify('error', 'Download failed. Please try again.');
    }
  };

  const handleOpenInStudio = async (drop: DropRecord) => {
    try {
      const src = await fetchFullImageDataUrl(drop);
      const dataUrl = await urlToDataUrl(src);
      setStudioImageUrl(dataUrl);
      setStudioTitle(`${drop.title} cutout`);
      setRoute('studio');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      notify('error', 'Could not open image in Cutout Studio.');
    }
  };

  const handleSendUploadToStudio = (dataUrl: string, title: string) => {
    setStudioImageUrl(dataUrl);
    setStudioTitle(title);
    setRoute('studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePublished = (created: DropRecord) => {
    setDrops((prev) => {
      if (prev.some((d) => d.id === created.id)) return prev;
      return [created, ...prev];
    });
    setTotalLiveCount((prev) => (prev === null ? null : prev + 1));
    setRoute(created.type === 'text' ? 'texts' : 'gallery');
    if (created.type === 'photo') setFilter('all');
    if (created.type === 'cutout') setFilter('cutout');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDropUpdated = (updated: DropRecord) => {
    setDrops((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    setSelectedDrop(updated);
  };

  const handleDropDeleted = async (target: DropRecord) => {
    await deleteDrop(target);
    setDrops((prev) => prev.filter((d) => d.id !== target.id));
    setTotalLiveCount((prev) => (prev === null ? null : Math.max(0, prev - 1)));
    notify('success', 'Item deleted.');
  };

  const totalCounts = useMemo(() => {
    return {
      all: combinedDrops.length,
      photo: combinedDrops.filter((d) => d.type === 'photo').length,
      cutout: combinedDrops.filter((d) => d.type === 'cutout').length,
      text: combinedDrops.filter((d) => d.type === 'text').length,
    };
  }, [combinedDrops]);

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#f6f6f3] text-[#141413]">
        <Header
          route={route}
          onNavigate={handleNavigate}
          user={user}
          authReady={authReady}
          onSignIn={() => void handleSignIn()}
          onSignOut={() => void handleSignOut()}
        />

        <main className="flex-1">
          {route === 'upload' && (
            <UploadComposer
              user={user}
              onSignIn={handleSignIn}
              onPublished={handlePublished}
              onSendToStudio={handleSendUploadToStudio}
              onNotify={notify}
            />
          )}

          {route === 'studio' && (
            <CutoutStudio
              initialImageUrl={studioImageUrl}
              initialTitle={studioTitle}
              galleryPhotos={galleryPhotos}
              user={user}
              onSignIn={handleSignIn}
              onPublished={handlePublished}
              onNotify={notify}
            />
          )}

          {(route === 'gallery' || route === 'texts') && (
            <>
              {/* Split Editorial Hero (compact so the shared board appears immediately) */}
              {route === 'gallery' && (
                <section className="max-w-[1360px] mx-auto px-5 md:px-8 pt-10 pb-8">
                  <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.85fr)] gap-8 lg:gap-12 items-stretch">
                    <div className="flex flex-col justify-center py-2">
                      <h1
                        style={{ textWrap: 'balance' }}
                        className="font-display text-[clamp(2.2rem,4vw,3.5rem)] font-semibold tracking-tight leading-[1.06] text-[#141413]"
                      >
                        Upload photos and text. Anyone can view and copy.
                      </h1>
                      <p className="mt-4 text-[15px] md:text-base leading-relaxed text-[#5c5c57] max-w-xl">
                        An open shared board with no login required to browse, copy images, copy notes, or download files — plus a built-in AI background remover for instant PNG cutouts.
                      </p>

                      <div className="mt-7 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleNavigate('upload')}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1d4ed8] rounded-lg hover:bg-[#1e40af] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Upload className="w-4 h-4" />
                          <span>Upload photo or text</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleNavigate('studio')}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#141413] bg-white border border-[#dcdcd6] rounded-lg hover:bg-[#fafaf8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Scissors className="w-4 h-4" />
                          <span>Open Cutout Studio</span>
                        </button>
                      </div>
                    </div>

                    <div className="rounded-2xl overflow-hidden border border-[#e5e5e0] bg-[#e9e9e3] min-h-[240px]">
                      <img
                        src={HERO_FEATURE_IMAGE}
                        alt="Minimalist creative desk with camera, archival photo prints, and cobalt notebook"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover lg:h-full"
                      />
                    </div>
                  </div>
                </section>
              )}

              {/* Shared Board Feed */}
              <section className="max-w-[1360px] mx-auto px-5 md:px-8 pt-4 pb-16">
                {route === 'texts' && (
                  <div className="pt-6 pb-6 border-b border-[#e5e5e0] mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div>
                      <h1 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[#141413]">
                        Shared texts
                      </h1>
                      <p className="mt-1.5 text-sm text-[#5c5c57]">
                        Notes, copy blocks, and code snippets ready to copy in a single click.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleNavigate('upload')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1d4ed8] rounded-lg hover:bg-[#1e40af] transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Share new text</span>
                    </button>
                  </div>
                )}

                {/* Filter & Search Toolbar */}
                <div className="py-4 border-y border-[#e5e5e0] flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    {route === 'gallery' && (
                      <div className="inline-flex items-center p-1 bg-[#eaeae4] rounded-lg">
                        {FILTER_TABS.map((tab) => {
                          const active = filter === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setFilter(tab.id)}
                              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                                active
                                  ? 'bg-white text-[#141413] shadow-sm'
                                  : 'text-[#5c5c57] hover:text-[#141413]'
                              }`}
                            >
                              {tab.label} ({totalCounts[tab.id]})
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <span className="text-xs text-[#6e6e68] tabular-nums">
                      {(() => {
                        const liveTotal = totalLiveCount ?? (hasMore ? null : drops.length);
                        if (liveTotal !== null && liveTotal > 0) {
                          if (hasMore) {
                            return `${liveTotal.toLocaleString()} live uploads · Showing ${drops.length.toLocaleString()}`;
                          }
                          return `${liveTotal.toLocaleString()} live ${liveTotal === 1 ? 'upload' : 'uploads'} · ${STARTER_DROPS.length} starter examples`;
                        }
                        if (drops.length > 0 && hasMore) {
                          return `Showing ${drops.length.toLocaleString()} live uploads`;
                        }
                        return `${STARTER_DROPS.length} starter examples ready to test`;
                      })()}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 w-full md:w-auto">
                    <div className="relative flex-1 md:w-64">
                      <Search className="w-4 h-4 text-[#7a7a74] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search titles, text, labels…"
                        aria-label="Search uploads"
                        className="w-full pl-9 pr-8 py-2 text-sm bg-white border border-[#dcdcd6] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          aria-label="Clear search"
                          onClick={() => setSearchQuery('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7a7a74] hover:text-[#141413] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as 'newest' | 'title')}
                      aria-label="Sort uploads"
                      className="px-3 py-2 text-sm bg-white border border-[#dcdcd6] rounded-lg text-[#141413] focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] cursor-pointer"
                    >
                      <option value="newest">Newest</option>
                      <option value="title">Title A–Z</option>
                    </select>
                  </div>
                </div>

                {loadError && (
                  <div className="mt-6 px-4 py-3 bg-[#fef2f2] border border-[#fecaca] rounded-xl text-sm text-[#991b1b] flex items-center justify-between gap-4">
                    <span>Could not refresh live uploads: {loadError}</span>
                    <button
                      type="button"
                      onClick={() => void loadPublicBoard()}
                      className="text-xs font-medium underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {loadingDrops && drops.length === 0 ? (
                  <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <div
                        key={i}
                        className="bg-white border border-[#e5e5e0] rounded-2xl overflow-hidden animate-pulse"
                      >
                        <div className="aspect-[4/3] bg-[#e9e9e3]" />
                        <div className="p-4 space-y-2">
                          <div className="h-4 w-2/3 bg-[#e9e9e3] rounded" />
                          <div className="h-3 w-1/2 bg-[#efefe9] rounded" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredDrops.length === 0 ? (
                  <div className="mt-12 bg-white border border-[#e5e5e0] rounded-2xl px-6 py-16 text-center">
                    <h2 className="font-display text-xl font-semibold text-[#141413]">
                      No matching items found
                    </h2>
                    <p className="mt-2 text-sm text-[#5c5c57]">
                      {hasMore
                        ? 'Try clearing your search, or load older uploads to keep searching the archive.'
                        : 'Try clearing your search or upload a new photo, cutout, or text snippet.'}
                    </p>
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setFilter('all');
                        }}
                        className="px-4 py-2 text-sm font-medium text-[#141413] bg-[#f3f3ef] rounded-lg hover:bg-[#e5e5de] cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Clear filters
                      </button>
                      {hasMore && (
                        <button
                          type="button"
                          onClick={() => void loadNextPage()}
                          disabled={loadingMore}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[#141413] bg-white border border-[#dcdcd6] rounded-lg hover:bg-[#fafaf8] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{loadingMore ? 'Loading…' : 'Load older uploads'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleNavigate('upload')}
                        className="px-4 py-2 text-sm font-medium text-white bg-[#1d4ed8] rounded-lg hover:bg-[#1e40af] cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Upload now
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                      {filteredDrops.map((drop) => (
                        <DropCard
                          key={drop.id}
                          drop={drop}
                          onOpen={setSelectedDrop}
                          onCopy={handleCopyDrop}
                          onDownload={handleDownloadDrop}
                          onRemoveBg={(item) => void handleOpenInStudio(item)}
                        />
                      ))}
                    </div>

                    {/* Infinite-scroll sentinel, loading row, retry state, and end-of-feed note */}
                    {hasMore && (
                      <div ref={sentinelRef} className="mt-8">
                        {loadingMore ? (
                          <div className="space-y-6">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                              {[0, 1, 2].map((i) => (
                                <div
                                  key={i}
                                  className="bg-white border border-[#e5e5e0] rounded-2xl overflow-hidden animate-pulse"
                                >
                                  <div className="aspect-[4/3] bg-[#e9e9e3]" />
                                  <div className="p-4 space-y-2">
                                    <div className="h-4 w-2/3 bg-[#e9e9e3] rounded" />
                                    <div className="h-3 w-1/2 bg-[#efefe9] rounded" />
                                  </div>
                                </div>
                              ))}
                            </div>
                            <div className="flex items-center justify-center gap-2 text-xs text-[#5c5c57]">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Loading older uploads…</span>
                            </div>
                          </div>
                        ) : loadMoreError ? (
                          <div className="px-4 py-3 bg-[#fef2f2] border border-[#fecaca] rounded-xl text-sm text-[#991b1b] flex flex-wrap items-center justify-between gap-3">
                            <span>{loadMoreError}</span>
                            <button
                              type="button"
                              onClick={() => void loadNextPage()}
                              className="text-xs font-medium underline whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Retry
                            </button>
                          </div>
                        ) : (
                          <div className="flex justify-center pt-2">
                            <button
                              type="button"
                              onClick={() => void loadNextPage()}
                              className="px-4 py-2 text-xs font-medium text-[#141413] bg-white border border-[#dcdcd6] rounded-lg hover:bg-[#fafaf8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Load older uploads
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {!hasMore && drops.length > 0 && !loadingDrops && (
                      <p className="mt-10 text-center text-xs text-[#6e6e68] tabular-nums">
                        All {(totalLiveCount ?? drops.length).toLocaleString()} live{' '}
                        {(totalLiveCount ?? drops.length) === 1 ? 'upload' : 'uploads'} loaded
                      </p>
                    )}
                  </>
                )}
              </section>
            </>
          )}
        </main>

        <footer className="border-t border-[#e5e5e0] bg-[#f6f6f3]">
          <div className="max-w-[1360px] mx-auto px-5 md:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#6e6e68]">
            <span>Dropframe · Public photo &amp; text archive</span>
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => handleNavigate('gallery')}
                className="hover:text-[#141413] transition-colors cursor-pointer"
              >
                Gallery
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('texts')}
                className="hover:text-[#141413] transition-colors cursor-pointer"
              >
                Texts
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('studio')}
                className="hover:text-[#141413] transition-colors cursor-pointer"
              >
                Cutout Studio
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('upload')}
                className="hover:text-[#141413] transition-colors cursor-pointer"
              >
                Upload
              </button>
            </div>
          </div>
        </footer>

        <DropDetailModal
          drop={selectedDrop}
          currentUserId={user?.uid ?? null}
          onClose={() => setSelectedDrop(null)}
          onRemoveBg={(item) => void handleOpenInStudio(item)}
          onDelete={handleDropDeleted}
          onUpdated={handleDropUpdated}
          onNotify={notify}
        />

        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </div>
    </ErrorBoundary>
  );
}
