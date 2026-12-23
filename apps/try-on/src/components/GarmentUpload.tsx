import { useEffect, useRef, useState } from 'react';
import { AnchorEditor, type AnchorMap } from './AnchorEditor';
import { TryOnPreview } from './TryOnPreview';
import { useMatting } from '../hooks/useMatting';
import { USER_GARMENT_ID_PREFIX, type StoredUserGarment } from '../garments/userGarmentStore';
import {
  GARMENT_CATEGORIES,
  HEM_LENGTHS,
  SLEEVE_LENGTHS,
  type SleeveLength,
  type TopLikeCategory,
} from '../garments/schema';
import {
  ANCHOR_NAMES,
  cropToAlphaBBox,
  SKIRT_ANCHOR_NAMES,
  suggestAnchors,
  suggestPantsAnchors,
} from '@practics/tryon-core';
import type {
  GarmentAnchors,
  GarmentTarget,
  HemLength,
  PipelineResult,
  Point,
  SkirtAnchors,
} from '@practics/tryon-core';

interface Draft {
  image: ImageBitmap;
  anchors: AnchorMap;
  /** Retained so switching category (top ↔ pants) can re-run the matching anchor suggestion without reprocessing the photo. */
  alphaData: Uint8ClampedArray;
  width: number;
  height: number;
  /**
   * The original file, kept so a category change that crosses the
   * upper/lower boundary can re-run EXTRACTION (not just anchor
   * suggestion): an on-model photo contains both a top and a bottom, and
   * which one the parser keeps depends on the target we pass it.
   */
  file: File;
}

/** Which half of a worn outfit a category's photo depicts (see tryon-core GarmentTarget). */
function targetFor(category: UploadCategory): GarmentTarget {
  return category === 'pants' ? 'lower' : 'upper';
}

type UploadStep =
  | { kind: 'closed' }
  | { kind: 'front-select' }
  | { kind: 'front-processing'; note: string }
  | { kind: 'front-edit'; front: Draft }
  | { kind: 'back-select'; front: Draft }
  | { kind: 'back-processing'; front: Draft; note: string }
  | { kind: 'back-edit'; front: Draft; back: Draft }
  | { kind: 'saving'; front: Draft; back?: Draft };

// Everything except lehenga-choli (a two-piece ensemble needs its own flow).
const UPLOAD_CATEGORIES = GARMENT_CATEGORIES.filter(
  (c): c is TopLikeCategory | 'pants' => c !== 'lehenga-choli',
);

type UploadCategory = TopLikeCategory | 'pants';

const categoryLabels: Record<UploadCategory, string> = {
  kurti: 'Áo dáng dài',
  dress: 'Đầm',
  top: 'Áo kiểu',
  shirt: 'Áo sơ mi',
  tshirt: 'Áo thun',
  pants: 'Quần',
  saree: 'Đầm dài',
};
const sleeveLabels: Record<SleeveLength, string> = {
  full: 'Tay dài',
  half: 'Tay ngắn',
  sleeveless: 'Không tay',
};
const lengthLabels: Record<HemLength, string> = {
  hip: 'Ngang hông',
  knee: 'Ngang gối',
  ankle: 'Đến mắt cá chân',
};

/** Typical hem length per category — applied when the user changes the
 * category select, since length (not category) is what actually drives how
 * far the garment hangs on the body when rendered (see
 * pipeline/anchorMapping.ts computeHem). Still editable afterward. */
const CATEGORY_DEFAULT_LENGTH: Record<UploadCategory, HemLength> = {
  top: 'hip',
  shirt: 'hip',
  tshirt: 'hip',
  kurti: 'knee',
  dress: 'knee',
  saree: 'ankle',
  pants: 'ankle',
};

/**
 * Suggests category + hem length from the cropped garment silhouette's
 * proportions: a top is roughly as tall as it is wide, a knee-length dress
 * is noticeably taller, a full-length gown taller still. A starting point
 * only — the selects stay editable, and getting `length` right matters
 * more than `category` (length is what makes it render as a dress rather
 * than stopping at the hips). Pants are never auto-suggested — the user
 * picks the category, which re-runs the pants anchor suggestion.
 */
