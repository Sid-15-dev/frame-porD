import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  Scissors,
  Trash2,
  X,
  Save,
} from 'lucide-react';
import type { BackdropStyle, DropRecord } from '../types';
import {
  copyImageToClipboard,
  copyTextToClipboard,
  downloadImageAsPng,
  downloadTextFile,
  formatBytes,
  formatRelativeDate,
  parseTagInput,
  sanitizeSlugFilename,
} from '../lib/imageUtils';
import { fetchFullImageDataUrl, updateDropDetails } from '../lib/dropsService';

interface DropDetailModalProps {
  drop: DropRecord | null;
  currentUserId: string | null;
  onClose: () => void;
  onRemoveBg: (drop: DropRecord) => void;
  onDelete: (drop: DropRecord) => Promise<void>;
  onUpdated: (updated: DropRecord) => void;
  onNotify: (kind: 'success' | 'error', text: string) => void;
}

const BACKDROP_CLASS: Record<BackdropStyle, string> = {
  checker: 'checkerboard-bg-lg',
  white: 'bg-white',
  ink: 'bg-[#141413]',
  cobalt: 'bg-[#1d4ed8]',
  sand: 'bg-[#e7e2d5]',
};

const BACKDROP_OPTIONS: Array<{ id: BackdropStyle; label: string; swatch: string }> = [
  { id: 'checker', label: 'Grid', swatch: 'checkerboard-bg' },
  { id: 'white', label: 'White', swatch: 'bg-white border border-[#d6d6d0]' },
  { id: 'ink', label: 'Ink', swatch: 'bg-[#141413]' },
  { id: 'cobalt', label: 'Cobalt', swatch: 'bg-[#1d4ed8]' },
  { id: 'sand', label: 'Sand', swatch: 'bg-[#e7e2d5]' },
];

