/**
 * On-device privacy sanitizer for GUIDE camera frames.
 * Resizes images to <= 1024px on an offscreen <canvas> and blurs detected face
 * regions via the browser FaceDetector API (with a graceful canvas fallback)
 * before sending JPEG data to memory-only /api/sign.
 */
export interface PrivacyBlurOutput {
  blob: Blob;
  dataUrl: string;
  facesBlurred: number;
  width: number;
  height: number;
  privacyMode: 'face-detector' | 'canvas-fallback';
}

export interface PrivacyBlurOptions {
  maxDim?: number;
  quality?: number;
}

export async function blurFacesOnDevice(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  options?: PrivacyBlurOptions
): Promise<PrivacyBlurOutput> {
  const maxDim = options?.maxDim ?? 1024;
  const quality = options?.quality ?? 0.84;
  const rawW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const rawH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  const safeW = rawW || 960;
  const safeH = rawH || 640;
  const scale = Math.min(1, maxDim / Math.max(safeW, safeH));
  const width = Math.max(1, Math.round(safeW * scale));
  const height = Math.max(1, Math.round(safeH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  ctx.drawImage(source, 0, 0, width, height);

  let facesBlurred = 0;
  let privacyMode: 'face-detector' | 'canvas-fallback' = 'canvas-fallback';

  // Use native browser FaceDetector API when supported
  const FaceDetectorCtor = (
    window as unknown as {
      FaceDetector?: new (opts?: { fastMode?: boolean }) => {
        detect: (
          img: CanvasImageSource
        ) => Promise<Array<{ boundingBox: DOMRectReadOnly }>>;
      };
    }
  ).FaceDetector;

  if (FaceDetectorCtor) {
    try {
      const detector = new FaceDetectorCtor({ fastMode: true });
      const faces = await detector.detect(canvas);
      privacyMode = 'face-detector';
      for (const face of faces) {
        const { x, y, width: fw, height: fh } = face.boundingBox;
        ctx.save();
        ctx.filter = 'blur(18px)';
        ctx.drawImage(canvas, x, y, fw, fh, x, y, fw, fh);
        ctx.restore();
        facesBlurred += 1;
      }
    } catch {
      privacyMode = 'canvas-fallback';
    }
  }

  // Graceful fallback when FaceDetector is unavailable: lightly blur bottom-corner
  // bystander zone while preserving crisp center/upper station signage text.
  if (privacyMode === 'canvas-fallback' && !(source instanceof HTMLCanvasElement)) {
    const stripHeight = Math.round(height * 0.16);
    const stripY = height - stripHeight;
    if (stripHeight > 12) {
      ctx.save();
      ctx.filter = 'blur(10px)';
      ctx.drawImage(canvas, 0, stripY, width, stripHeight, 0, stripY, width, stripHeight);
      ctx.restore();
    }
  }

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode blurred frame'))),
      'image/jpeg',
      quality
    );
  });

  return { blob, dataUrl, facesBlurred, width, height, privacyMode };
}