function suggestMeta(w: number, h: number): { category: UploadCategory; length: HemLength } {
  const ratio = h / Math.max(1, w);
  if (ratio >= 1.9) return { category: 'dress', length: 'ankle' };
  if (ratio >= 1.3) return { category: 'dress', length: 'knee' };
  return { category: 'top', length: 'hip' };
}

function fallbackTopAnchors(w: number, h: number): AnchorMap {
  return {
    shoulderL: [w * 0.2, h * 0.05],
    shoulderR: [w * 0.8, h * 0.05],
    waistL: [w * 0.25, h * 0.55],
    waistR: [w * 0.75, h * 0.55],
    hemL: [w * 0.15, h * 0.95],
    hemR: [w * 0.85, h * 0.95],
  };
}

function fallbackPantsAnchors(w: number, h: number): AnchorMap {
  return {
    waistL: [w * 0.2, h * 0.05],
    waistR: [w * 0.8, h * 0.05],
    hemL: [w * 0.1, h * 0.95],
    hemR: [w * 0.9, h * 0.95],
  };
}

const TOP_EDGES: readonly (readonly [string, string])[] = [
  ['shoulderL', 'shoulderR'],
  ['shoulderL', 'waistL'],
  ['waistL', 'hemL'],
  ['shoulderR', 'waistR'],
  ['waistR', 'hemR'],
  ['waistL', 'waistR'],
  ['hemL', 'hemR'],
];

const PANTS_EDGES: readonly (readonly [string, string])[] = [
  ['waistL', 'waistR'],
  ['waistL', 'hemL'],
  ['waistR', 'hemR'],
];

/** Which anchors the editor shows/drags for the current category + sleeves. */
function editorSpec(category: UploadCategory, sleeves: SleeveLength) {
  if (category === 'pants')
    return { names: [...SKIRT_ANCHOR_NAMES] as string[], edges: PANTS_EDGES };
  const names: string[] = [...ANCHOR_NAMES];
  const edges = [...TOP_EDGES];
  if (sleeves === 'half') {
    names.push('cuffL', 'cuffR');
    edges.push(['shoulderL', 'cuffL'], ['shoulderR', 'cuffR']);
  } else if (sleeves === 'full') {
    names.push('elbowL', 'cuffL', 'elbowR', 'cuffR');
    edges.push(
      ['shoulderL', 'elbowL'],
      ['elbowL', 'cuffL'],
      ['shoulderR', 'elbowR'],
      ['elbowR', 'cuffR'],
    );
  }
  return { names, edges };
}

/**
 * Ensures the draft's anchors match the sleeve selection: sleeve anchors
 * appear (with geometric defaults hung off the shoulder anchors — the
 * live preview makes correcting them fast) when sleeves demand them, and
 * disappear when they don't (a stale cuff from a previous selection must
 * not silently ship in the saved garment).
 */
function applySleeveShape(anchors: AnchorMap, sleeves: SleeveLength): AnchorMap {
  const out: AnchorMap = { ...anchors };
  const wanted =
    sleeves === 'full'
      ? ['elbowL', 'cuffL', 'elbowR', 'cuffR']
      : sleeves === 'half'
        ? ['cuffL', 'cuffR']
        : [];
  for (const name of ['elbowL', 'cuffL', 'elbowR', 'cuffR']) {
    if (!wanted.includes(name)) delete out[name];
  }
  if (wanted.length === 0) return out;

  const sL = anchors.shoulderL;
  const sR = anchors.shoulderR;
  const hem = anchors.hemL;
  if (!sL || !sR || !hem) return out;
  const w = sR[0] - sL[0];
  const h = Math.max(1, hem[1] - sL[1]);
  const defaults: Record<string, Point> = {
    elbowL: [sL[0] - w * 0.12, sL[1] + h * 0.45],
    elbowR: [sR[0] + w * 0.12, sR[1] + h * 0.45],
    cuffL:
      sleeves === 'full' ? [sL[0] - w * 0.15, sL[1] + h * 0.8] : [sL[0] - w * 0.1, sL[1] + h * 0.3],
    cuffR:
      sleeves === 'full' ? [sR[0] + w * 0.15, sR[1] + h * 0.8] : [sR[0] + w * 0.1, sR[1] + h * 0.3],
  };
  for (const name of wanted) {
    if (!out[name]) out[name] = defaults[name];
  }
  return out;
}

