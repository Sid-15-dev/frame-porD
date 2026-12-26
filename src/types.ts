export type DropType = 'photo' | 'text' | 'cutout';

export interface DropRecord {
  id: string;
  type: DropType;
  visibility: 'public';
  title: string;
  bodyText: string;
  isMonospace: boolean;
  tags: string[];
  mimeType: string;
  width: number;
  height: number;
  fileSize: number;
  chunkCount: number;
  previewDataUrl: string;
  ownerId: string;
  ownerName: string;
  createdAtMs: number;
  updatedAtMs: number;
  /** True only for built-in starter examples when browsing */
  isStarter?: boolean;
  /** Optional static asset path for built-in starter photos */
  starterAssetUrl?: string;
}

export interface AiBackgroundAnalysis {
  subjectName: string;
  backgroundDescription: string;
  backgroundHexColors: string[];
  subjectBox: {
    ymin: number;
    xmin: number;
    ymax: number;
    xmax: number;
  };
  interiorHoles: Array<{ x: number; y: number }>;
  isUniformBackground: boolean;
  recommendedTolerance: number;
  recommendedFeather: number;
  strategy: 'studio-matte' | 'flood' | 'color-and-box';
  edgeTip: string;
}

export type AppRoute = 'gallery' | 'texts' | 'studio' | 'upload';
export type GalleryFilter = 'all' | 'photo' | 'cutout' | 'text';
export type BackdropStyle = 'checker' | 'white' | 'ink' | 'cobalt' | 'sand';
