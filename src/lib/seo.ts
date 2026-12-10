import { parseInstagramLink } from './formatters';
import type { Settings, Toy } from '../types/database';

const DEFAULT_SITE_TITLE = 'LocaBrink | Locação de Brinquedos';
const DEFAULT_SEO_DESCRIPTION =
  'Locação de brinquedos infláveis, cama elástica e piscina de bolinhas com reserva online, entrega e montagem.';
const JSON_LD_SCRIPT_ID = 'locabrink-seo-jsonld';

function upsertMetaTag(
  selectorAttr: 'name' | 'property',
  attrValue: string,
  content: string | null | undefined,
) {
  if (typeof document === 'undefined') return;
  const trimmed = content?.trim();
  const existing = document.head.querySelector<HTMLMetaElement>(
    `meta[${selectorAttr}="${attrValue}"]`,
  );

  if (!trimmed) {
    existing?.remove();
    return;
  }

  const meta = existing ?? document.createElement('meta');
  meta.setAttribute(selectorAttr, attrValue);
  meta.setAttribute('content', trimmed);
  if (!existing) {
    document.head.appendChild(meta);
  }
}

function upsertLinkTag(
  rel: string,
  href: string | null | undefined,
  extraAttrs?: Record<string, string>,
) {
  if (typeof document === 'undefined') return;
  const trimmed = href?.trim();
  const selector = `link[rel="${rel}"]`;
  const existing = document.head.querySelector<HTMLLinkElement>(selector);

  if (!trimmed) {
    existing?.remove();
    return;
  }

  const link = existing ?? document.createElement('link');
  link.setAttribute('rel', rel);
  link.setAttribute('href', trimmed);
  if (extraAttrs) {
    for (const [key, val] of Object.entries(extraAttrs)) {
      if (val) {
        link.setAttribute(key, val);
      } else {
        link.removeAttribute(key);
      }
    }
  } else {
    link.removeAttribute('type');
  }
  if (!existing) {
    document.head.appendChild(link);
  }
}

function inferFaviconMimeType(url: string): string | undefined {
  const cleanUrl = url.split('?')[0].toLowerCase();
  if (cleanUrl.endsWith('.svg') || url.startsWith('data:image/svg+xml')) {
    return 'image/svg+xml';
  }
  if (cleanUrl.endsWith('.ico') || url.startsWith('data:image/x-icon')) {
    return 'image/x-icon';
  }
  if (cleanUrl.endsWith('.png') || url.startsWith('data:image/png')) {
    return 'image/png';
  }
  if (cleanUrl.endsWith('.webp') || url.startsWith('data:image/webp')) {
    return 'image/webp';
  }
  return undefined;
}

function parseAreaServed(cityRegion: string | null | undefined): Array<Record<string, string>> | undefined {
  if (!cityRegion?.trim()) return undefined;
  const parts = cityRegion
    .split(/[,;/]+|\s+e\s+/i)
    .map((item) => item.trim())
    .filter((item) => item.length > 1);
  if (parts.length === 0) return undefined;
  return parts.map((name) => ({
    '@type': 'AdministrativeArea',
    name,
  }));
}

function formatTelephone(whatsapp: string | null | undefined): string | undefined {
  if (!whatsapp) return undefined;
  const digits = whatsapp.replace(/\D/g, '');
  if (digits.length < 10) return undefined;
  return digits.startsWith('55') ? `+${digits}` : `+55${digits}`;
}

