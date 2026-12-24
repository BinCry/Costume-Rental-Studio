import { colorLabel } from '../components/statusLabels';
import type { CatalogItem } from '../fixtures/types';

export interface CostumeOption {
  /** Variant code in the live catalog; the size and color text in sample data. */
  value: string;
  label: string;
  variantId: string;
  price: number;
}

export function costumeOptions(costume: CatalogItem | undefined): CostumeOption[] {
  if (!costume) return [];
  if (costume.apiVariants?.length)
    return costume.apiVariants.map((variant) => ({
      value: variant.code,
      label: `${variant.size} / ${colorLabel(variant.color)}`,
      variantId: variant.id,
      price: variant.price,
    }));
  return costume.sizes.map((size) => {
    const value = `${size} / ${costume.colors[0]}`;
    return {
      value,
      label: value,
      variantId: `${costume.id}|${value}`,
      price: costume.priceFrom,
    };
  });
}
