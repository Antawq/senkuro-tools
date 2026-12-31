import type { Database } from '../shared/card-tables';
import { element } from '../shared/dom';
import type { Valuation } from '../shared/trade-value';
import { packArchive } from './poster-archive';
import { fetchPosterArt, loadArtImage } from './poster-art';
import type { PosterChoices } from './poster-choices';
import type { PosterDialogHost } from './poster-dialog';
import { PNG_TYPE, encodePoster } from './poster-format';
import { readPosterTheme, renderPoster } from './poster-render';

const IMAGE_FETCH_OPTIONS = { cache: 'reload', credentials: 'omit' } as const;
const DEFAULT_COPY_FILE_NAME = 'poster.png';
const ABORT_ERROR_NAME = 'AbortError';

export type CopyOutcome = 'copied' | 'shared' | 'cancelled';

export interface PosterHostSources {
  pageDocument: Document;
  database: Database;
  settings: Valuation;
  choices: PosterChoices;
  saveChoices: PosterDialogHost['saveChoices'];
  fetchNickname: PosterDialogHost['fetchNickname'];
  nextFrame: (run: () => void) => void;
  isTouch?: boolean;
}

export function downloadBlob(pageDocument: Document, blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = element('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  pageDocument.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const isAbortError = (error: unknown): boolean => typeof error === 'object' && error !== null && (error as { name?: unknown }).name === ABORT_ERROR_NAME;

async function writeClipboardImage(blob: Blob, mimeType: string): Promise<void> {
  if (typeof ClipboardItem !== 'function' || typeof navigator.clipboard?.write !== 'function') {
    throw new Error('clipboard image write unavailable');
  }
  await navigator.clipboard.write([new ClipboardItem({ [mimeType]: blob })]);
}

async function shareImageFile(blob: Blob, fileName: string, mimeType: string): Promise<CopyOutcome | null> {
  if (typeof File !== 'function' || typeof navigator.canShare !== 'function' || typeof navigator.share !== 'function') return null;
  const file = new File([blob], fileName, { type: mimeType });
  if (!navigator.canShare({ files: [file] })) return null;
  try {
    await navigator.share({ files: [file] });
    return 'shared';
  } catch (error) {
    if (isAbortError(error)) return 'cancelled';
    throw error;
  }
}

export async function copyImageBlob(blob: Blob, fileName = DEFAULT_COPY_FILE_NAME): Promise<CopyOutcome> {
  const mimeType = blob.type || PNG_TYPE;
  try {
    await writeClipboardImage(blob, mimeType);
    return 'copied';
  } catch (clipboardError) {
    const sharedOutcome = await shareImageFile(blob, fileName, mimeType);
    if (sharedOutcome !== null) return sharedOutcome;
    throw clipboardError;
  }
}

function canShareImages(): boolean {
  if (typeof File !== 'function' || typeof navigator.canShare !== 'function') return false;
  return navigator.canShare({ files: [new File([], DEFAULT_COPY_FILE_NAME, { type: PNG_TYPE })] });
}

async function shareImage(blob: Blob, fileName: string): Promise<void> {
  if ((await shareImageFile(blob, fileName, blob.type || PNG_TYPE)) === null) throw new Error('sharing an image is not available');
}

function createCanvas(pageDocument: Document, width: number, height: number): HTMLCanvasElement {
  const canvas = pageDocument.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function createPosterDialogHost(sources: PosterHostSources): PosterDialogHost {
  const { pageDocument } = sources;
  return {
    pageDocument,
    database: sources.database,
    settings: sources.settings,
    choices: sources.choices,
    saveChoices: sources.saveChoices,
    fetchArt: (slugs, signal) => fetchPosterArt(slugs, undefined, signal),
    loadImage: (art) => loadArtImage(art, { fetchImage: (url) => fetch(url, IMAGE_FETCH_OPTIONS), createBitmap: (blob) => createImageBitmap(blob) }),
    fetchNickname: sources.fetchNickname,
    render: (content) => renderPoster(content, readPosterTheme(pageDocument), { createCanvas: (width, height) => createCanvas(pageDocument, width, height) }),
    pack: packArchive,
    encode: (png, format) =>
      encodePoster(png, format, {
        createBitmap: (blob) => createImageBitmap(blob),
        createCanvas: (width, height) => createCanvas(pageDocument, width, height),
      }),
    nextFrame: sources.nextFrame,
    download: (blob, fileName) => downloadBlob(pageDocument, blob, fileName),
    copyImage: copyImageBlob,
    shareImage: sources.isTouch && canShareImages() ? shareImage : null,
    isTouch: sources.isTouch ?? false,
  };
}
