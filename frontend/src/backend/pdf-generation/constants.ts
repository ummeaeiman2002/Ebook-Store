export const WATERMARK_WARNING =
  "CYBERCRIME WARNING: This ebook is watermarked with your mobile number and email address. Unauthorized sharing or distribution may be reported to Pakistan's relevant cybercrime authorities.";

// Footer stamped on free-sample pages: samples carry no buyer identity,
// so the buyer warning above would be wrong there.
export const SAMPLE_FOOTER_WARNING =
  'Free sample from Huma Qureshi Ebooks. Read the complete novel at store.humaqureshinovels.com.';

export const SAMPLE_WATERMARK_LINES = ['Free Sample', 'Huma Qureshi Ebooks'];

/**
 * Hard cap for personalized generation: watermarking stamps every
 * page in memory, so an oversized source PDF could exhaust the
 * function. Novels are far below this; anything above it is almost
 * certainly a wrong/corrupt upload and fails with a clear error
 * instead of timing out mid-delivery.
 */
export const MAX_PERSONALIZED_PDF_PAGES = 2000;
