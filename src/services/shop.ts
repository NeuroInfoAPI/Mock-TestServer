import type { ShopMoney, ShopProduct } from "../core/contracts";

/** Static mock exchange rates relative to USD. Unknown currencies keep their original prices, like the real API. */
const MOCK_USD_RATES: Readonly<Record<string, number>> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 151.5,
  CAD: 1.37,
  AUD: 1.52,
  CHF: 0.88,
  SEK: 10.6,
  PLN: 3.95,
};

function convertMoney(money: ShopMoney, targetCurrency: string): ShopMoney {
  const fromRate = MOCK_USD_RATES[money.currencyCode];
  const toRate = MOCK_USD_RATES[targetCurrency];
  const amount = Number.parseFloat(money.amount);
  if (fromRate == null || toRate == null || !Number.isFinite(amount) || money.currencyCode === targetCurrency) {
    return money;
  }

  const digits = new Intl.NumberFormat("en", { style: "currency", currency: targetCurrency }).resolvedOptions().maximumFractionDigits ?? 2;
  return { amount: ((amount / fromRate) * toRate).toFixed(digits), currencyCode: targetCurrency };
}

export function convertShopProduct(product: ShopProduct, currency: string | null): ShopProduct {
  if (!currency) return product;
  return {
    ...product,
    variants: product.variants.map((variant) => ({
      ...variant,
      price: convertMoney(variant.price, currency),
      compareAtPrice: variant.compareAtPrice ? convertMoney(variant.compareAtPrice, currency) : null,
    })),
  };
}

/** Parses the shop `currency` query: trimmed + uppercased, max 32 chars. Returns `undefined` when invalid. */
export function parseShopCurrency(url: URL): string | null | undefined {
  const raw = url.searchParams.get("currency");
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (trimmed.length > 32) return undefined;
  return trimmed.length > 0 ? trimmed.toUpperCase() : null;
}