/** Re-runs the matching auto-suggestion when the category family (top ↔ pants) changes. */
function suggestFor(draft: Draft, category: UploadCategory, sleeves: SleeveLength): AnchorMap {
  if (category === 'pants') {
    return (
      (suggestPantsAnchors(draft.alphaData, draft.width, draft.height) as AnchorMap | null) ??
      fallbackPantsAnchors(draft.width, draft.height)
    );
  }
  const base =
    (suggestAnchors(draft.alphaData, draft.width, draft.height) as AnchorMap | null) ??
    fallbackTopAnchors(draft.width, draft.height);
  return applySleeveShape(base, sleeves);
}

interface Props {
  onGarmentAdded: (garment: StoredUserGarment) => Promise<unknown>;
  /** Photo-mode person + pipeline result for the render-while-you-drag preview; null when no photo is loaded (the preview is skipped with a hint). */
  previewImage: ImageBitmap | null;
  previewResult: PipelineResult | null;
  initiallyOpen?: boolean;
  onClose?: () => void;
}

/**
 * User garment upload flow (Phase A4, see docs/plan-3d-garment-assets.md
 * §5.2): photo → in-browser background removal → auto-crop → auto-suggest
 * anchors → drag-adjust with a live try-on preview → optional back photo
 * (same flow) → save. Supports top-like categories (with optional sleeve
 * anchors per the sleeves selection) and pants (4-point per-leg anchors).
 * All client-side; the matting model downloads lazily on first use of this
 * panel, independent of (and lazier than) the depth model.
 */
