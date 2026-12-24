import { htmlToPlainText } from './plainText';
import { unstable_cache } from 'next/cache';
import type { Product, Category, Tag, Store } from './types';

const PRODUCTS_FETCH_PAGE_SIZE = 100;
const FETCH_TIMEOUT_MS = 7000;
const PUBLIC_PRODUCTS_REVALIDATE_SECONDS = 600;
const PUBLIC_CONTENT_REVALIDATE_SECONDS = 3600;

function authParams() {
  return `consumer_key=${process.env.WC_CONSUMER_KEY}&consumer_secret=${process.env.WC_CONSUMER_SECRET}`;
}

function baseUrl() {
  const url = process.env.NEXT_PUBLIC_WP_API_URL ?? '';
  return url.replace('/wp-json', '/wp-json/wc/v3');
}

function safeRequestPath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '[invalid-url]';
  }
}

async function fetchWithRetry(url: string, init: RequestInit, timeoutMs = FETCH_TIMEOUT_MS, retries = 1): Promise<Response | null> {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = Date.now();
    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
        keepalive: true,
        headers: {
          Connection: 'keep-alive',
          ...(init.headers as Record<string, string> ?? {}),
        },
      });
      clearTimeout(timeout);
      const durationMs = Date.now() - startedAt;
      if (!res.ok || durationMs > 1200) {
        console.warn(`[perf:b2c-fetch] ${durationMs}ms ${res.ok ? 'ok' : 'error'} ${safeRequestPath(url)}`);
      }
      if (res.ok || attempt === retries) return res;
    } catch {
      clearTimeout(timeout);
      const durationMs = Date.now() - startedAt;
      console.warn(`[perf:b2c-fetch] ${durationMs}ms error ${safeRequestPath(url)}`);
    }
  }
  return null;
}

