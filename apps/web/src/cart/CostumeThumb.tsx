import { ImageWithFallback } from '../components/ImageWithFallback';
import type { CatalogItem } from '../fixtures/types';

export function CostumeThumb({ costume }: { costume: CatalogItem | undefined }) {
  return (
    <span
      className={`costume-thumb costume-${costume?.imagePosition ?? 'missing'}`}
      aria-hidden="true"
    >
      <ImageWithFallback src={costume?.imageUrl} alt="" iconOnly />
    </span>
  );
}
