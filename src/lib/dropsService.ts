import {
  collection,
  doc,
  documentId,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  deleteDoc,
  updateDoc,
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { DropRecord, DropType } from '../types';
import { generateDropId, prepareImageForUpload } from './imageUtils';

const DROPS_COLLECTION = 'drops';

export const PUBLIC_DROPS_PAGE_SIZE = 60;

export type DropCursor = QueryDocumentSnapshot<DocumentData>;

export interface PublicDropsPage {
  items: DropRecord[];
  lastDoc: DropCursor | null;
  hasMore: boolean;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function mapDocToDrop(docSnap: QueryDocumentSnapshot<DocumentData>): DropRecord {
  const data = docSnap.data();
  return {
    id: String(data.id ?? docSnap.id),
    type: (data.type as DropType) || 'text',
    visibility: 'public',
    title: String(data.title ?? 'Untitled'),
    bodyText: String(data.bodyText ?? ''),
    isMonospace: Boolean(data.isMonospace),
    tags: Array.isArray(data.tags) ? data.tags.map(String).slice(0, 8) : [],
    mimeType: String(data.mimeType ?? 'text/plain'),
    width: Number(data.width ?? 0),
    height: Number(data.height ?? 0),
    fileSize: Number(data.fileSize ?? 0),
    chunkCount: Number(data.chunkCount ?? 0),
    previewDataUrl: String(data.previewDataUrl ?? ''),
    ownerId: String(data.ownerId ?? ''),
    ownerName: String(data.ownerName ?? 'Contributor'),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export async function fetchPublicDropsPage(options?: {
  pageSize?: number;
  cursor?: DropCursor | null;
}): Promise<PublicDropsPage> {
  const pageSize = Math.max(1, Math.min(100, options?.pageSize ?? PUBLIC_DROPS_PAGE_SIZE));
  const cursor = options?.cursor ?? null;

  try {
    const constraints = [
      where('visibility', '==', 'public'),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      ...(cursor ? [startAfter(cursor)] : []),
      limit(pageSize + 1),
    ];
    const q = query(collection(db, DROPS_COLLECTION), ...constraints);
    const snapshot = await getDocs(q);
    const hasMore = snapshot.docs.length > pageSize;
    const pageDocs = hasMore ? snapshot.docs.slice(0, pageSize) : snapshot.docs;
    const items = pageDocs.map(mapDocToDrop);
    const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
    return { items, lastDoc, hasMore };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, DROPS_COLLECTION);
  }
}

export async function fetchPublicDropsCount(): Promise<number> {
  try {
    const q = query(
      collection(db, DROPS_COLLECTION),
      where('visibility', '==', 'public'),
    );
    const snapshot = await getCountFromServer(q);
    return snapshot.data().count;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, DROPS_COLLECTION);
  }
}

const fullImageCache = new Map<string, string>();

export async function fetchFullImageDataUrl(drop: DropRecord): Promise<string> {
  if (drop.starterAssetUrl) return drop.starterAssetUrl;
  const cached = fullImageCache.get(drop.id);
  if (cached) return cached;

  if (drop.chunkCount <= 0) {
    return drop.previewDataUrl;
  }

  const chunkPath = `${DROPS_COLLECTION}/${drop.id}/chunks`;
  try {
    const q = query(
      collection(db, DROPS_COLLECTION, drop.id, 'chunks'),
      where('visibility', '==', 'public'),
      limit(8),
    );
    const snapshot = await getDocs(q);
    if (snapshot.empty) {
      return drop.previewDataUrl;
    }
    const sorted = snapshot.docs
      .map((d) => ({
        index: Number(d.data().index ?? 0),
        data: String(d.data().data ?? ''),
      }))
      .sort((a, b) => a.index - b.index);
    const base64 = sorted.map((c) => c.data).join('');
    const dataUrl = `data:${drop.mimeType};base64,${base64}`;
    fullImageCache.set(drop.id, dataUrl);
    return dataUrl;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chunkPath);
  }
}

export async function createTextDrop(params: {
  title: string;
  bodyText: string;
  isMonospace: boolean;
  tags: string[];
}): Promise<DropRecord> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with Google to publish.');

  const id = generateDropId();
  const title = params.title.trim().slice(0, 120) || 'Untitled note';
  const bodyText = params.bodyText.slice(0, 20000);
  if (!bodyText.trim()) throw new Error('Please enter some text before publishing.');

  const tags = params.tags.slice(0, 8).map((t) => t.trim().slice(0, 30)).filter(Boolean);
  const ownerName = (user.displayName || 'Contributor').slice(0, 80);
  const fileSize = new Blob([bodyText]).size;

  const docPath = `${DROPS_COLLECTION}/${id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, DROPS_COLLECTION, id), {
      id,
      type: 'text',
      visibility: 'public',
      title,
      bodyText,
      isMonospace: params.isMonospace,
      tags,
      mimeType: 'text/plain',
      width: 0,
      height: 0,
      fileSize,
      chunkCount: 0,
      previewDataUrl: '',
      ownerId: user.uid,
      ownerName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const now = Date.now();
    return {
      id,
      type: 'text',
      visibility: 'public',
      title,
      bodyText,
      isMonospace: params.isMonospace,
      tags,
      mimeType: 'text/plain',
      width: 0,
      height: 0,
      fileSize,
      chunkCount: 0,
      previewDataUrl: '',
      ownerId: user.uid,
      ownerName,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function createImageDrop(params: {
  title: string;
  caption: string;
  tags: string[];
  sourceDataUrl: string;
  type: 'photo' | 'cutout';
}): Promise<DropRecord> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with Google to publish.');

  const prepared = await prepareImageForUpload(
    params.sourceDataUrl,
    params.type === 'cutout' ? 'image/png' : 'image/webp',
  );

  const id = generateDropId();
  const title = params.title.trim().slice(0, 120) || (params.type === 'cutout' ? 'Cutout image' : 'Uploaded photo');
  const bodyText = params.caption.trim().slice(0, 20000);
  const tags = params.tags.slice(0, 8).map((t) => t.trim().slice(0, 30)).filter(Boolean);
  const ownerName = (user.displayName || 'Contributor').slice(0, 80);

  const docPath = `${DROPS_COLLECTION}/${id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, DROPS_COLLECTION, id), {
      id,
      type: params.type,
      visibility: 'public',
      title,
      bodyText,
      isMonospace: false,
      tags,
      mimeType: prepared.mimeType,
      width: prepared.width,
      height: prepared.height,
      fileSize: prepared.fileSize,
      chunkCount: prepared.chunks.length,
      previewDataUrl: prepared.previewDataUrl,
      ownerId: user.uid,
      ownerName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    prepared.chunks.forEach((slice, index) => {
      const chunkRef = doc(db, DROPS_COLLECTION, id, 'chunks', `c_${index}`);
      batch.set(chunkRef, {
        dropId: id,
        visibility: 'public',
        ownerId: user.uid,
        index,
        data: slice,
        createdAt: serverTimestamp(),
      });
    });

    await batch.commit();
    fullImageCache.set(id, prepared.fullDataUrl);

    const now = Date.now();
    return {
      id,
      type: params.type,
      visibility: 'public',
      title,
      bodyText,
      isMonospace: false,
      tags,
      mimeType: prepared.mimeType,
      width: prepared.width,
      height: prepared.height,
      fileSize: prepared.fileSize,
      chunkCount: prepared.chunks.length,
      previewDataUrl: prepared.previewDataUrl,
      ownerId: user.uid,
      ownerName,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function updateDropDetails(params: {
  id: string;
  title: string;
  bodyText: string;
  isMonospace: boolean;
  tags: string[];
}): Promise<void> {
  const docPath = `${DROPS_COLLECTION}/${params.id}`;
  try {
    await updateDoc(doc(db, DROPS_COLLECTION, params.id), {
      title: params.title.trim().slice(0, 120) || 'Untitled',
      bodyText: params.bodyText.slice(0, 20000),
      isMonospace: params.isMonospace,
      tags: params.tags.slice(0, 8).map((t) => t.trim().slice(0, 30)).filter(Boolean),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteDrop(drop: DropRecord): Promise<void> {
  const docPath = `${DROPS_COLLECTION}/${drop.id}`;
  try {
    if (drop.chunkCount > 0) {
      const q = query(
        collection(db, DROPS_COLLECTION, drop.id, 'chunks'),
        where('visibility', '==', 'public'),
        limit(8),
      );
      const snapshot = await getDocs(q);
      for (const chunkDoc of snapshot.docs) {
        await deleteDoc(chunkDoc.ref);
      }
    }
    await deleteDoc(doc(db, DROPS_COLLECTION, drop.id));
    fullImageCache.delete(drop.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