async function wcFetch<T>(path: string, fallback: T): Promise<T> {
  try {
    const res = await fetchWithRetry(`${baseUrl()}${path}${path.includes('?') ? '&' : '?'}${authParams()}`, {
      next: { revalidate: 600, tags: ['wc-products'] },
    }, FETCH_TIMEOUT_MS, 1);
    if (!res) return fallback;
    if (!res.ok) return fallback;
    const text = await res.text();
    if (!text.startsWith('{') && !text.startsWith('[')) return fallback;
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

const PRODUCT_LIST_FIELDS = 'id,name,slug,sku,price,regular_price,sale_price,on_sale,featured,stock_status,date_created,short_description,images,categories,tags,attributes';
const CATEGORY_FIELDS = 'id,name,slug,description,count,parent';

/** WooCommerce returns names HTML-encoded; React would show "&amp;" to visitors. */
function decodeProductText(product: Product): Product {
  return {
    ...product,
    name: htmlToPlainText(product.name),
    ...(product.images && { images: product.images.map((image) => ({ ...image, alt: htmlToPlainText(image.alt) })) }),
    ...(product.categories && { categories: product.categories.map((category) => ({ ...category, name: htmlToPlainText(category.name) })) }),
  };
}

function toPriceNumber(product: Product): number {
  const candidates = [product.price, product.sale_price, product.regular_price];
  for (const value of candidates) {
    const parsed = Number(String(value ?? '').replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return Number.POSITIVE_INFINITY;
}

function capacityFromText(text: string): number | null {
  const normalized = text.toLowerCase();

  const batteryRack = normalized.match(/(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)\s*v\s*(\d+(?:\.\d+)?)\s*ah/);
  if (batteryRack) {
    const count = Number(batteryRack[1]);
    const volt = Number(batteryRack[2]);
    const ah = Number(batteryRack[3]);
    if (Number.isFinite(count) && Number.isFinite(volt) && Number.isFinite(ah)) {
      return count * volt * ah;
    }
  }

  // KW — real power, ranks slightly above KVA for the same number
  const kw = normalized.match(/(\d+(?:\.\d+)?)\s*kw\b/);
  if (kw) return Number(kw[1]) * 1_000_000 + 100_000;

  // KVA — apparent power, base scale
  const kva = normalized.match(/(\d+(?:\.\d+)?)\s*kva\b/);
  if (kva) return Number(kva[1]) * 1_000_000;

  const ah = normalized.match(/(\d+(?:\.\d+)?)\s*ah\b/);
  if (ah) return Number(ah[1]) * 1_000;

  // Watts — convert to KW scale (3000W = 3KW)
  const watts = normalized.match(/(\d+(?:\.\d+)?)\s*w\b/);
  if (watts) return (Number(watts[1]) / 1000) * 1_000_000 + 100_000;

  return null;
}

function extractCapacityScore(product: Product): number {
  const attrs = (product.attributes ?? [])
    .map((attr) => `${attr.name} ${(attr.options ?? []).join(' ')}`)
    .join(' ');
  const haystack = `${product.name} ${attrs}`;
  const fromText = capacityFromText(haystack);
  if (fromText !== null) return fromText;

  // Keep unknown capacities at the end while preserving deterministic ordering.
  return Number.POSITIVE_INFINITY;
}

function sortProductsByCapacityThenPrice(products: Product[]): Product[] {
  return [...products].sort((a, b) => {
    const capA = extractCapacityScore(a);
    const capB = extractCapacityScore(b);
    if (capA !== capB) {
      if (Number.isFinite(capA) && Number.isFinite(capB)) return capA - capB;
      return Number.isFinite(capA) ? -1 : 1;
    }

    const priceA = toPriceNumber(a);
    const priceB = toPriceNumber(b);
    if (priceA !== priceB) {
      if (Number.isFinite(priceA) && Number.isFinite(priceB)) return priceA - priceB;
      return Number.isFinite(priceA) ? -1 : 1;
    }

    return a.name.localeCompare(b.name);
  });
}

async function fetchProductsRaw(qs: URLSearchParams, revalidate = 300): Promise<{ products: Product[]; total: number }> {
  const res = await fetchWithRetry(
    `${baseUrl()}/products?${qs}&${authParams()}`,
    {
      next: { revalidate, tags: ['products-list', 'wc-products'] },
    },
    FETCH_TIMEOUT_MS,
    2
  );
  if (!res) throw new Error('Product fetch failed (no response)');
  if (!res.ok) throw new Error(`Product fetch failed (HTTP ${res.status})`);
  const text = await res.text();
  if (!text.startsWith('[')) throw new Error('Product fetch returned non-array response');

  return {
    products: (JSON.parse(text) as Product[]).map(decodeProductText),
    total: Number(res.headers.get('X-WP-Total') ?? 0),
  };
}

async function fetchAllProductsForDefaultSort(baseParams: URLSearchParams, revalidate = 300): Promise<{ products: Product[]; total: number }> {
  const firstQs = new URLSearchParams(baseParams.toString());
  firstQs.set('per_page', String(PRODUCTS_FETCH_PAGE_SIZE));
  firstQs.set('page', '1');

  const firstPage = await fetchProductsRaw(firstQs, revalidate);
  if (firstPage.total <= firstPage.products.length) {
    return { products: sortProductsByCapacityThenPrice(firstPage.products), total: firstPage.total };
  }

  const totalPages = Math.ceil(firstPage.total / PRODUCTS_FETCH_PAGE_SIZE);
  const remainingPageNumbers = Array.from({ length: Math.max(totalPages - 1, 0) }, (_, i) => i + 2);

  const rest = await Promise.all(
    remainingPageNumbers.map(async (pageNumber) => {
      const qs = new URLSearchParams(baseParams.toString());
      qs.set('per_page', String(PRODUCTS_FETCH_PAGE_SIZE));
      qs.set('page', String(pageNumber));
      return fetchProductsRaw(qs, revalidate);
    })
  );

  const allProducts = [
    ...firstPage.products,
    ...rest.flatMap((result) => result.products),
  ];

  return {
    products: sortProductsByCapacityThenPrice(allProducts),
    total: firstPage.total,
  };
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Generate stem variants of a word for fuzzy matching (invert → invert, inverter, inverters) */
function searchStems(word: string): string[] {
  const w = word.toLowerCase().trim();
  if (!w) return [];
  const stems = new Set<string>([w]);
  // Strip common suffixes to find the root
  const root = w.replace(/(?:ers?|s)$/, '');
  if (root && root.length >= 3) {
    stems.add(root);
    stems.add(root + 'er');
    stems.add(root + 'ers');
    stems.add(root + 's');
  }
  // Also handle words ending in 'er' → add 'ers' and vice versa
  if (w.endsWith('er') && w.length > 3) {
    stems.add(w + 's');
  }
  if (w.endsWith('ers') && w.length > 4) {
    stems.add(w.slice(0, -1)); // remove trailing s
  }
  if (w.endsWith('s') && w.length > 2) {
    stems.add(w.slice(0, -1)); // remove trailing s
  }
  return Array.from(stems);
}

/** Check if any search stem is a substring of the target text */
function fuzzyMatchStems(target: string, stems: string[]): boolean {
  return stems.some((stem) => target.includes(stem));
}

function isAccurateSearchMatch(product: Product, query: string): boolean {
  const tokens = normalizeSearchText(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return false;

  // Build stem variants for each token
  const tokenStems = tokens.map((token) => searchStems(token));

  const normalizedName = normalizeSearchText(product.name);
  const normalizedCategories = (product.categories ?? []).map((category) => normalizeSearchText(category.name));
  const normalizedTags = (product.tags ?? []).map((tag) => normalizeSearchText(tag.name));
  const normalizedSku = normalizeSearchText(product.sku ?? '');
  const normalizedDesc = normalizeSearchText(product.short_description?.replace(/<[^>]+>/g, '') ?? '');

  // Every token must match somewhere (name, category, tag, sku, or description)
  const matchesAll = tokenStems.every((stems) => {
    return (
      fuzzyMatchStems(normalizedName, stems) ||
      normalizedCategories.some((cat) => fuzzyMatchStems(cat, stems)) ||
      normalizedTags.some((tag) => fuzzyMatchStems(tag, stems)) ||
      fuzzyMatchStems(normalizedSku, stems) ||
      fuzzyMatchStems(normalizedDesc, stems)
    );
  });

  return matchesAll;
}

export const getFeaturedProducts = unstable_cache(
  async (): Promise<Product[]> => {
    const products = await wcFetch<Product[]>(`/products?featured=true&per_page=8&status=publish&_fields=${PRODUCT_LIST_FIELDS}`, []);
    return sortProductsByCapacityThenPrice(products);
  },
  ['featured-products'],
  { revalidate: 600, tags: ['featured-products'] }
);

export const getFlashSaleProducts = unstable_cache(
  async (): Promise<Product[]> => {
    // Fetch a wider pool so we can drop out-of-stock / non-discounted items
    // and still surface 3-4 genuinely discounted, in-stock products.
    const products = await wcFetch<Product[]>(`/products?on_sale=true&per_page=12&status=publish&_fields=${PRODUCT_LIST_FIELDS}`, []);
    const genuinelyDiscounted = products.filter((p) => {
      if (p.stock_status !== 'instock') return false;
      const regular = Number(p.regular_price);
      const sale = Number(p.sale_price || p.price);
      return Number.isFinite(regular) && Number.isFinite(sale) && regular > sale && sale > 0;
    });
    return sortProductsByCapacityThenPrice(genuinelyDiscounted).slice(0, 4);
  },
  ['flash-sale-products'],
  { revalidate: 600, tags: ['flash-sale-products'] }
);

export const getCategories = unstable_cache(
  async (): Promise<Category[]> => {
    return wcFetch<Category[]>(`/products/categories?per_page=100&hide_empty=true&_fields=${CATEGORY_FIELDS}`, []);
  },
  ['product-categories'],
  { revalidate: 60, tags: ['product-categories'] }
);

export const getProductBySlug = unstable_cache(
  async (slug: string): Promise<Product | null> => {
    const res = await fetchWithRetry(
      `${baseUrl()}/products?slug=${slug}&status=publish&_fields=id,name,slug,sku,price,regular_price,sale_price,on_sale,status,stock_status,short_description,description,images,categories,tags,featured,date_created,attributes,dimensions,weight&${authParams()}`,
      { next: { revalidate: 600, tags: ['product-by-slug', 'wc-products'] } },
      FETCH_TIMEOUT_MS,
      2
    );
    if (!res || !res.ok) throw new Error(`Failed to fetch product "${slug}"`);
    const text = await res.text();
    if (!text.startsWith('[')) return null;
    const products = (JSON.parse(text) as Product[]).map(decodeProductText);
    return products[0] ?? null;
  },
  ['product-by-slug'],
  { revalidate: 60, tags: ['product-by-slug'] }
);

export interface ProductsResult {
  products: Product[];
  total: number;
}

export const getProducts = unstable_cache(
  async ({
    category,
    category_id,
    min_price,
    max_price,
    tag,
    orderby,
    order,
    on_sale,
    page = 1,
    per_page = 9,
  }: {
    category?: string;
    category_id?: number | string;
    min_price?: string;
    max_price?: string;
    tag?: string;
    orderby?: string;
    order?: string;
    on_sale?: boolean;
    page?: number;
    per_page?: number;
  }): Promise<ProductsResult> => {
    // Resolve category slug to ID using cached lookup
    let categoryId: string | undefined = category_id ? String(category_id) : undefined;
    if (!categoryId && category) {
      const cat = await getCategoryBySlug(category);
      categoryId = cat?.id ? String(cat.id) : category;
    }

    const baseQs = new URLSearchParams({
      status: 'publish',
      _fields: PRODUCT_LIST_FIELDS,
      ...(categoryId && { category: categoryId }),
      ...(min_price && { min_price }),
      ...(max_price && { max_price }),
      ...(tag && { tag }),
      ...(orderby && { orderby }),
      ...(order && { order }),
      ...(on_sale && { on_sale: 'true' }),
    });

    const hasExplicitSort = Boolean(orderby || order);

    const qs = new URLSearchParams(baseQs.toString());
    qs.set('per_page', String(per_page));
    qs.set('page', String(page));
    if (!hasExplicitSort) {
      qs.set('orderby', 'menu_order');
      qs.set('order', 'asc');
    }

    return await fetchProductsRaw(qs, PUBLIC_PRODUCTS_REVALIDATE_SECONDS);
  },
  ['products-list'],
  { revalidate: 600, tags: ['products-list'] }
);

/**
 * Fetch ALL products by paginating through every page.
 * Use this instead of getProducts({ per_page: N }) when you need the
 * complete set (e.g. the "All" tab on /products).
 */
export const getAllProducts = unstable_cache(
  async (): Promise<ProductsResult> => {
    const baseQs = new URLSearchParams({
      status: 'publish',
      _fields: PRODUCT_LIST_FIELDS,
      per_page: String(PRODUCTS_FETCH_PAGE_SIZE),
      page: '1',
      orderby: 'menu_order',
      order: 'asc',
    });

    const firstPage = await fetchProductsRaw(baseQs, PUBLIC_PRODUCTS_REVALIDATE_SECONDS);
    if (firstPage.total <= firstPage.products.length) {
      return { products: firstPage.products, total: firstPage.total };
    }

    const totalPages = Math.ceil(firstPage.total / PRODUCTS_FETCH_PAGE_SIZE);
    const rest = await Promise.all(
      Array.from({ length: Math.max(totalPages - 1, 0) }, (_, i) => i + 2).map(async (pageNumber) => {
        const qs = new URLSearchParams(baseQs.toString());
        qs.set('page', String(pageNumber));
        return fetchProductsRaw(qs, PUBLIC_PRODUCTS_REVALIDATE_SECONDS);
      })
    );

    const allProducts = [...firstPage.products, ...rest.flatMap((r) => r.products)];
    return { products: allProducts, total: firstPage.total };
  },
  ['all-products'],
  { revalidate: 600, tags: ['products-list'] }
);

/**
 * Fetch ALL products for a given category by paginating through every page.
 * Use this instead of getProducts({ category_id, per_page: N }) when you need
 * the complete set for a category (e.g. building the "All" tab union).
 */
export const getAllProductsForCategory = unstable_cache(
  async (categoryId: number | string): Promise<ProductsResult> => {
    const baseQs = new URLSearchParams({
      status: 'publish',
      _fields: PRODUCT_LIST_FIELDS,
      category: String(categoryId),
      per_page: String(PRODUCTS_FETCH_PAGE_SIZE),
      page: '1',
      orderby: 'menu_order',
      order: 'asc',
    });

    const firstPage = await fetchProductsRaw(baseQs, PUBLIC_PRODUCTS_REVALIDATE_SECONDS);
    if (firstPage.total <= firstPage.products.length) {
      return { products: firstPage.products, total: firstPage.total };
    }

    const totalPages = Math.ceil(firstPage.total / PRODUCTS_FETCH_PAGE_SIZE);
    const rest = await Promise.all(
      Array.from({ length: Math.max(totalPages - 1, 0) }, (_, i) => i + 2).map(async (pageNumber) => {
        const qs = new URLSearchParams(baseQs.toString());
        qs.set('page', String(pageNumber));
        return fetchProductsRaw(qs, PUBLIC_PRODUCTS_REVALIDATE_SECONDS);
      })
    );

    const allProducts = [...firstPage.products, ...rest.flatMap((r) => r.products)];
    return { products: allProducts, total: firstPage.total };
  },
  ['all-products-for-category'],
  { revalidate: 600, tags: ['products-list'] }
);

export interface ProductReview {
  id: number;
  reviewer: string;
  review: string;
  rating: number;
  date_created: string;
  verified: boolean;
}

export const getProductReviews = unstable_cache(
  async (productId: number): Promise<ProductReview[]> => {
    try {
      const res = await fetchWithRetry(
        `${baseUrl()}/products/reviews?product=${productId}&per_page=10&status=approved&${authParams()}`,
        { next: { revalidate: 3600, tags: ['product-reviews'] } },
        FETCH_TIMEOUT_MS,
        1
      );
      if (!res) return [];
      if (!res.ok) return [];
      const text = await res.text();
      if (!text.startsWith('[')) return [];
      return JSON.parse(text) as ProductReview[];
    } catch {
      return [];
    }
  },
  ['product-reviews'],
  { revalidate: 3600, tags: ['product-reviews'] }
);

export async function getProductTags(): Promise<Tag[]> {
  return wcFetch<Tag[]>('/products/tags?per_page=20&hide_empty=true', []);
}

export const getCategoryBySlug = unstable_cache(
  async (slug: string): Promise<Category | null> => {
    const cats = await wcFetch<Category[]>(`/products/categories?slug=${slug}&_fields=${CATEGORY_FIELDS}`, []);
    return cats[0] ?? null;
  },
  ['category-by-slug'],
  { revalidate: 3600, tags: ['product-categories'] }
);

export async function searchProducts(query: string, _sort?: string, page = 1, per_page = 9): Promise<ProductsResult> {
  // Fetch all products (without WooCommerce search param) and filter locally
  // for smarter matching (stem variants, tags, sku, description)
  const baseQs = new URLSearchParams({
    status: 'publish',
    _fields: PRODUCT_LIST_FIELDS,
  });

  try {
    const { products: allProducts } = await fetchAllProductsForDefaultSort(baseQs, PUBLIC_PRODUCTS_REVALIDATE_SECONDS);
    const filteredProducts = allProducts.filter((product) => isAccurateSearchMatch(product, query));
    const start = (page - 1) * per_page;
    const end = start + per_page;
    return { products: filteredProducts.slice(start, end), total: filteredProducts.length };
  } catch {
    return { products: [], total: 0 };
  }
}

export async function getSubcategories(parentSlug: string): Promise<Category[]> {
  const parent = await getCategoryBySlug(parentSlug);
  if (!parent) return [];
  return wcFetch<Category[]>(`/products/categories?parent=${parent.id}&per_page=20`, []);
}

export const getSubcategoriesByParentId = unstable_cache(
  async (parentId: number): Promise<Category[]> => {
    return wcFetch<Category[]>(`/products/categories?parent=${parentId}&per_page=20&_fields=${CATEGORY_FIELDS}`, []);
  },
  ['subcategories-by-parent'],
  { revalidate: 3600, tags: ['product-categories'] }
);

// WordPress REST API base (without /wc/v3)
function wpBase() {
  return baseUrl().replace('/wp-json/wc/v3', '/wp-json/wp/v2');
}

async function wpFetch<T>(path: string, fallback: T): Promise<T> {
  try {
    const res = await fetchWithRetry(`${wpBase()}${path}`, {
      next: { revalidate: 300, tags: ['wordpress-content'] },
    }, 8000, 1);
    if (!res) return fallback;
    if (!res.ok) return fallback;
    const text = await res.text();
    if (!text.startsWith('{') && !text.startsWith('[')) return fallback;
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export const getStores = unstable_cache(
  async (): Promise<Store[]> => {
    try {
      const url = `${wpBase()}/prag_store?per_page=100&_fields=id,title,meta`;
      const res = await fetch(url, {
        next: {
          revalidate: 300,
          tags: ['wc-stores', 'wordpress-content'],
        },
      });
      if (!res.ok) return [];
      const data = await res.json() as Array<{ id: number; title: { rendered: string }; meta: Record<string, string> }>;
      return data.map((s) => ({
        id: s.id,
        name: htmlToPlainText(s.title?.rendered),
        city: s.meta?.city ?? '',
        address: s.meta?.address ?? '',
        phone: s.meta?.phone ?? '',
        map_url: s.meta?.map_url ?? '',
        type: (s.meta?.store_type as Store['type']) ?? 'prag',
        logo: s.meta?.logo_url
          ? {
              src: s.meta.logo_url,
              alt: s.meta?.logo_alt ?? s.title?.rendered ?? '',
            }
          : undefined,
      }));
    } catch {
      return [];
    }
  },
  ['prag-stores'],
  { revalidate: 300, tags: ['wc-stores', 'wordpress-content'] }
);

export async function getProductsForCompare(slugs: string[]): Promise<Product[]> {
  if (!slugs.length) return [];
  const results = await Promise.allSettled(slugs.map((slug) => getProductBySlug(slug)));
  return results
    .filter((r): r is PromiseFulfilledResult<Product | null> => r.status === 'fulfilled')
    .map(r => r.value)
    .filter((p): p is Product => p !== null);
}

export interface WPPage {
  id: number;
  slug: string;
  title: { rendered: string };
  content: { rendered: string };
  excerpt: { rendered: string };
  yoast_head_json?: { title?: string; description?: string };
}

export const getPage = unstable_cache(
  async (slug: string): Promise<WPPage | null> => {
    const pages = await wpFetch<WPPage[]>(`/pages?slug=${slug}&_fields=id,slug,title,content,excerpt,yoast_head_json`, []);
    return pages[0] ?? null;
  },
  ['wp-page'],
  { revalidate: 3600, tags: ['wordpress-content'] }
);

export interface ContactFormData {
  name: string;
  email: string;
  phone?: string;
  company?: string;
  enquiry_type?: string;
  message: string;
  turnstileToken?: string;
}

export async function submitContactForm(data: ContactFormData): Promise<{ success: boolean }> {
  try {
    const res = await fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return { success: res.ok };
  } catch {
    return { success: false };
  }
}

export interface WPPost {
  id: number;
  slug: string;
  title: { rendered: string };
  content: { rendered: string };
  excerpt: { rendered: string };
  date: string;
  featured_media: number;
  _embedded?: { 'wp:featuredmedia'?: [{ source_url: string; alt_text: string }] };
  categories: number[];
  tags: number[];
  acf?: Record<string, unknown>;
}

export interface WPCategory {
  id: number;
  name: string;
  slug: string;
  count: number;
}

export const getPosts = unstable_cache(
  async ({
    category,
    per_page = 9,
    page = 1,
  }: { category?: string; per_page?: number; page?: number } = {}): Promise<{ posts: WPPost[]; total: number }> => {
    const qs = new URLSearchParams({
      per_page: String(per_page),
      page: String(page),
      _embed: '1',
      ...(category && { categories: category }),
    });
    try {
      const res = await fetch(`${wpBase()}/posts?${qs}`, { next: { revalidate: 300, tags: ['wordpress-content'] } });
      if (!res.ok) return { posts: [], total: 0 };
      const text = await res.text();
      if (!text.startsWith('[')) return { posts: [], total: 0 };
      return { posts: JSON.parse(text) as WPPost[], total: Number(res.headers.get('X-WP-Total') ?? 0) };
    } catch {
      return { posts: [], total: 0 };
    }
  },
  ['wp-posts'],
  { revalidate: 300, tags: ['wordpress-content'] }
);

export const getPostBySlug = unstable_cache(
  async (slug: string): Promise<WPPost | null> => {
    const posts = await wpFetch<WPPost[]>(`/posts?slug=${slug}&_embed=1`, []);
    return posts[0] ?? null;
  },
  ['wp-post-by-slug'],
  { revalidate: 3600, tags: ['wordpress-content'] }
);

export const getPostCategories = unstable_cache(
  async (): Promise<WPCategory[]> => {
    return wpFetch<WPCategory[]>('/categories?per_page=20&hide_empty=true', []);
  },
  ['wp-post-categories'],
  { revalidate: 3600, tags: ['wordpress-content'] }
);

export interface TechDocument {
  id: number;
  title: string;
  file_url: string;
  file_type: string;
  file_size: string;
  pages: string;
  product_id: number;
}

export const getTechDocuments = unstable_cache(
  async (productId?: number): Promise<TechDocument[]> => {
    try {
      const path = '/prag_document?per_page=100&_fields=id,title,meta';
      const docs = await wpFetch<Array<{ id: number; title: { rendered: string }; meta: Record<string, string> }>>(path, []);
      const normalized = docs.map((d) => ({
        id: d.id,
        title: d.title?.rendered ?? '',
        file_url: d.meta?.file_url ?? '',
        file_type: d.meta?.file_type ?? '',
        file_size: d.meta?.file_size ?? '',
        pages: d.meta?.pages ?? '',
        product_id: Number(d.meta?.product_id ?? 0),
      })).filter((d) => d.file_url);

      if (!productId) return normalized;

      // Always enforce product-level filtering client-side to avoid shared/global docs
      // when the WordPress endpoint ignores meta_key/meta_value query arguments.
      return normalized.filter((d) => d.product_id === productId);
    } catch {
      return [];
    }
  },
  ['tech-documents'],
  { revalidate: 60, tags: ['tech-documents'] }
);

export interface SiteSettings {
  contact_phone: string;
  contact_email: string;
  whatsapp: string;
  address: string;
  business_hours_weekday: string;
  business_hours_saturday: string;
  announcement_bar: string;
  site_under_construction: boolean;
  under_construction_title: string;
  under_construction_message: string;
  footer_description: string;
  footer_columns: { title: string; links: { label: string; link: string }[] }[];
  header_menu: { label: string; link: string }[];
  brand_banner_kicker: string;
  brand_banner_title: string;
  brand_banner_description: string;
  brand_banner_cta: string;
  brand_banner_link: string;
  brand_banner_whatsapp_text: string;
  brand_banner_image: string;
  brand_banner_enabled: boolean;
  brand_banner_mode: 'text' | 'image';
  brand_banners: { image: string; link: string; enabled: boolean }[];
  slideout_chat_enabled: boolean;
  slideout_chat_title: string;
  slideout_chat_subtitle: string;
  slideout_chat_message: string;
  // Homepage section visibility toggles
  checkout_faq_enabled: boolean;
  shop_by_need_enabled: boolean;
  flash_sales_enabled: boolean;
  best_sellers_enabled: boolean;
  featured_section_enabled: boolean;
  // Best Sellers section content (homepage "Most Popular Right Now")
  best_sellers_kicker: string;
  best_sellers_title: string;
  best_sellers_view_all_text: string;
  best_sellers_view_all_link: string;
  // Single product page section visibility toggles
  product_assurance_enabled: boolean;
  product_stats_enabled: boolean;
  product_showrooms_enabled: boolean;
  final_cta_title: string;
  final_cta_subtitle: string;
  final_cta_shop_text: string;
  final_cta_shop_link: string;
  final_cta_whatsapp_text: string;
  checkout_faq_kicker: string;
  checkout_faq_title: string;
  checkout_faq_subtitle: string;
  checkout_faq_link_text: string;
  checkout_faq_link_url: string;
  checkout_faq_items: { question: string; answer: string }[];
  checkout_faq_banner_enabled: boolean;
  checkout_faq_banner_image: string;
  checkout_faq_banner_link: string;
  testimonial_enabled: boolean;
  testimonial_title: string;
  testimonial_subtitle: string;
  testimonial_items: { rating: number; quote: string; name: string; location: string; product: string; image: string }[];
  home_need_enabled: boolean;
  home_need_title: string;
  home_need_subtitle: string;
  home_need_items: { title: string; description: string; cta: string; link: string; icon: string; image: string }[];
  // Trust Signal ("Why People Buy PRAG" / "Buy With Confidence") — above Flash Sales
  trust_signal_enabled: boolean;
  trust_signal_kicker: string;
  trust_signal_title: string;
  trust_signal_banner_heading: string;
  trust_signal_stats: { value: string; label: string }[];
  trust_signal_badges: { label: string }[];
  // Installation showcase — real photos of PRAG systems installed across
  // Nigeria, shown as a gallery with location labels. Admin uploads real
  // installation photos via Prag-Admin; fallbacks are placeholder images.
  trust_signal_installations: { image: string; location: string; caption: string }[];
  // Power Calculator Q&A (homepage, above Final CTA) — conversion-focused
  // accordion that answers sizing questions and drives users to the calculator.
  power_calculator_enabled: boolean;
  power_calculator_kicker: string;
  power_calculator_title: string;
  power_calculator_subtitle: string;
  power_calculator_link_text: string;
  power_calculator_link_url: string;
  power_calculator_items: { question: string; answer: string }[];
  hero_background: string;
  slide_transition: string;
  socials: { facebook: string; instagram: string; linkedin: string; twitter: string; whatsapp: string };
  slides: { title: string; description: string; cta: string; link: string; productImage: string; productAlt: string; backgroundImage?: string; showProductImage?: boolean; enabled?: boolean }[];
  categories: { name: string; slug: string; image: string }[];
  hidden_categories: string[];
  category_order: string[];
  subcategory_order: Record<string, string[]>;
  // Shipping method descriptions (shown at checkout)
  shipping_local_pickup_description: string;
  shipping_custom_delivery_description: string;
}

const SETTINGS_FALLBACK: SiteSettings = {
  contact_phone: '+2348032170129',
  contact_email: 'sales@prag.global',
  whatsapp: '+2348032170129',
  address: '14 Industrial Layout, Victoria Island, Lagos, Nigeria',
  business_hours_weekday: 'Mon–Fri: 8:00 AM – 6:00 PM',
  business_hours_saturday: 'Sat: 9:00 AM – 2:00 PM',
  announcement_bar: '',
  site_under_construction: false,
  under_construction_title: 'We are coming back soon',
  under_construction_message: 'We are currently making improvements to serve you better. Please check back shortly.',
  footer_description: 'Nigeria\'s leading power engineering company. We design, supply and install power solutions for homes, businesses and industrial facilities across the country.',
  footer_columns: [
    { title: 'Products', links: [
      { label: 'Batteries', link: '/products/batteries' },
      { label: 'Stabilizers', link: '/products/voltage-stabilizers' },
      { label: 'Inverter', link: '/products/inverters' },
      { label: 'Solar', link: '/products/solar' },
    ]},
    { title: 'Company', links: [
      { label: 'About us', link: '/about' },
      { label: 'PRAG Stores', link: '/stores' },
      { label: 'Knowledge Center', link: '/knowledge-center' },
      { label: 'Become a Distributor', link: '/distributor' },
    ]},
    { title: 'Support', links: [
      { label: 'Contact Us', link: '/contact' },
      { label: 'FAQ', link: '/faq' },
      { label: 'Power Calculator', link: '/power-calculator' },
      { label: 'Compare Products', link: '/compare' },
      { label: 'Technical Resources', link: '/resources' },
      { label: 'Shipping Policy', link: '/shipping-policy' },
      { label: 'Return policy', link: '/return-policy' },
    ]},
    { title: 'Socials', links: [
      { label: 'Facebook', link: 'https://www.facebook.com/pragpowersolutions' },
      { label: 'Instagram', link: 'https://www.instagram.com/prag_ng/' },
      { label: 'LinkedIn', link: 'https://www.linkedin.com/company/prag/' },
      { label: 'Twitter / X', link: 'https://x.com/PRAG_Ng' },
    ]},
  ],
  header_menu: [
    { label: 'Stabilizer', link: '/products/voltage-stabilizers' },
    { label: 'Inverter', link: '/products/inverters' },
    { label: 'Solar', link: '/products/solar' },
    { label: 'Batteries', link: '/products/batteries' },
  ],
  brand_banner_kicker: 'HELP ME CHOOSE',
  brand_banner_title: 'Not Sure What to Buy?',
  brand_banner_description: 'Tell us what you want to power and we\'ll help you find the right PRAG setup.',
  brand_banner_cta: 'Use Power Calculator',
  brand_banner_link: '/power-calculator',
  brand_banner_whatsapp_text: 'Ask PRAG on WhatsApp',
  brand_banner_image: '',
  brand_banner_enabled: true,
  brand_banner_mode: 'text',
  brand_banners: [],
  slideout_chat_enabled: true,
  slideout_chat_title: 'Not sure what to pick?',
  slideout_chat_subtitle: 'Chat with us',
  slideout_chat_message: 'Hi PRAG team, I was browsing your product pages and need help choosing the right product. Can you assist?',
  checkout_faq_enabled: true,
  shop_by_need_enabled: true,
  flash_sales_enabled: true,
  best_sellers_enabled: true,
  featured_section_enabled: true,
  best_sellers_kicker: 'Best Sellers',
  best_sellers_title: 'Most Popular Right Now',
  best_sellers_view_all_text: 'View all products',
  best_sellers_view_all_link: '/products',
  product_assurance_enabled: true,
  product_stats_enabled: true,
  product_showrooms_enabled: true,
  final_cta_title: 'Ready for More Reliable Power?',
  final_cta_subtitle: 'Shop PRAG power solutions for your home today.',
  final_cta_shop_text: 'Shop Now',
  final_cta_shop_link: '/products',
  final_cta_whatsapp_text: 'Chat with PRAG on WhatsApp',
  checkout_faq_kicker: 'FAQ',
  checkout_faq_title: 'Still deciding? Here\'s what you need to know before you buy.',
  checkout_faq_subtitle: 'Straight answers on sizing, warranty, delivery and installation — so you can shop with confidence and never second-guess your power setup.',
  checkout_faq_link_text: 'Find your perfect inverter size',
  checkout_faq_link_url: '/power-calculator',
  checkout_faq_items: [
    { question: 'Which inverter size should I buy?', answer: 'The right inverter size depends on the total wattage of the appliances you want to power and how long you need them running. Add up the wattage of your essential loads (fridge, lights, TV, fans) and add a 20–30% buffer for surge power. Use our Power Calculator for an instant recommendation, or chat with our team for a tailored sizing.' },
    { question: 'How do I know what battery I need?', answer: 'Battery sizing depends on your inverter size, how long you want backup power, and your daily energy usage. A 12V system works for small setups, while 48V is better for larger loads. Lithium batteries last longer and charge faster than lead-acid. Use our Power Calculator or talk to our team to match the right battery capacity (Ah) to your inverter and runtime needs.' },
    { question: 'How long will my battery last?', answer: 'Battery runtime depends on capacity (kWh), the load you are running, and battery chemistry. A 2.4kWh lithium battery powering a 300W load gives roughly 6–7 hours of backup. Lithium batteries typically last 5–10 years with proper use, while lead-acid batteries last 2–4 years. Our team can help you estimate runtime for your specific setup.' },
    { question: 'Do PRAG products come with warranty?', answer: 'Yes. All PRAG products come with a manufacturer\'s warranty — typically 5 years for inverters and stabilizers, and up to 10 years for lithium batteries. Warranty covers manufacturing defects and component failures under normal use. Your warranty is activated automatically at purchase.' },
    { question: 'Do you deliver nationwide?', answer: 'Yes, we deliver to all 36 states in Nigeria. Orders within Lagos arrive within 1–2 business days, while other states typically take 2–5 business days. Shipping is free on orders over ₦500,000. You will receive tracking details once your order is dispatched.' },
    { question: 'Can I get help choosing the right product?', answer: 'Absolutely. You can use our Power Calculator for an instant recommendation, chat with us on WhatsApp, call our support line, or visit any PRAG store. Our team will guide you to the right inverter, battery, or solar setup based on your budget and power needs.' },
    { question: 'Can PRAG help with installation?', answer: 'Yes. PRAG offers professional installation through our certified engineers and authorized partner network across Nigeria. We handle everything from residential inverter setups to full solar installations. Schedule an installation by contacting us or visiting a PRAG store after your purchase.' },
  ],
  checkout_faq_banner_enabled: true,
  checkout_faq_banner_image: 'https://central.prag.global/wp-content/uploads/2026/04/eebd514c0d3e75e4f32cb8fd691c7b3613fd99d5.png',
  checkout_faq_banner_link: '/products/inverters',
  testimonial_enabled: true,
  testimonial_title: 'Trusted in Homes Across Nigeria',
  testimonial_subtitle: 'Real reviews from real PRAG customers who took control of their power.',
  testimonial_items: [
    { rating: 5, quote: 'I bought a 3.5kVA inverter and two lithium batteries for my flat. From the day it was installed, I have not had a single dark night. The team came, sized everything properly, and installed it clean. Worth every naira.', name: 'Chidi', location: 'Lekki, Lagos', product: '3.5kVA Inverter + Lithium Battery', image: '' },
    { rating: 5, quote: 'The stabilizer saved my fridge and TV during the voltage spikes in our area. It has been running silently for eight months now — no issues at all. PRAG makes solid products.', name: 'Aisha', location: 'Kano', product: '5kVA Voltage Stabilizer', image: '' },
    { rating: 5, quote: 'I was tired of spending on fuel. PRAG set up a solar system for my home and I barely touch my generator now. Installation was professional and the support team answered every question.', name: 'Emeka', location: 'Port Harcourt', product: 'Solar System Installation', image: '' },
  ],
  home_need_enabled: true,
  home_need_title: 'Power Your Home Your Way',
  home_need_subtitle: 'Whatever your setup, PRAG has a reliable power solution sized for how you actually live.',
  home_need_items: [
    { title: 'For Apartments', description: 'Compact inverter and battery combos that fit tight spaces and keep your essentials running through every outage.', cta: 'Get Recommendations', link: '/home-needs/apartments', icon: '', image: 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?w=800&q=80' },
    { title: 'For Family Homes', description: 'Higher-capacity inverters with extended-life lithium batteries for longer runtime across more rooms and appliances.', cta: 'Get Recommendations', link: '/home-needs/family-homes', icon: '', image: 'https://images.unsplash.com/photo-1568605114967-8130f81a6e54?w=800&q=80' },
    { title: 'For Home Offices', description: 'Quiet, clean power that keeps your laptop, internet router, and essential devices online without missing a beat.', cta: 'Get Recommendations', link: '/home-needs/home-offices', icon: '', image: 'https://images.unsplash.com/photo-1593696954577-ab3d39817b21?w=800&q=80' },
    { title: 'For Solar Homes', description: 'Solar panels and hybrid inverters that cut your grid and generator dependence — and your fuel bill.', cta: 'Get Recommendations', link: '/home-needs/solar-homes', icon: '', image: 'https://images.unsplash.com/photo-1509391366360-2e959784a276?w=800&q=80' },
  ],
  trust_signal_enabled: true,
  trust_signal_kicker: 'Why People Buy PRAG',
  trust_signal_title: 'Buy With Confidence',
  trust_signal_banner_heading: 'Trusted by thousands of homes & businesses across Nigeria',
  trust_signal_stats: [
    { value: '36', label: 'States Covered' },
    { value: '15+', label: 'Years of Power Industry Experience' },
    { value: '50K+', label: 'Systems Installed' },
  ],
  trust_signal_badges: [
    { label: 'Product Warranty' },
    { label: 'Nationwide Delivery' },
    { label: 'Expert Support' },
    { label: 'Secure Checkout' },
  ],
  trust_signal_installations: [
    { image: 'https://images.unsplash.com/photo-1509391366360-2e959784a276?w=800&q=80', location: 'Lagos', caption: '5KVA solar hybrid — Lekki home' },
    { image: 'https://images.unsplash.com/photo-1546074177-9dda8f5d6e3f?w=800&q=80', location: 'Abuja', caption: '10KVA inverter system — Maitama office' },
    { image: 'https://images.unsplash.com/photo-1466611653911-95081537e5b7?w=800&q=80', location: 'Port Harcourt', caption: '30KVA stabilizer — industrial site' },
  ],
  power_calculator_enabled: true,
  power_calculator_kicker: 'POWER CALCULATOR',
  power_calculator_title: 'Not sure what size you need? Let\u2019s work it out.',
  power_calculator_subtitle: 'Answer a few quick questions about what you want to power and we\u2019ll recommend the right inverter, battery, and solar setup in seconds \u2014 no guesswork.',
  power_calculator_link_text: 'Open the Power Calculator',
  power_calculator_link_url: '/power-calculator',
  power_calculator_items: [
    { question: 'How does the Power Calculator work?', answer: 'Tell us which appliances you want to run and for how long. The calculator adds up your total wattage, factors in surge power and backup runtime, then recommends a PRAG inverter and battery combination sized to your actual load \u2014 no guesswork.' },
    { question: 'What do I need to know before I start?', answer: 'Have a rough list of the appliances you want to power (fridge, lights, TV, fans) and an idea of how many hours of backup you need. You don\u2019t need exact wattage \u2014 our calculator uses typical values and lets you adjust.' },
    { question: 'Will it recommend the right battery too?', answer: 'Yes. Based on your inverter size and desired runtime, the calculator suggests a battery capacity (Ah) and chemistry \u2014 lithium or lead-acid \u2014 so your backup lasts as long as you need it to.' },
    { question: 'Can it size a solar setup?', answer: 'Yes. If you want to reduce your grid or generator use, the calculator can recommend solar panels and a hybrid inverter sized to your daily energy usage and location.' },
    { question: 'What if I\u2019m not sure about my load?', answer: 'No problem. Start with your essentials \u2014 lights, fans, TV, and a fridge \u2014 and add from there. You can also chat with our team on WhatsApp and a PRAG engineer will help you build your load list.' },
    { question: 'Is the recommendation a quote?', answer: 'It\u2019s a sizing guide. Once you have your recommendation, you can shop the suggested products directly, request a formal quote, or schedule a free consultation with our team.' },
  ],
  hero_background: 'https://central.prag.global/wp-content/uploads/2026/08/themage.jpeg',
  slide_transition: 'blur',
  socials: {
    facebook: 'https://www.facebook.com/pragpowersolutions',
    instagram: 'https://www.instagram.com/prag_ng/',
    linkedin: 'https://www.linkedin.com/company/prag/',
    twitter: '',
    whatsapp: 'https://wa.me/2348032170129',
  },
  slides: [
    { title: 'Low, High, or Unstable Voltage?', description: 'Stable Power & Protection for your Appliances and Equipment.', cta: 'Explore PRAG Stabilizers', link: '/products/voltage-stabilizers', productImage: 'https://central.prag.global/wp-content/uploads/2026/08/image-removebg-preview-1.png', productAlt: 'Residential Inverter', backgroundImage: 'https://central.prag.global/wp-content/uploads/2026/08/stabforprag-2.webp', showProductImage: false },
    { title: 'Frequent Power Outages?', description: 'Keep Your Home or Business Powered Without Interruption.', cta: 'Explore PRAG Inverters', link: '/products/inverters', productImage: 'https://central.prag.global/wp-content/uploads/2026/04/eebd514c0d3e75e4f32cb8fd691c7b3613fd99d5.png', productAlt: 'Heavy Duty Inverter', backgroundImage: 'https://central.prag.global/wp-content/uploads/2026/08/inverter-banner.webp', showProductImage: false },
    { title: 'Reliable Energy Storage', description: 'Ensure Dependable Backup Power With High-Performance Battery Systems.', cta: 'Explore PRAG Batteries', link: '/products/batteries', productImage: 'https://central.prag.global/wp-content/uploads/2026/07/image-removebg-preview-1-1.png', productAlt: 'Premium Batteries', backgroundImage: 'https://central.prag.global/wp-content/uploads/2026/08/battriesprag.webp', showProductImage: false },
    { title: 'Grid or Generator Dependence?', description: 'Generate Your Own Power and Achieve Energy Independence.', cta: 'Explore PRAG Solar', link: '/products/solar', productImage: 'https://central.prag.global/wp-content/uploads/2026/04/b5564cf299de3eea9dbe804a547cf74e99bc41a7.png', productAlt: 'Premium Solar', backgroundImage: 'https://central.prag.global/wp-content/uploads/2026/08/thesolarbannerr.webp', showProductImage: false },
  ],
  categories: [
    { name: 'Voltage Stabilizers', slug: 'voltage-stabilizers', image: 'https://central.prag.global/wp-content/uploads/2026/04/7ee70985fdddba92a39a6e67f80ec4773cbf34fd.png' },
    { name: 'Inverters', slug: 'inverters', image: 'https://central.prag.global/wp-content/uploads/2026/04/eebd514c0d3e75e4f32cb8fd691c7b3613fd99d5-1.png' },
    { name: 'Batteries', slug: 'batteries', image: 'https://central.prag.global/wp-content/uploads/2026/04/dd4b835690b546ee636b7659added08cd02d9891.png' },
    { name: 'Solar Panels', slug: 'solar', image: 'https://central.prag.global/wp-content/uploads/2026/04/b5564cf299de3eea9dbe804a547cf74e99bc41a7.png' },
  ],
  hidden_categories: [],
  category_order: ['voltage-stabilizers', 'inverters', 'batteries', 'solar'],
  subcategory_order: {},
  shipping_local_pickup_description: 'Pick up your order from any of our PRAG showrooms in Lagos or Abuja. Choose the branch most convenient for you at checkout.',
  shipping_custom_delivery_description: 'Need a tailored shipping arrangement? Chat with our support team to arrange delivery that fits your location and schedule. Shipping costs are calculated based on your destination — no flat-rate or free shipping applies.',
};

export const getSiteSettings = unstable_cache(
  async (): Promise<SiteSettings> => {
    try {
      const res = await fetchWithRetry(
        `${process.env.NEXT_PUBLIC_WP_API_URL ?? 'https://central.prag.global/wp-json'}/prag-core/v1/settings`,
        {
          next: {
            revalidate: PUBLIC_CONTENT_REVALIDATE_SECONDS,
            tags: ['wc-settings', 'wordpress-content'],
          },
        },
        FETCH_TIMEOUT_MS,
        1
      );
      if (!res || !res.ok) return SETTINGS_FALLBACK;
      const data = await res.json();
      // Deep merge: fallback fills any missing keys
      // Only use fallbacks for fields that are truly missing (undefined/null)
      // Respect saved values even if they're empty arrays/strings
      return {
        ...SETTINGS_FALLBACK,
        ...data,
        socials: { ...SETTINGS_FALLBACK.socials, ...(data.socials ?? {}) },
        slides: Array.isArray(data.slides) ? data.slides : SETTINGS_FALLBACK.slides,
        categories: Array.isArray(data.categories) ? data.categories : SETTINGS_FALLBACK.categories,
        checkout_faq_items: Array.isArray(data.checkout_faq_items) ? data.checkout_faq_items : SETTINGS_FALLBACK.checkout_faq_items,
        power_calculator_items: Array.isArray(data.power_calculator_items) ? data.power_calculator_items : SETTINGS_FALLBACK.power_calculator_items,
        testimonial_items: Array.isArray(data.testimonial_items) ? data.testimonial_items : SETTINGS_FALLBACK.testimonial_items,
        home_need_items: Array.isArray(data.home_need_items) ? data.home_need_items : SETTINGS_FALLBACK.home_need_items,
        trust_signal_stats: Array.isArray(data.trust_signal_stats) ? data.trust_signal_stats : SETTINGS_FALLBACK.trust_signal_stats,
        trust_signal_badges: Array.isArray(data.trust_signal_badges) ? data.trust_signal_badges : SETTINGS_FALLBACK.trust_signal_badges,
        trust_signal_installations: Array.isArray(data.trust_signal_installations) ? data.trust_signal_installations : SETTINGS_FALLBACK.trust_signal_installations,
        footer_columns: Array.isArray(data.footer_columns) ? data.footer_columns : SETTINGS_FALLBACK.footer_columns,
        header_menu: Array.isArray(data.header_menu) ? data.header_menu : SETTINGS_FALLBACK.header_menu,
        hidden_categories: Array.isArray(data.hidden_categories) ? data.hidden_categories : [],
        category_order: Array.isArray(data.category_order) ? data.category_order : SETTINGS_FALLBACK.category_order,
        subcategory_order: data.subcategory_order && typeof data.subcategory_order === 'object' ? data.subcategory_order : {},
      };
    } catch {
      return SETTINGS_FALLBACK;
    }
  },
  ['site-settings'],
  { revalidate: 60, tags: ['site-settings'] }
);

export interface CustomTab {
  title: string;
  id: string;
  content: string;
}

export const getProductCustomTabs = unstable_cache(
  async (productId: number): Promise<CustomTab[]> => {
    try {
      const wpApi = process.env.NEXT_PUBLIC_WP_API_URL ?? 'https://central.prag.global/wp-json';
      const res = await fetchWithRetry(`${wpApi}/prag-core/v1/products/${productId}/custom-tabs`, {
        next: { revalidate: 3600, tags: ['product-custom-tabs'] },
      }, FETCH_TIMEOUT_MS, 1);
      if (!res) return [];
      if (!res.ok) return [];
      const text = await res.text();
      if (!text.startsWith('[')) return [];
      return JSON.parse(text) as CustomTab[];
    } catch {
      return [];
    }
  },
  ['product-custom-tabs'],
  { revalidate: 60, tags: ['product-custom-tabs'] }
);

export function shopUrl(product: Pick<Product, 'slug' | 'categories'>) {
  const shopBase = (process.env.NEXT_PUBLIC_SHOP_URL ?? 'https://shop.prag.global').replace(/\/$/, '');
  const categorySlug = product.categories?.[0]?.slug ?? 'products';
  return `${shopBase}/products/${categorySlug}/${product.slug}`;
}

export function productUrl(product: Pick<Product, 'slug' | 'categories'>) {
  const categorySlug = product.categories[0]?.slug ?? 'products';
  return `/products/${categorySlug}/${product.slug}`;
}

export function formatPrice(price: string) {
  return `₦${Number(price).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

/**
 * Remove products that belong ONLY to hidden categories. A product is
 * kept as long as at least one of its categories is visible — this
 * prevents losing products that straddle a visible and a hidden category.
 */
export function filterHiddenProducts<T extends { categories?: { slug: string }[] }>(
  products: T[],
  hiddenSlugs: string[] | Set<string> | undefined
): T[] {
  if (!hiddenSlugs) return products;
  const hidden = hiddenSlugs instanceof Set ? hiddenSlugs : new Set(hiddenSlugs);
  if (hidden.size === 0) return products;
  return products.filter((p) => {
    const cats = p.categories ?? [];
    if (cats.length === 0) return true; // no categories — keep
    return cats.some((c) => !hidden.has(c.slug));
  });
}

/**
 * True when a single product belongs ONLY to hidden categories
 * (i.e. it has no visible category at all).
 */
export function isProductHidden<T extends { categories?: { slug: string }[] }>(
  product: T,
  hiddenSlugs: string[] | Set<string> | undefined
): boolean {
  if (!hiddenSlugs) return false;
  const hidden = hiddenSlugs instanceof Set ? hiddenSlugs : new Set(hiddenSlugs);
  if (hidden.size === 0) return false;
  const cats = product.categories ?? [];
  if (cats.length === 0) return false;
  return !cats.some((c) => !hidden.has(c.slug));
}

export const getAllProductSlugs = unstable_cache(
  async (): Promise<{ slug: string; category: string }[]> => {
    try {
      const slugs: { slug: string; category: string }[] = [];
      let page = 1;
      const perPage = 100;
      let hasMore = true;
      while (hasMore) {
        const res = await fetchWithRetry(
          `${baseUrl()}/products?status=publish&per_page=${perPage}&page=${page}&_fields=slug,categories&${authParams()}`,
          { next: { revalidate: 3600, tags: ['all-product-slugs'] } },
          FETCH_TIMEOUT_MS,
          1
        );
        if (!res || !res.ok) break;
        const text = await res.text();
        if (!text.startsWith('[')) break;
        const products = JSON.parse(text) as { slug: string; categories: { slug: string }[] }[];
        if (products.length === 0) break;
        for (const p of products) {
          slugs.push({ slug: p.slug, category: p.categories?.[0]?.slug ?? 'products' });
        }
        hasMore = products.length === perPage;
        page += 1;
      }
      return slugs;
    } catch {
      return [];
    }
  },
  ['all-product-slugs'],
  { revalidate: 60, tags: ['all-product-slugs'] }
);
