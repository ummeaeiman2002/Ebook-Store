export type EbookStatus = "draft" | "published" | "archived";

export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "failed"
  | "cancelled"
  | "refunded";

export type PdfStatus = "pending" | "generating" | "ready" | "failed";

/**
 * Currencies the store can charge in. PKR amounts are stored as whole rupees,
 * USD amounts as cents. The buyer's currency is resolved server-side.
 */
export type StoreCurrency = "PKR" | "USD";

/** Manual payment options the store owner accepts. */
export type ManualPaymentMethodId = "bank_transfer" | "jazzcash" | "easypaisa";

export type ManualPaymentMethod = {
  id: ManualPaymentMethodId;
  label: string;
  accountName: string;
  accountNumber: string;
  bankName: string | null;
  iban: string | null;
  swift: string | null;
};

export type ManualPaymentConfig = {
  methods: ManualPaymentMethod[];
  instructions: string | null;
  whatsapp: string | null;
};

export type ManualPaymentStatus = "pending_review" | "approved" | "rejected";

export type ManualPaymentSubmission = {
  id: string;
  order_id: string;
  payment_method: ManualPaymentMethodId;
  reference: string;
  /** Amount the buyer says they sent (PKR); null on older proofs. */
  stated_amount_pkr: number | null;
  /** Amount the buyer says they sent (USD cents); null for PKR proofs. */
  stated_amount_usd_cents: number | null;
  note: string | null;
  /** Private storage path of the buyer's payment screenshot, if any. */
  screenshot_path: string | null;
  status: ManualPaymentStatus;
  submitted_at: string;
  reviewed_at: string | null;
  rejection_reason: string | null;
};

export type Ebook = {
  id: string;
  title: string;
  slug: string;
  description: string;
  price_pkr: number;
  price_usd_cents: number | null;
  cover_path: string | null;
  pdf_path: string | null;
  /** Release moment for pre-orders; null means already released. */
  release_at: string | null;
  /** PKR price charged while release_at is in the future. */
  preorder_price_pkr: number | null;
  /** USD price (cents) charged while release_at is in the future. */
  preorder_price_usd_cents: number | null;
  /** Whether the free sample is offered for this ebook. */
  sample_enabled: boolean;
  /** Opening pages included in the free sample (1-50). */
  sample_page_count: number;
  /** Private storage path of the cached sample PDF, once generated. */
  sample_path: string | null;
  /** Cache key of the source the cached sample was built from. */
  sample_source_key: string | null;
  status: EbookStatus;
  created_at: string;
  updated_at: string;
  /** Polar product mirroring this ebook's USD price, created on demand. */
  polar_product_id?: string | null;
  polar_price_id?: string | null;
  polar_price_amount_cents?: number | null;
};

export type PublishedEbook = Pick<
  Ebook,
  | "id"
  | "title"
  | "slug"
  | "description"
  | "price_pkr"
  | "price_usd_cents"
  | "cover_path"
  | "release_at"
  | "preorder_price_pkr"
  | "preorder_price_usd_cents"
  | "sample_enabled"
  | "sample_page_count"
  | "created_at"
  | "updated_at"
> & {
  /** True when a free sample can be served (enabled + PDF uploaded). */
  sample_available: boolean;
};

export type Buyer = {
  id: string;
  name: string;
  email: string;
  mobile: string;
  created_at: string;
  updated_at: string;
};

export type DiscountCode = {
  id: string;
  code: string;
  percent_off: number;
  /** Null means the code applies to every ebook. */
  ebook_id: string | null;
  expires_at: string | null;
  max_uses: number | null;
  uses_count: number;
  active: boolean;
  created_at: string;
  updated_at: string;
};

export type ReviewStatus = "pending" | "approved" | "hidden";

export type Review = {
  id: string;
  order_id: string;
  ebook_id: string;
  buyer_id: string;
  rating: number;
  body: string;
  display_name: string;
  status: ReviewStatus;
  created_at: string;
  updated_at: string;
};

export type Bundle = {
  id: string;
  name: string;
  slug: string;
  description: string;
  price_pkr: number;
  price_usd_cents: number | null;
  cover_path: string | null;
  status: EbookStatus;
  created_at: string;
  updated_at: string;
  /** Polar product mirroring this bundle's USD price, created on demand. */
  polar_product_id?: string | null;
  polar_price_id?: string | null;
  polar_price_amount_cents?: number | null;
};

/** Bundle fields safe for the public catalog (published_bundles view). */
export type PublishedBundle = Pick<
  Bundle,
  | "id"
  | "name"
  | "slug"
  | "description"
  | "price_pkr"
  | "price_usd_cents"
  | "cover_path"
  | "created_at"
  | "updated_at"
>;

/** One ebook inside a published bundle (published_bundle_items view). */
export type PublishedBundleItem = {
  bundle_id: string;
  sort_order: number;
  ebook_id: string;
  title: string;
  slug: string;
  description: string;
  price_pkr: number;
  price_usd_cents: number | null;
  cover_path: string | null;
  release_at: string | null;
  preorder_price_pkr: number | null;
  preorder_price_usd_cents: number | null;
  sample_enabled: boolean;
  sample_page_count: number;
  sample_available: boolean;
};

export type OrderItem = {
  id: string;
  order_id: string;
  ebook_id: string;
  /** True when this ebook was in its pre-order window at purchase time. */
  is_preorder: boolean;
  release_at_snapshot: string | null;
};

export type Order = {
  id: string;
  order_number: string;
  /** Null for bundle orders (see bundle_id + order_items). */
  ebook_id: string | null;
  /** Set for bundle orders; null for single-ebook orders. */
  bundle_id?: string | null;
  buyer_id: string;
  /** Whole rupees when currency is PKR, null otherwise. Final charged amount. */
  amount_pkr: number | null;
  /** USD cents when currency is USD, null otherwise. Final charged amount. */
  amount_usd_cents: number | null;
  currency: StoreCurrency;
  /** Discount snapshot applied at checkout, if any. */
  discount_code_id?: string | null;
  discount_code?: string | null;
  discount_percent?: number | null;
  amount_before_discount_pkr?: number | null;
  amount_before_discount_usd_cents?: number | null;
  discount_amount_pkr?: number | null;
  discount_amount_usd_cents?: number | null;
  /** True when the order was placed during the ebook's pre-order window. */
  is_preorder?: boolean;
  /** Ebook release date known when the order was placed. */
  release_at_snapshot?: string | null;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
  polar_checkout_id?: string | null;
  polar_checkout_url?: string | null;
  polar_checkout_expires_at?: string | null;
  /** Verified Polar order id that paid this order, if any. */
  polar_order_id?: string | null;
  /** Cumulative USD cents refunded via Polar. */
  refunded_usd_cents?: number;
};

export type Purchase = {
  id: string;
  order_id: string;
  ebook_id: string;
  buyer_id: string;
  pdf_path: string | null;
  pdf_status: PdfStatus;
  watermark_acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
};

export type DownloadLink = {
  id: string;
  purchase_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  created_by: string | null;
  last_used_at: string | null;
  downloaded_at: string | null;
  downloaded_ip: string | null;
  downloaded_user_agent: string | null;
  created_at: string;
};

export type AdminAuditLog = {
  id: string;
  admin_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};
