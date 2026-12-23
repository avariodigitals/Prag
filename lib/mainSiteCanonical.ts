import { APPROVED_CATEGORIES, REDIRECTED_CATEGORIES, preferredProductCategory } from './mainSiteSeoTaxonomy';

// Mirror the main site's published taxonomy. Cross-repository contract tests
// cover this policy; update the mirror when www's category policy changes.
const MAIN_BASE = 'https://www.prag.global';
const SHOP_BASE = (process.env.NEXT_PUBLIC_SHOP_URL || 'https://shop.prag.global').replace(/\/$/, '');

export function shopProductCanonical(product: { slug: string; categories?: Array<{ slug: string }> }, routeCategory: string) {
  const category = preferredProductCategory(product.categories, product.slug);
  if (category !== 'products') {
    return { canonical: `${MAIN_BASE}/products/${category}/${product.slug}`, index: true };
  }
  // A product outside the main SEO catalogue has no matching www destination.
  return { canonical: `${SHOP_BASE}/products/${encodeURIComponent(routeCategory)}/${encodeURIComponent(product.slug)}`, index: false };
}

export function shopCategoryCanonical(category: string) {
  const mainCategory = REDIRECTED_CATEGORIES[category] || category;
  if (APPROVED_CATEGORIES.has(mainCategory)) {
    return { canonical: `${MAIN_BASE}/products/${mainCategory}`, index: true };
  }
  return { canonical: `${SHOP_BASE}/products/${encodeURIComponent(category)}`, index: false };
}
