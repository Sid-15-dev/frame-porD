import { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  FileText,
  Image as ImageIcon,
  Scissors,
  Upload,
  X,
} from 'lucide-react';
import type { DropRecord } from '../types';
import { fileToDataUrl, formatBytes, parseTagInput } from '../lib/imageUtils';
import { createImageDrop, createTextDrop } from '../lib/dropsService';

interface UploadComposerProps {
  user: User | null;
  onSignIn: () => Promise<void>;
  onPublished: (drop: DropRecord) => void;
  onSendToStudio: (dataUrl: string, title: string) => void;
  onNotify: (kind: 'success' | 'error', text: string) => void;
}

export function UploadComposer({
  user,
  onSignIn,
  onPublished,
  onSendToStudio,
  onNotify,
}: UploadComposerProps) {
  const [mode, setMode] = useState<'photo' | 'text'>('photo');
  const [dragActive, setDragActive] = useState(false);

  // Photo state
  const [imageDataUrl, setImageDataUrl] = useState<string>('');
  const [imageName, setImageName] = useState('');
  const [imageSize, setImageSize] = useState(0);
  const [photoTitle, setPhotoTitle] = useState('');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoTags, setPhotoTags] = useState('');
  const [isCutoutHint, setIsCutoutHint] = useState(false);

  // Text state
  const [textTitle, setTextTitle] = useState('');
  const [textBody, setTextBody] = useState('');
  const [textMono, setTextMono] = useState(false);
  const [textTags, setTextTags] = useState('');

  const [publishing, setPublishing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSelectedFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      onNotify('error', 'Please choose a PNG, JPG, WebP, or GIF image file.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      onNotify('error', 'Please choose an image smaller than 15 MB.');
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setImageDataUrl(dataUrl);
      setImageName(file.name);
      setImageSize(file.size);
      setIsCutoutHint(file.type === 'image/png');
      if (!photoTitle.trim()) {
        const cleaned = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
        setPhotoTitle(cleaned.slice(0, 80));
      }
    } catch {
      onNotify('error', 'Could not read that image file.');
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await handleSelectedFile(file);
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onNotify('error', 'Please sign in with Google to publish to the public board.');
      return;
    }

    if (mode === 'photo') {
      if (!imageDataUrl) {
        onNotify('error', 'Please select a photo to upload.');
        return;
      }
      if (!photoTitle.trim()) {
        onNotify('error', 'Please add a short title for this photo.');
        return;
      }
      setPublishing(true);
      try {
        const created = await createImageDrop({
          title: photoTitle.trim(),
          caption: photoCaption.trim(),
          tags: parseTagInput(photoTags),
          sourceDataUrl: imageDataUrl,
          type: isCutoutHint ? 'cutout' : 'photo',
        });
        setImageDataUrl('');
        setImageName('');
        setImageSize(0);
        setPhotoTitle('');
        setPhotoCaption('');
        setPhotoTags('');
        setIsCutoutHint(false);
        onPublished(created);
        onNotify('success', 'Photo published publicly for everyone to view and copy.');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Upload failed.');
      } finally {
        setPublishing(false);
      }
      return;
    }

    if (!textTitle.trim()) {
      onNotify('error', 'Please enter a title for your text drop.');
      return;
    }
    if (!textBody.trim()) {
      onNotify('error', 'Please enter text or code to share.');
      return;
    }
    setPublishing(true);
    try {
      const created = await createTextDrop({
        title: textTitle.trim(),
        bodyText: textBody,
        isMonospace: textMono,
        tags: parseTagInput(textTags),
      });
      setTextTitle('');
      setTextBody('');
      setTextMono(false);
      setTextTags('');
      onPublished(created);
      onNotify('success', 'Text published publicly for everyone to view and copy.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Publish failed.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <section className="max-w-4xl mx-auto px-5 md:px-8 py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#e5e5e0]">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[#141413]">
            Share a photo or text
          </h1>
          <p className="mt-2 text-sm text-[#5c5c57] max-w-xl">
            Everything published here is publicly accessible so anyone can view, copy, or download it without signing in.
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-[#ebebea] rounded-lg shrink-0 self-start">
          <button
            type="button"
            onClick={() => setMode('photo')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'photo'
                ? 'bg-white text-[#141413] shadow-sm'
                : 'text-[#5c5c57] hover:text-[#141413]'
            }`}
          >
            <ImageIcon className="w-4 h-4" />
            <span>Photo</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('text')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'text'
                ? 'bg-white text-[#141413] shadow-sm'
                : 'text-[#5c5c57] hover:text-[#141413]'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Text</span>
          </button>
        </div>
      </div>

      {!user && (
        <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 bg-white border border-[#e5e5e0] rounded-xl">
          <p className="text-sm text-[#3b3b37]">
            You can prepare your upload right now. Sign in with Google when you are ready to publish publicly.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-4 py-2 text-sm font-medium text-white bg-[#141413] rounded-lg hover:bg-[#2a2a28] transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            Sign in with Google
          </button>
        </div>
      )}

      <form onSubmit={handlePublish} className="mt-7 bg-white border border-[#e5e5e0] rounded-2xl p-6 md:p-8 space-y-6">
        {mode === 'photo' ? (
          <>
            {!imageDataUrl ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border border-dashed rounded-xl px-6 py-14 text-center cursor-pointer transition-colors ${
                  dragActive
                    ? 'border-[#1d4ed8] bg-[#eff6ff]'
                    : 'border-[#c8c8c0] bg-[#fafaf8] hover:border-[#141413]'
                }`}
              >
                <Upload className="w-7 h-7 mx-auto text-[#5c5c57]" />
                <p className="mt-3 text-sm font-medium text-[#141413]">
                  Drop an image here, or click to browse
                </p>
                <p className="mt-1 text-xs text-[#6e6e68]">
                  PNG, JPG, WebP, or GIF · Automatically optimized for instant copying
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleSelectedFile(file);
                  }}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <div className={`relative rounded-xl overflow-hidden border border-[#e5e5e0] ${isCutoutHint ? 'checkerboard-bg' : 'bg-[#f2f2ed]'}`}>
                  <img
                    src={imageDataUrl}
                    alt="Upload preview"
                    className="max-h-[380px] w-full object-contain mx-auto"
                  />
                  <button
                    type="button"
                    aria-label="Remove selected image"
                    onClick={() => {
                      setImageDataUrl('');
                      setImageName('');
                      setImageSize(0);
                    }}
                    className="absolute top-3 right-3 p-1.5 rounded-lg bg-white/95 border border-[#e5e5e0] text-[#141413] hover:bg-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#5c5c57]">
                  <span className="truncate tabular-nums">
                    {imageName} {imageSize > 0 ? `· ${formatBytes(imageSize)}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSendToStudio(imageDataUrl, photoTitle || imageName || 'Image cutout')}
                    className="inline-flex items-center gap-1.5 font-medium text-[#1d4ed8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    <span>Remove background before publishing</span>
                  </button>
                </div>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor="photo-title" className="block text-sm font-medium text-[#141413] mb-1.5">
                  Title
                </label>
                <input
                  id="photo-title"
                  type="text"
                  maxLength={120}
                  value={photoTitle}
                  onChange={(e) => setPhotoTitle(e.target.value)}
                  placeholder="Give this image a clear name"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#fafaf8] border border-[#dcdcd6] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
              <div>
                <label htmlFor="photo-tags" className="block text-sm font-medium text-[#141413] mb-1.5">
                  Labels <span className="text-[#6e6e68] font-normal">(optional)</span>
                </label>
                <input
                  id="photo-tags"
                  type="text"
                  value={photoTags}
                  onChange={(e) => setPhotoTags(e.target.value)}
                  placeholder="product, reference, logo"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#fafaf8] border border-[#dcdcd6] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="photo-caption" className="block text-sm font-medium text-[#141413] mb-1.5">
                Caption or accompanying text <span className="text-[#6e6e68] font-normal">(optional)</span>
              </label>
              <textarea
                id="photo-caption"
                rows={3}
                maxLength={20000}
                value={photoCaption}
                onChange={(e) => setPhotoCaption(e.target.value)}
                placeholder="Add context, credit, or copyable text alongside the photo…"
                className="w-full px-3.5 py-2.5 text-sm bg-[#fafaf8] border border-[#dcdcd6] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-sm text-[#3b3b37] cursor-pointer">
              <input
                type="checkbox"
                checked={isCutoutHint}
                onChange={(e) => setIsCutoutHint(e.target.checked)}
                className="rounded border-[#c8c8c0]"
              />
              <span>Save as transparent PNG cutout (preserves alpha transparency)</span>
            </label>
          </>
        ) : (
          <>
            <div className="grid sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor="text-title" className="block text-sm font-medium text-[#141413] mb-1.5">
                  Title
                </label>
                <input
                  id="text-title"
                  type="text"
                  maxLength={120}
                  value={textTitle}
                  onChange={(e) => setTextTitle(e.target.value)}
                  placeholder="e.g. Meeting notes or CSS snippet"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#fafaf8] border border-[#dcdcd6] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
              <div>
                <label htmlFor="text-tags" className="block text-sm font-medium text-[#141413] mb-1.5">
                  Labels <span className="text-[#6e6e68] font-normal">(optional)</span>
                </label>
                <input
                  id="text-tags"
                  type="text"
                  value={textTags}
                  onChange={(e) => setTextTags(e.target.value)}
                  placeholder="notes, prompt, code"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#fafaf8] border border-[#dcdcd6] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="text-body" className="text-sm font-medium text-[#141413]">
                  Text content
                </label>
                <span className="text-xs text-[#6e6e68] tabular-nums">
                  {textBody.length.toLocaleString()} / 20,000
                </span>
              </div>
              <textarea
                id="text-body"
                rows={11}
                maxLength={20000}
                value={textBody}
                onChange={(e) => setTextBody(e.target.value)}
                placeholder="Paste notes, copy, commands, links, or code here…"
                className={`w-full px-4 py-3 text-sm bg-[#fafaf8] border border-[#dcdcd6] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] ${
                  textMono ? 'font-mono text-[13px]' : 'font-sans leading-relaxed'
                }`}
              />
            </div>

            <label className="inline-flex items-center gap-2 text-sm text-[#3b3b37] cursor-pointer">
              <input
                type="checkbox"
                checked={textMono}
                onChange={(e) => setTextMono(e.target.checked)}
                className="rounded border-[#c8c8c0]"
              />
              <span>Format as monospace code or snippet</span>
            </label>
          </>
        )}

        <div className="pt-4 border-t border-[#efefe9] flex items-center justify-between gap-4">
          <p className="text-xs text-[#6e6e68]">
            Visible to anyone with access to this board, logged in or not.
          </p>
          <button
            type="submit"
            disabled={publishing}
            className="px-5 py-2.5 text-sm font-medium text-white bg-[#1d4ed8] rounded-lg hover:bg-[#1e40af] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {publishing ? 'Publishing…' : mode === 'photo' ? 'Publish photo' : 'Publish text'}
          </button>
        </div>
      </form>
    </section>
  );
}