export function GarmentUpload({
  onGarmentAdded,
  previewImage,
  previewResult,
  initiallyOpen = false,
  onClose,
}: Props) {
  const matting = useMatting();
  const [step, setStep] = useState<UploadStep>(() =>
    initiallyOpen ? { kind: 'front-select' } : { kind: 'closed' },
  );
  const [category, setCategory] = useState<UploadCategory>('top');
  const [sleeves, setSleeves] = useState<SleeveLength>('half');
  const [length, setLength] = useState<HemLength>('hip');
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dialogOpen = step.kind !== 'closed';
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialogOpen || !dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [dialogOpen]);

  // Close the panel if advanced mode itself gets turned off elsewhere —
  // this whole feature depends on the same opt-in ML infrastructure.
  useEffect(() => {
    if (initiallyOpen) matting.setEnabled(true);
    return () => {
      matting.setEnabled(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = () => {
    matting.setEnabled(true);
    setError(null);
    setStep({ kind: 'front-select' });
  };

  const close = () => {
    matting.setEnabled(false);
    setError(null);
    setStep({ kind: 'closed' });
    onClose?.();
  };

  const isPants = category === 'pants';
  const spec = editorSpec(category, isPants ? 'sleeveless' : sleeves);
  const lengthOptions = isPants ? HEM_LENGTHS.filter((l) => l !== 'hip') : HEM_LENGTHS;

  const processPhoto = async (file: File, target: GarmentTarget): Promise<Draft | null> => {
    const raw = await createImageBitmap(file);
    const matted = await matting.removeBackground(raw, target); // transfers `raw`
    const cropped = await cropToAlphaBBox(matted);
    matted.close();
    if (!cropped) {
      setError('Không tìm thấy trang phục trong ảnh. Hãy thử ảnh có nền trơn.');
      return null;
    }
    return {
      image: cropped.bitmap,
      anchors: {},
      alphaData: cropped.alphaData,
      width: cropped.width,
      height: cropped.height,
      file,
    };
  };

  const onFrontFile = async (file: File) => {
    setError(null);
    setStep({ kind: 'front-processing', note: 'Đang tách nền…' });
    try {
      const front = await processPhoto(file, targetFor(category));
      if (!front) {
        setStep({ kind: 'front-select' });
        return;
      }
      // Category was chosen before upload (it decides which half of a worn
      // outfit to extract), so only refine the LENGTH from the silhouette —
      // and only for top-like garments, since pants set their own default.
      if (category !== 'pants')
        setLength(suggestMeta(front.image.width, front.image.height).length);
      front.anchors = suggestFor(front, category, sleeves);
      setStep({ kind: 'front-edit', front });
    } catch {
      setError('Không xử lý được ảnh mặt trước. Hãy thử chọn ảnh khác.');
      setStep({ kind: 'front-select' });
    }
  };

  const onBackFile = async (front: Draft, file: File) => {
    setError(null);
    setStep({ kind: 'back-processing', front, note: 'Đang tách nền…' });
    try {
      const back = await processPhoto(file, targetFor(category));
      if (!back) {
        setStep({ kind: 'back-select', front });
        return;
      }
      back.anchors = suggestFor(back, category, sleeves);
      setStep({ kind: 'back-edit', front, back });
    } catch {
      setError('Không xử lý được ảnh mặt sau. Hãy thử chọn ảnh khác.');
      setStep({ kind: 'back-select', front });
    }
  };

  /**
   * Applies a category change to the open draft(s). Crossing the
   * upper/lower boundary (e.g. dress → pants) re-runs EXTRACTION from the
   * retained original file, because the parser keeps a different garment
   * class for each target — a photo extracted as a top holds no trouser
   * pixels to re-anchor. Staying within a family only re-suggests anchors.
   */
  const changeCategory = (next: UploadCategory) => {
    const prevTarget = targetFor(category);
    setCategory(next);
    setLength(CATEGORY_DEFAULT_LENGTH[next]);

    if (targetFor(next) !== prevTarget) {
      setStep((prev) => {
        if (prev.kind !== 'front-edit') return prev;
        void (async () => {
          setError(null);
          setStep({
            kind: 'front-processing',
            note: 'Đang tách lại ảnh theo loại trang phục mới…',
          });
          try {
            const front = await processPhoto(prev.front.file, targetFor(next));
            if (!front) {
              setStep({ kind: 'front-select' });
              return;
            }
            front.anchors = suggestFor(front, next, sleeves);
            setStep({ kind: 'front-edit', front });
          } catch {
            setError('Không tách được ảnh theo loại trang phục mới. Hãy thử chọn ảnh khác.');
            setStep({ kind: 'front-select' });
          }
        })();
        return prev;
      });
      return;
    }

    setStep((prev) => {
      if (prev.kind === 'front-edit') {
        return {
          ...prev,
          front: { ...prev.front, anchors: suggestFor(prev.front, next, sleeves) },
        };
      }
      if (prev.kind === 'back-edit') {
        return {
          ...prev,
          front: { ...prev.front, anchors: suggestFor(prev.front, next, sleeves) },
          back: { ...prev.back, anchors: suggestFor(prev.back, next, sleeves) },
        };
      }
      return prev;
    });
  };

  /** Applies a sleeves change to the open draft(s): add/remove sleeve anchors. */
  const changeSleeves = (next: SleeveLength) => {
    setSleeves(next);
    setStep((prev) => {
      if (prev.kind === 'front-edit') {
        return {
          ...prev,
          front: { ...prev.front, anchors: applySleeveShape(prev.front.anchors, next) },
        };
      }
      if (prev.kind === 'back-edit') {
        return {
          ...prev,
          front: { ...prev.front, anchors: applySleeveShape(prev.front.anchors, next) },
          back: { ...prev.back, anchors: applySleeveShape(prev.back.anchors, next) },
        };
      }
      return prev;
    });
  };

  /** Narrows a draft's loose AnchorMap to the strict shape the store expects. */
  const pickAnchors = (anchors: AnchorMap): GarmentAnchors | SkirtAnchors => {
    if (isPants) {
      const out: Partial<Record<string, Point>> = {};
      for (const name of SKIRT_ANCHOR_NAMES) out[name] = anchors[name];
      return out as SkirtAnchors;
    }
    const out: Partial<Record<string, Point>> = {};
    for (const name of spec.names) {
      if (anchors[name]) out[name] = anchors[name];
    }
    return out as GarmentAnchors;
  };

  const save = async (front: Draft, back: Draft | undefined) => {
    setStep({ kind: 'saving', front, back });
    try {
      const [frontBlob, backBlob] = await Promise.all([
        bitmapToBlob(front.image),
        back ? bitmapToBlob(back.image) : Promise.resolve(null),
      ]);
      const stored: StoredUserGarment = {
        id: `${USER_GARMENT_ID_PREFIX}${crypto.randomUUID()}`,
        category,
        front: { imageBlob: frontBlob, anchors: pickAnchors(front.anchors) },
        ...(backBlob && !isPants
          ? { back: { imageBlob: backBlob, anchors: pickAnchors(back!.anchors) } }
          : {}),
        meta: { sleeves: isPants ? 'sleeveless' : sleeves, length },
        createdAt: Date.now(),
      };
      await onGarmentAdded(stored);
      close();
    } catch {
      setError('Không lưu được trang phục. Hãy thử lại.');
      setStep({ kind: 'front-edit', front });
    }
  };

  const preview = (draft: Draft) =>
    previewImage && previewResult ? (
      <TryOnPreview
        person={previewImage}
        result={previewResult}
        garmentImage={draft.image}
        anchors={draft.anchors}
        category={category}
        hemLength={length}
        sleeves={isPants ? 'sleeveless' : sleeves}
      />
    ) : (
      <p className="hint anchor-preview-hint">
        Chọn ảnh thử ở màn hình chính để xem kết quả ngay khi kéo các điểm chỉnh.
      </p>
    );

  if (step.kind === 'closed') {
    return (
      <div className="garment-upload-trigger-wrap">
        <button type="button" className="garment-upload-trigger-btn" onClick={open}>
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          <span>Tải lên trang phục của bạn</span>
        </button>
      </div>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal-content garment-upload"
      aria-label="Tải lên trang phục của bạn"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="upload-head">
        <h2>Tải lên trang phục của bạn</h2>
        <button type="button" className="upload-close" onClick={close} aria-label="Đóng">
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>

      {matting.status === 'downloading' && (
        <p className="hint">
          Đang tải mô hình tách nền…{' '}
          {matting.progress !== null ? `${Math.round(matting.progress * 100)}%` : ''}
        </p>
      )}
      {matting.status === 'error' && (
        <p className="error" role="alert">
          Không tải được công cụ tách nền. Hãy đóng cửa sổ và thử lại.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {step.kind === 'front-select' && (
        <>
          {/* Category is chosen BEFORE the file, not auto-detected after: a
              worn photo contains both a top and a bottom, and which one gets
              extracted depends on this. Guessing from the silhouette would
              pull the model's shirt out of a trousers photo half the time. */}
          <label className="upload-field">
            Loại trang phục
            <select
              value={category}
              onChange={(e) => changeCategory(e.target.value as UploadCategory)}
            >
              {UPLOAD_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {categoryLabels[c]}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">
            Bạn có thể dùng ảnh chụp trang phục trải phẳng, treo trên móc hoặc đang mặc. Nếu ảnh có
            người, công cụ sẽ chỉ giữ lại{' '}
            {category === 'pants' ? 'phần quần' : 'phần trang phục đã chọn'}.
          </p>
          <label className="upload-drop">
            <UploadIcon />
            <strong>Ảnh mặt trước</strong>
            <span>
              {matting.status === 'ready'
                ? 'Kéo ảnh vào đây hoặc bấm để chọn'
                : 'Đang chuẩn bị công cụ…'}
            </span>
            <input
              type="file"
              accept="image/*"
              aria-label="Ảnh mặt trước"
              disabled={matting.status !== 'ready'}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void onFrontFile(file);
              }}
            />
          </label>
        </>
      )}

      {(step.kind === 'front-processing' || step.kind === 'back-processing') && (
        <p className="hint">{step.note}</p>
      )}

      {step.kind === 'front-edit' && (
        <>
          <p className="hint">
            Kéo các điểm màu vàng để chỉnh vị trí trang phục. Hình xem trước cập nhật khi bạn kéo.
            Chọn độ dài để xác định vị trí gấu áo, đầm hoặc quần trên người.
          </p>
          <div className="anchor-edit-row">
            <AnchorEditor
              image={step.front.image}
              anchors={step.front.anchors}
              names={spec.names}
              edges={spec.edges}
              onChange={(anchors) =>
                setStep({ kind: 'front-edit', front: { ...step.front, anchors } })
              }
            />
            {preview(step.front)}
          </div>
          <div className="upload-options">
            <label className="upload-field">
              Loại trang phục
              <select
                value={category}
                onChange={(e) => changeCategory(e.target.value as UploadCategory)}
              >
                {UPLOAD_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabels[c]}
                  </option>
                ))}
              </select>
            </label>
            {!isPants && (
              <label className="upload-field">
                Kiểu tay áo
                <select
                  value={sleeves}
                  onChange={(e) => changeSleeves(e.target.value as SleeveLength)}
                >
                  {SLEEVE_LENGTHS.map((s) => (
                    <option key={s} value={s}>
                      {sleeveLabels[s]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="upload-field">
              Độ dài
              <select value={length} onChange={(e) => setLength(e.target.value as HemLength)}>
                {lengthOptions.map((l) => (
                  <option key={l} value={l}>
                    {lengthLabels[l]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="upload-actions">
            {isPants ? (
              // Pants have no back-photo support (see schema.ts PantsGarment).
              <button
                type="button"
                className="upload-primary"
                onClick={() => void save(step.front, undefined)}
              >
                Lưu
              </button>
            ) : (
              <button
                type="button"
                className="upload-primary"
                onClick={() => setStep({ kind: 'back-select', front: step.front })}
              >
                Tiếp tục
              </button>
            )}
          </div>
        </>
      )}

      {step.kind === 'back-select' && (
        <>
          <p className="hint">Bạn có thể thêm ảnh mặt sau hoặc lưu ngay với ảnh mặt trước.</p>
          <label className="upload-drop">
            <UploadIcon />
            <strong>Ảnh mặt sau</strong>
            <span>
              {matting.status === 'ready'
                ? 'Kéo ảnh vào đây hoặc bấm để chọn'
                : 'Đang chuẩn bị công cụ…'}
            </span>
            <input
              type="file"
              accept="image/*"
              aria-label="Ảnh mặt sau"
              disabled={matting.status !== 'ready'}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void onBackFile(step.front, file);
              }}
            />
          </label>
          <div className="upload-actions">
            <button
              type="button"
              className="upload-primary"
              onClick={() => void save(step.front, undefined)}
            >
              Bỏ qua và lưu
            </button>
          </div>
        </>
      )}

      {step.kind === 'back-edit' && (
        <>
          <p className="hint">Kéo các điểm màu vàng để chỉnh vị trí trang phục ở mặt sau.</p>
          <AnchorEditor
            image={step.back.image}
            anchors={step.back.anchors}
            names={spec.names}
            edges={spec.edges}
            onChange={(anchors) =>
              setStep({ kind: 'back-edit', front: step.front, back: { ...step.back, anchors } })
            }
          />
          <div className="upload-actions">
            <button
              type="button"
              className="upload-primary"
              onClick={() => void save(step.front, step.back)}
            >
              Lưu
            </button>
          </div>
        </>
      )}

      {step.kind === 'saving' && <p className="hint">Đang lưu…</p>}
    </dialog>
  );
}

function UploadIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

async function bitmapToBlob(bitmap: ImageBitmap): Promise<Blob> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('bitmapToBlob: no 2d context');
  ctx.drawImage(bitmap, 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}
