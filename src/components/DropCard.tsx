import { useState } from 'react';
import { Check, Copy, Download, Scissors, Image as ImageIcon } from 'lucide-react';
import type { DropRecord } from '../types';
import { formatRelativeDate } from '../lib/imageUtils';

interface DropCardProps {
  drop: DropRecord;
  onOpen: (drop: DropRecord) => void;
  onCopy: (drop: DropRecord) => Promise<void>;
  onDownload: (drop: DropRecord) => Promise<void>;
  onRemoveBg: (drop: DropRecord) => void;
}

export function DropCard({
  drop,
  onOpen,
  onCopy,
  onDownload,
  onRemoveBg,
}: DropCardProps) {
  const [copied, setCopied] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const isText = drop.type === 'text';
  const isCutout = drop.type === 'cutout';

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (copyBusy) return;
    setCopyBusy(true);
    try {
      await onCopy(drop);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } finally {
      setCopyBusy(false);
    }
  };

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await onDownload(drop);
  };

  const handleRemoveBg = (e: React.MouseEvent) => {
    e.stopPropagation();
    onRemoveBg(drop);
  };

  if (isText) {
    return (
      <article
        onClick={() => onOpen(drop)}
        className="group bg-white border border-[#e5e5e0] rounded-2xl p-6 flex flex-col justify-between min-h-[260px] cursor-pointer transition-colors duration-150 hover:border-[#c8c8c0]"
      >
        <div>
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-display text-lg font-semibold tracking-tight text-[#141413] leading-snug">
              {drop.title}
            </h3>
            <span className="text-xs text-[#6e6e68] whitespace-nowrap shrink-0 pt-1">
              {drop.isMonospace ? 'Code' : 'Text'}
            </span>
          </div>

          <pre
            className={`mt-4 text-[13px] leading-relaxed text-[#2c2c29] whitespace-pre-wrap break-words line-clamp-[9] overflow-hidden ${
              drop.isMonospace
                ? 'font-mono bg-[#f6f6f3] rounded-xl p-3.5 text-[12px]'
                : 'font-sans'
            }`}
          >
            {drop.bodyText}
          </pre>
        </div>

        <div className="mt-5 pt-4 border-t border-[#efefe9] flex items-center justify-between gap-3">
          <div className="text-xs text-[#6e6e68] truncate tabular-nums">
            <span>{drop.ownerName}</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>{formatRelativeDate(drop.createdAtMs)}</span>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            disabled={copyBusy}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1d4ed8] ${
              copied
                ? 'bg-[#1d4ed8] text-white'
                : 'bg-[#f3f3ef] text-[#141413] hover:bg-[#141413] hover:text-white'
            }`}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy text'}</span>
          </button>
        </div>
      </article>
    );
  }

  const imageUrl = drop.previewDataUrl || drop.starterAssetUrl || '';

  return (
    <article
      onClick={() => onOpen(drop)}
      className="group bg-white border border-[#e5e5e0] rounded-2xl overflow-hidden flex flex-col cursor-pointer transition-colors duration-150 hover:border-[#c8c8c0]"
    >
      <div
        className={`relative aspect-[4/3] w-full overflow-hidden ${
          isCutout ? 'checkerboard-bg' : 'bg-[#ecece7]'
        }`}
      >
        {imageUrl && !imgFailed ? (
          <img
            src={imageUrl}
            alt={drop.title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`w-full h-full transition-transform duration-300 ease-out group-hover:scale-[1.02] ${
              isCutout ? 'object-contain p-3' : 'object-cover'
            }`}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[#7a7a74] bg-gradient-to-br from-[#efefea] to-[#e4e4de]">
            <ImageIcon className="w-7 h-7" />
            <span className="text-xs font-medium px-4 text-center truncate max-w-full">
              {drop.title}
            </span>
          </div>
        )}

        {/* Quick hover actions for effortless copying & background removal */}
        <div className="pointer-events-none opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150 absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/70 via-black/30 to-transparent flex items-end justify-end gap-1.5">
          <button
            type="button"
            onClick={handleRemoveBg}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#141413] bg-white/95 rounded-lg hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Remove BG</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            aria-label={`Download ${drop.title}`}
            className="pointer-events-auto inline-flex items-center justify-center p-1.5 text-[#141413] bg-white/95 rounded-lg hover:bg-white transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-[15px] font-semibold tracking-tight text-[#141413] truncate">
            {drop.title}
          </h3>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-[#6e6e68] tabular-nums truncate">
            <span>{isCutout ? 'Cutout PNG' : 'Photo'}</span>
            <span aria-hidden="true">·</span>
            <span>{drop.ownerName}</span>
            <span aria-hidden="true">·</span>
            <span>{formatRelativeDate(drop.createdAtMs)}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          disabled={copyBusy}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1d4ed8] ${
            copied
              ? 'bg-[#1d4ed8] text-white'
              : 'bg-[#f3f3ef] text-[#141413] hover:bg-[#141413] hover:text-white'
          }`}
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
    </article>
  );
}
