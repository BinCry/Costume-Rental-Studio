import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const desktopHover = '(min-width: 1024px) and (any-hover: hover) and (any-pointer: fine)';
const viewportPadding = 16;

interface PhotoPreview {
  thumbnail: HTMLElement;
  source: string;
  top: number;
  left: number;
  width: number;
  height: number;
}

function positionPreview(thumbnail: HTMLElement): PhotoPreview | undefined {
  const image = thumbnail.querySelector('img.product-image');
  if (!(image instanceof HTMLImageElement) || !image.naturalWidth || !image.naturalHeight) return;

  const bounds = thumbnail.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight;
  const ratio = image.naturalWidth / image.naturalHeight;
  const heightLimit = Math.min(760, viewportHeight - viewportPadding * 2);
  const width = Math.min(bounds.width * 1.35, viewportWidth * 0.46, 620, heightLimit * ratio);
  const height = width / ratio;
  const centeredLeft = bounds.left + (bounds.width - width) / 2;
  const centeredTop = bounds.top + (bounds.height - height) / 2;

  return {
    thumbnail,
    source: image.currentSrc || image.src,
    width,
    height,
    left: Math.max(
      viewportPadding,
      Math.min(centeredLeft, viewportWidth - width - viewportPadding),
    ),
    top: Math.max(
      viewportPadding,
      Math.min(centeredTop, viewportHeight - height - viewportPadding),
    ),
  };
}

function enteredOrLeftPhoto(event: PointerEvent<HTMLDivElement>) {
  if (!(event.target instanceof Element)) return;
  const thumbnail = event.target.closest<HTMLElement>('.costume-media');
  if (!thumbnail || !event.currentTarget.contains(thumbnail)) return;
  if (event.relatedTarget instanceof Node && thumbnail.contains(event.relatedTarget)) return;
  return thumbnail;
}

export function CatalogPreviewGrid({ children }: { children: ReactNode }) {
  const [preview, setPreview] = useState<PhotoPreview>();
  const openTimer = useRef<number | undefined>(undefined);
  const closeTimer = useRef<number | undefined>(undefined);
  const pointerPosition = useRef({ x: -1, y: -1 });
  const dismissedAt = useRef<{ x: number; y: number } | undefined>(undefined);
  const cancelTimers = useCallback(() => {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
  }, []);
  const dismiss = useCallback(() => {
    cancelTimers();
    setPreview(undefined);
  }, [cancelTimers]);

  useEffect(() => {
    const dismissWithoutReopening = () => {
      // A card under the disappearing preview can receive pointerover without mouse movement.
      dismissedAt.current = { ...pointerPosition.current };
      dismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismissWithoutReopening();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', dismissWithoutReopening, { capture: true, passive: true });
    window.addEventListener('resize', dismissWithoutReopening);
    window.addEventListener('pointerdown', dismissWithoutReopening, true);
    window.addEventListener('blur', dismissWithoutReopening);
    return () => {
      cancelTimers();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', dismissWithoutReopening, true);
      window.removeEventListener('resize', dismissWithoutReopening);
      window.removeEventListener('pointerdown', dismissWithoutReopening, true);
      window.removeEventListener('blur', dismissWithoutReopening);
    };
  }, [cancelTimers, dismiss]);

  const queueDismiss = () => {
    cancelTimers();
    closeTimer.current = window.setTimeout(dismiss, 200);
  };

  return (
    <div
      className="catalog-grid"
      onPointerMove={(event) => {
        if (event.pointerType === 'mouse') {
          pointerPosition.current.x = event.clientX;
          pointerPosition.current.y = event.clientY;
        }
      }}
      onPointerOver={(event) => {
        if (event.pointerType !== 'mouse' || !window.matchMedia(desktopHover).matches) return;
        const thumbnail = enteredOrLeftPhoto(event);
        if (!thumbnail) return;
        if (dismissedAt.current?.x === event.clientX && dismissedAt.current.y === event.clientY)
          return;
        dismissedAt.current = undefined;
        cancelTimers();
        if (preview?.thumbnail === thumbnail) return;
        setPreview(undefined);
        openTimer.current = window.setTimeout(() => {
          if (thumbnail.isConnected) setPreview(positionPreview(thumbnail));
        }, 180);
      }}
      onPointerOut={(event) => {
        if (event.pointerType === 'mouse' && enteredOrLeftPhoto(event)) queueDismiss();
      }}
    >
      {children}
      {preview &&
        createPortal(
          <div
            className="catalog-photo-popover"
            style={{
              top: preview.top,
              left: preview.left,
              width: preview.width,
              height: preview.height,
            }}
            aria-hidden="true"
            onPointerEnter={cancelTimers}
            onPointerLeave={queueDismiss}
          >
            <img src={preview.source} alt="" draggable={false} onError={dismiss} />
          </div>,
          document.body,
        )}
    </div>
  );
}