export function DropDetailModal({
  drop,
  currentUserId,
  onClose,
  onRemoveBg,
  onDelete,
  onUpdated,
  onNotify,
}: DropDetailModalProps) {
  const [fullImageUrl, setFullImageUrl] = useState<string>('');
  const [loadingImage, setLoadingImage] = useState(false);
  const [backdrop, setBackdrop] = useState<BackdropStyle>('checker');
  const [copiedPrimary, setCopiedPrimary] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftMono, setDraftMono] = useState(false);
  const [draftTags, setDraftTags] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!drop) return;
    setEditing(false);
    setConfirmDelete(false);
    setCopiedPrimary(false);
    setCopiedCaption(false);
    setBackdrop(drop.type === 'cutout' ? 'checker' : 'white');
    setDraftTitle(drop.title);
    setDraftBody(drop.bodyText);
    setDraftMono(drop.isMonospace);
    setDraftTags(drop.tags.join(', '));

    if (drop.type !== 'text') {
      const immediate = drop.starterAssetUrl || drop.previewDataUrl || '';
      setFullImageUrl(immediate);
      if (!drop.starterAssetUrl && drop.chunkCount > 0) {
        setLoadingImage(true);
        fetchFullImageDataUrl(drop)
          .then((url) => setFullImageUrl(url))
          .catch(() => onNotify('error', 'Could not load full resolution image. Showing preview.'))
          .finally(() => setLoadingImage(false));
      } else {
        setLoadingImage(false);
      }
    }
  }, [drop, onNotify]);

  useEffect(() => {
    if (!drop) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drop, onClose]);

  if (!drop) return null;

  const isText = drop.type === 'text';
  const isOwner = !drop.isStarter && Boolean(currentUserId) && drop.ownerId === currentUserId;

  const handleCopyPrimary = async () => {
    try {
      if (isText) {
        await copyTextToClipboard(drop.bodyText);
        onNotify('success', 'Text copied to clipboard.');
      } else {
        const src = fullImageUrl || drop.previewDataUrl || drop.starterAssetUrl || '';
        await copyImageToClipboard(src);
        onNotify('success', 'PNG image copied to clipboard.');
      }
      setCopiedPrimary(true);
      setTimeout(() => setCopiedPrimary(false), 1800);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Clipboard copy was blocked by your browser.',
      );
    }
  };

  const handleCopyCaption = async () => {
    try {
      await copyTextToClipboard(drop.bodyText);
      setCopiedCaption(true);
      onNotify('success', 'Note copied to clipboard.');
      setTimeout(() => setCopiedCaption(false), 1800);
    } catch {
      onNotify('error', 'Could not copy note.');
    }
  };

  const handleDownload = async () => {
    try {
      const slug = sanitizeSlugFilename(drop.title);
      if (isText) {
        downloadTextFile(drop.bodyText, `${slug}.txt`);
      } else {
        const src = fullImageUrl || drop.previewDataUrl || drop.starterAssetUrl || '';
        await downloadImageAsPng(src, `${slug}.png`);
      }
    } catch {
      onNotify('error', 'Download failed. Please try again.');
    }
  };

  const handleSaveEdit = async () => {
    if (!draftTitle.trim()) {
      onNotify('error', 'Please enter a title.');
      return;
    }
    if (isText && !draftBody.trim()) {
      onNotify('error', 'Text content cannot be empty.');
      return;
    }
    setSaving(true);
    try {
      const parsedTags = parseTagInput(draftTags);
      await updateDropDetails({
        id: drop.id,
        title: draftTitle.trim(),
        bodyText: draftBody,
        isMonospace: draftMono,
        tags: parsedTags,
      });
      onUpdated({
        ...drop,
        title: draftTitle.trim(),
        bodyText: draftBody,
        isMonospace: draftMono,
        tags: parsedTags,
        updatedAtMs: Date.now(),
      });
      setEditing(false);
      onNotify('success', 'Changes saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    setDeleting(true);
    try {
      await onDelete(drop);
      onClose();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not delete item.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={drop.title}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4 md:p-8"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-h-[90vh] bg-white border border-[#e5e5e0] rounded-2xl overflow-hidden flex flex-col ${
          isText ? 'max-w-3xl' : 'max-w-5xl md:grid md:grid-cols-[minmax(0,1.45fr)_340px]'
        }`}
      >
        {/* Left media / text display */}
        {!isText ? (
          <div className={`relative flex flex-col min-h-[320px] md:min-h-[520px] ${BACKDROP_CLASS[backdrop]}`}>
            <div className="flex-1 flex items-center justify-center p-6 overflow-hidden">
              {fullImageUrl ? (
                <img
                  src={fullImageUrl}
                  alt={drop.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[68vh] w-auto max-w-full object-contain rounded-sm"
                />
              ) : (
                <div className="text-sm text-[#6e6e68]">Loading image…</div>
              )}
            </div>

            <div className="flex items-center justify-between px-4 py-2.5 bg-white/90 backdrop-blur-sm border-t border-[#e5e5e0]">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#5c5c57]">Preview</span>
                <div className="flex items-center gap-1.5">
                  {BACKDROP_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.label}
                      aria-label={`Preview on ${opt.label} background`}
                      onClick={() => setBackdrop(opt.id)}
                      className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${opt.swatch} ${
                        backdrop === opt.id
                          ? 'ring-2 ring-[#1d4ed8] ring-offset-1 scale-105'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>
              {loadingImage && (
                <span className="text-xs text-[#5c5c57]">Loading full resolution…</span>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between px-6 py-4 border-b border-[#e5e5e0]">
            <div className="min-w-0 pr-4">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#141413] truncate">
                {drop.title}
              </h2>
              <div className="mt-1 flex items-center gap-2 text-xs text-[#6e6e68] tabular-nums">
                <span>{drop.isMonospace ? 'Code snippet' : 'Text note'}</span>
                <span aria-hidden="true">·</span>
                <span>{drop.ownerName}</span>
                <span aria-hidden="true">·</span>
                <span>{formatRelativeDate(drop.createdAtMs)}</span>
                <span aria-hidden="true">·</span>
                <span>{drop.bodyText.length.toLocaleString()} chars</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-2 rounded-lg text-[#5c5c57] hover:bg-[#f2f2ed] hover:text-[#141413] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        )}

        {/* Right panel (or body for text modal) */}
        <div className={`flex flex-col overflow-y-auto ${isText ? 'p-6' : 'p-6 border-t md:border-t-0 md:border-l border-[#e5e5e0]'}`}>
          {!isText && (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-xl font-semibold tracking-tight text-[#141413] leading-snug">
                  {drop.title}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#6e6e68] tabular-nums">
                  <span>{drop.type === 'cutout' ? 'Cutout PNG' : 'Photo'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{drop.ownerName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatRelativeDate(drop.createdAtMs)}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#5c5c57] hover:bg-[#f2f2ed] hover:text-[#141413] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          )}

          {editing ? (
            <div className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#5c5c57] mb-1.5">Title</label>
                <input
                  type="text"
                  value={draftTitle}
                  maxLength={120}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#fafaf8] border border-[#dcdcd6] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5c5c57] mb-1.5">
                  {isText ? 'Content' : 'Note'}
                </label>
                <textarea
                  value={draftBody}
                  maxLength={20000}
                  rows={isText ? 10 : 4}
                  onChange={(e) => setDraftBody(e.target.value)}
                  className={`w-full px-3 py-2 text-sm bg-[#fafaf8] border border-[#dcdcd6] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] ${
                    draftMono ? 'font-mono text-xs' : ''
                  }`}
                />
              </div>
              {isText && (
                <label className="inline-flex items-center gap-2 text-xs text-[#3b3b37] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftMono}
                    onChange={(e) => setDraftMono(e.target.checked)}
                    className="rounded border-[#c8c8c0]"
                  />
                  <span>Display as monospace code</span>
                </label>
              )}
              <div>
                <label className="block text-xs font-medium text-[#5c5c57] mb-1.5">
                  Labels (comma-separated)
                </label>
                <input
                  type="text"
                  value={draftTags}
                  onChange={(e) => setDraftTags(e.target.value)}
                  placeholder="design, studio, notes"
                  className="w-full px-3 py-2 text-sm bg-[#fafaf8] border border-[#dcdcd6] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#1d4ed8] rounded-lg hover:bg-[#1e40af] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving…' : 'Save changes'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 text-sm font-medium text-[#5c5c57] hover:text-[#141413] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              {isText ? (
                <pre
                  className={`p-5 rounded-xl border border-[#e5e5e0] text-sm leading-relaxed text-[#1f1f1d] whitespace-pre-wrap break-words max-h-[52vh] overflow-y-auto ${
                    drop.isMonospace ? 'font-mono text-[13px] bg-[#f6f6f3]' : 'font-sans bg-[#fcfcfa]'
                  }`}
                >
                  {drop.bodyText}
                </pre>
              ) : (
                <>
                  {drop.bodyText && (
                    <div className="mt-5">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-xs font-medium text-[#5c5c57]">Note</span>
                        <button
                          type="button"
                          onClick={handleCopyCaption}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1d4ed8] hover:underline cursor-pointer"
                        >
                          {copiedCaption ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedCaption ? 'Copied' : 'Copy note'}</span>
                        </button>
                      </div>
                      <p className="text-sm leading-relaxed text-[#3b3b37] whitespace-pre-wrap">
                        {drop.bodyText}
                      </p>
                    </div>
                  )}

                  <dl className="mt-5 pt-4 border-t border-[#efefe9] grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs">
                    <div>
                      <dt className="text-[#6e6e68]">Dimensions</dt>
                      <dd className="text-[#141413] font-medium tabular-nums mt-0.5">
                        {drop.width && drop.height ? `${drop.width} × ${drop.height} px` : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#6e6e68]">File size</dt>
                      <dd className="text-[#141413] font-medium tabular-nums mt-0.5">
                        {drop.fileSize > 0 ? formatBytes(drop.fileSize) : '—'}
                      </dd>
                    </div>
                  </dl>
                </>
              )}

              {drop.tags.length > 0 && (
                <p className="mt-4 text-xs text-[#6e6e68]">
                  Labels: {drop.tags.join(' · ')}
                </p>
              )}

              {/* Primary actions */}
              <div className={`mt-6 pt-5 border-t border-[#efefe9] flex flex-wrap gap-2.5 ${isText ? 'items-center' : 'flex-col'}`}>
                <button
                  type="button"
                  onClick={handleCopyPrimary}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#1d4ed8] rounded-lg hover:bg-[#1e40af] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedPrimary ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedPrimary ? 'Copied to clipboard' : isText ? 'Copy text' : 'Copy PNG image'}</span>
                </button>

                {!isText && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRemoveBg(drop);
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#141413] bg-[#f3f3ef] rounded-lg hover:bg-[#e7e7e0] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Scissors className="w-4 h-4" />
                    <span>Open in Cutout Studio</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#141413] bg-white border border-[#dcdcd6] rounded-lg hover:bg-[#f6f6f3] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4" />
                  <span>{isText ? 'Download .txt' : 'Download PNG'}</span>
                </button>
              </div>

              {isOwner && (
                <div className="mt-5 pt-4 border-t border-[#efefe9] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5c5c57] hover:text-[#141413] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>

                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#b91c1c] hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#b91c1c]">Remove permanently?</span>
                      <button
                        type="button"
                        onClick={handleDeleteConfirm}
                        disabled={deleting}
                        className="px-2.5 py-1 text-xs font-medium text-white bg-[#dc2626] rounded-md hover:bg-[#b91c1c] cursor-pointer"
                      >
                        {deleting ? 'Deleting…' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="text-xs text-[#5c5c57] hover:text-[#141413] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
