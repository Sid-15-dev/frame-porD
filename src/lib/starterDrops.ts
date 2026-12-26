import type { DropRecord } from '../types';

export const HERO_FEATURE_IMAGE = '/src/assets/images/hero_studio_flatlay_1797656847383.jpg';

const now = Date.now();

/**
 * Curated starter examples shown alongside live Firestore uploads so first-time
 * visitors can immediately test browsing, copying images/text, and AI background removal.
 */
export const STARTER_DROPS: DropRecord[] = [
  {
    id: 'starter_headphones',
    type: 'photo',
    visibility: 'public',
    title: 'Silver studio headphones',
    bodyText: 'Clean studio shot on a smooth cool-gray backdrop. Try opening this in Cutout Studio to remove the background in one click.',
    isMonospace: false,
    tags: ['product', 'audio'],
    mimeType: 'image/jpeg',
    width: 1200,
    height: 900,
    fileSize: 284000,
    chunkCount: 0,
    previewDataUrl: '/src/assets/images/sample_product_headphones_1797656845269.jpg',
    starterAssetUrl: '/src/assets/images/sample_product_headphones_1797656845269.jpg',
    ownerId: 'starter',
    ownerName: 'Starter example',
    createdAtMs: now - 1000 * 60 * 18,
    updatedAtMs: now - 1000 * 60 * 18,
    isStarter: true,
  },
  {
    id: 'starter_copy_snippet',
    type: 'text',
    visibility: 'public',
    title: 'Product launch announcement',
    bodyText: `We are opening Dropframe to everyone today — a fast, calm place to drop photos, notes, and snippets in one shared board.

Anyone can view, copy, or download what is shared here without creating an account. Need a clean transparent cutout for a deck or listing? Open any photo inside Cutout Studio and export a PNG in seconds.`,
    isMonospace: false,
    tags: ['copy', 'launch'],
    mimeType: 'text/plain',
    width: 0,
    height: 0,
    fileSize: 332,
    chunkCount: 0,
    previewDataUrl: '',
    ownerId: 'starter',
    ownerName: 'Starter example',
    createdAtMs: now - 1000 * 60 * 42,
    updatedAtMs: now - 1000 * 60 * 42,
    isStarter: true,
  },
  {
    id: 'starter_vase',
    type: 'photo',
    visibility: 'public',
    title: 'Ribbed ceramic vase',
    bodyText: 'Olive branch arranged in matte white stoneware against pale slate. Great for testing leaf edge feathering and halo cleanup.',
    isMonospace: false,
    tags: ['botanical', 'ceramics'],
    mimeType: 'image/jpeg',
    width: 1200,
    height: 900,
    fileSize: 318000,
    chunkCount: 0,
    previewDataUrl: '/src/assets/images/sample_botanical_vase_1797656847510.jpg',
    starterAssetUrl: '/src/assets/images/sample_botanical_vase_1797656847510.jpg',
    ownerId: 'starter',
    ownerName: 'Starter example',
    createdAtMs: now - 1000 * 60 * 95,
    updatedAtMs: now - 1000 * 60 * 95,
    isStarter: true,
  },
  {
    id: 'starter_css_snippet',
    type: 'text',
    visibility: 'public',
    title: 'Transparent checkerboard CSS',
    bodyText: `.transparency-grid {
  background-color: #ffffff;
  background-image:
    linear-gradient(45deg, #e5e5df 25%, transparent 25%),
    linear-gradient(-45deg, #e5e5df 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #e5e5df 75%),
    linear-gradient(-45deg, transparent 75%, #e5e5df 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}`,
    isMonospace: true,
    tags: ['css', 'snippet'],
    mimeType: 'text/plain',
    width: 0,
    height: 0,
    fileSize: 396,
    chunkCount: 0,
    previewDataUrl: '',
    ownerId: 'starter',
    ownerName: 'Starter example',
    createdAtMs: now - 1000 * 60 * 140,
    updatedAtMs: now - 1000 * 60 * 140,
    isStarter: true,
  },
  {
    id: 'starter_camera',
    type: 'photo',
    visibility: 'public',
    title: 'Rangefinder film camera',
    bodyText: 'Classic mechanical 35mm camera on a seamless off-white sweep. Crisp metallic edges ideal for instant PNG cutout export.',
    isMonospace: false,
    tags: ['camera', 'studio'],
    mimeType: 'image/jpeg',
    width: 1200,
    height: 900,
    fileSize: 295000,
    chunkCount: 0,
    previewDataUrl: '/src/assets/images/sample_vintage_camera_1797656848244.jpg',
    starterAssetUrl: '/src/assets/images/sample_vintage_camera_1797656848244.jpg',
    ownerId: 'starter',
    ownerName: 'Starter example',
    createdAtMs: now - 1000 * 60 * 210,
    updatedAtMs: now - 1000 * 60 * 210,
    isStarter: true,
  },
];