export function applyDynamicSeoMetadata(params: {
  settings: Settings;
  toys: Toy[];
  activeToy?: Toy | null;
}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }

  const { settings, toys, activeToy } = params;
  const siteTitle = settings.site_title?.trim() || DEFAULT_SITE_TITLE;
  const companyName = settings.company_name?.trim() || 'LocaBrink';
  const description =
    activeToy?.description?.trim() ||
    settings.seo_description?.trim() ||
    DEFAULT_SEO_DESCRIPTION;
  const keywords = settings.seo_keywords?.trim() || '';
  const faviconUrl = settings.favicon_url?.trim() || '';
  const ogImageUrl =
    activeToy?.photos?.[0]?.trim() ||
    settings.og_image_url?.trim() ||
    settings.logo_url?.trim() ||
    '';

  const origin = window.location.origin;
  const canonicalUrl = `${origin}${window.location.pathname}`;

  // 1. Título da Aba / Barra de Tarefas
  document.title = siteTitle;

  // 2. Favicon dinâmico
  if (faviconUrl) {
    const iconType = inferFaviconMimeType(faviconUrl);
    const extra = iconType ? { type: iconType } : undefined;
    upsertLinkTag('icon', faviconUrl, extra);
    upsertLinkTag('shortcut icon', faviconUrl, extra);
    upsertLinkTag('apple-touch-icon', faviconUrl);
  } else {
    upsertLinkTag('icon', null);
    upsertLinkTag('shortcut icon', null);
    upsertLinkTag('apple-touch-icon', null);
  }

  // 3. Canonical, Meta Description & Keywords
  upsertLinkTag('canonical', canonicalUrl);
  upsertMetaTag('name', 'description', description);
  upsertMetaTag('name', 'keywords', keywords);

  // 4. OpenGraph (WhatsApp / Instagram / Facebook)
  upsertMetaTag('property', 'og:type', activeToy ? 'product' : 'website');
  upsertMetaTag('property', 'og:site_name', companyName);
  upsertMetaTag('property', 'og:url', canonicalUrl);
  upsertMetaTag('property', 'og:title', activeToy ? `${activeToy.name} | ${siteTitle}` : siteTitle);
  upsertMetaTag('property', 'og:description', description);
  upsertMetaTag('property', 'og:image', ogImageUrl);

  // 5. Twitter Cards
  upsertMetaTag(
    'name',
    'twitter:card',
    ogImageUrl ? 'summary_large_image' : 'summary',
  );
  upsertMetaTag('name', 'twitter:title', activeToy ? `${activeToy.name} | ${siteTitle}` : siteTitle);
  upsertMetaTag('name', 'twitter:description', description);
  upsertMetaTag('name', 'twitter:image', ogImageUrl);

  // 6. Dados Estruturados Schema.org (JSON-LD) para Google
  const activeToys = toys.filter((toy) => toy.status !== 'inactive');
  const instagram = parseInstagramLink(settings.instagram_url);
  const telephone = formatTelephone(settings.whatsapp_number);
  const areaServed = parseAreaServed(settings.city_region);

  const businessNode: Record<string, unknown> = {
    '@type': ['LocalBusiness', 'Store'],
    '@id': `${origin}/#business`,
    name: companyName,
    description: settings.seo_description?.trim() || DEFAULT_SEO_DESCRIPTION,
    url: origin,
  };

  if (ogImageUrl) businessNode.image = ogImageUrl;
  if (settings.logo_url?.trim()) businessNode.logo = settings.logo_url.trim();
  if (telephone) businessNode.telephone = telephone;
  if (areaServed) businessNode.areaServed = areaServed;
  if (instagram?.url) businessNode.sameAs = [instagram.url];

  if (activeToys.length > 0) {
    businessNode.hasOfferCatalog = {
      '@type': 'OfferCatalog',
      name: `Catálogo de Brinquedos — ${companyName}`,
      itemListElement: activeToys.slice(0, 24).map((toy, index) => {
        const toySlug = toy.slug?.trim() || toy.id;
        const toyUrl = `${origin}/catalogo/${encodeURIComponent(toySlug)}`;
        const toyPrice = Number(
          toy.price_weekday || toy.price_weekend || toy.daily_price || 0,
        );
        const toyImage = toy.photos?.[0]?.trim() || toy.images?.[0]?.trim();

        const productNode: Record<string, unknown> = {
          '@type': 'Product',
          name: toy.name,
          category: toy.category,
          url: toyUrl,
          offers: {
            '@type': 'Offer',
            price: Number.isFinite(toyPrice) ? toyPrice.toFixed(2) : '0.00',
            priceCurrency: 'BRL',
            availability:
              toy.status === 'available'
                ? 'https://schema.org/InStock'
                : 'https://schema.org/LimitedAvailability',
            url: toyUrl,
          },
        };

        if (toy.description?.trim()) {
          productNode.description = toy.description.trim();
        }
        if (toyImage) {
          productNode.image = toyImage;
        }

        return {
          '@type': 'ListItem',
          position: index + 1,
          item: productNode,
        };
      }),
    };
  }

  const graph: Array<Record<string, unknown>> = [businessNode];

  if (activeToy) {
    const toySlug = activeToy.slug?.trim() || activeToy.id;
    const toyUrl = `${origin}/catalogo/${encodeURIComponent(toySlug)}`;
    const toyPrice = Number(
      activeToy.price_weekday ||
        activeToy.price_weekend ||
        activeToy.daily_price ||
        0,
    );
    const toyImage =
      activeToy.photos?.[0]?.trim() || activeToy.images?.[0]?.trim();

    const activeProductNode: Record<string, unknown> = {
      '@type': 'Product',
      '@id': `${toyUrl}#product`,
      name: activeToy.name,
      category: activeToy.category,
      url: toyUrl,
      brand: {
        '@type': 'Brand',
        name: companyName,
      },
      offers: {
        '@type': 'Offer',
        price: Number.isFinite(toyPrice) ? toyPrice.toFixed(2) : '0.00',
        priceCurrency: 'BRL',
        availability:
          activeToy.status === 'available'
            ? 'https://schema.org/InStock'
            : 'https://schema.org/LimitedAvailability',
        url: toyUrl,
      },
    };
    if (activeToy.description?.trim()) {
      activeProductNode.description = activeToy.description.trim();
    }
    if (toyImage) {
      activeProductNode.image = toyImage;
    }
    graph.push(activeProductNode);
  }

  const jsonLdPayload = {
    '@context': 'https://schema.org',
    '@graph': graph,
  };

  let scriptEl = document.head.querySelector<HTMLScriptElement>(
    `script#${JSON_LD_SCRIPT_ID}`,
  );
  if (!scriptEl) {
    scriptEl = document.createElement('script');
    scriptEl.id = JSON_LD_SCRIPT_ID;
    scriptEl.type = 'application/ld+json';
    document.head.appendChild(scriptEl);
  }
  scriptEl.textContent = JSON.stringify(jsonLdPayload);
}
