import { jsPDF } from 'jspdf';
import {
  buildDeliveryInspectionItems,
  buildPickupInspectionItems,
  buildPreparationChecklist,
  DOCUMENT_TYPES,
  interpolateContractTemplate,
  type DocumentType,
} from './documentTemplates';
import {
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  hexToRgbTuple,
  normalizePrimaryColor,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
  resolveRentalDepositBreakdown,
} from './formatters';
import type { Customer, Rental, Settings, Toy } from '../types/database';

interface GeneratePdfParams {
  docType: DocumentType;
  rental: Rental;
  customer: Customer;
  toys: Toy[];
  settings: Settings;
  customClause?: string;
}

const pdfImageDataCache = new Map<string, string>();

function detectJsPdfImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) {
    return 'JPEG';
  }
  if (dataUrl.startsWith('data:image/webp')) {
    return 'WEBP';
  }
  return 'PNG';
}

async function resolveImageToDataUrl(url: string): Promise<string | null> {
  if (pdfImageDataCache.has(url)) {
    return pdfImageDataCache.get(url) ?? null;
  }
  if (url.startsWith('data:image/png') || url.startsWith('data:image/jpeg') || url.startsWith('data:image/webp')) {
    pdfImageDataCache.set(url, url);
    return url;
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 320;
        canvas.height = img.naturalHeight || 120;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngData = canvas.toDataURL('image/png');
        pdfImageDataCache.set(url, pngData);
        resolve(pngData);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function preloadBrandPdfImages(settings: Settings): Promise<void> {
  const urls = [settings.logo_url, settings.responsible_signature_url].filter(
    (u): u is string => Boolean(u),
  );
  await Promise.all(urls.map((u) => resolveImageToDataUrl(u)));
}

function getCachedOrInlineImage(url?: string | null): string | null {
  if (!url) return null;
  if (pdfImageDataCache.has(url)) {
    return pdfImageDataCache.get(url) ?? null;
  }
  if (
    url.startsWith('data:image/png') ||
    url.startsWith('data:image/jpeg') ||
    url.startsWith('data:image/webp')
  ) {
    return url;
  }
  return null;
}

function createDocumentPdf({
  docType,
  rental,
  customer,
  toys,
  settings,
  customClause,
}: GeneratePdfParams): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 18;

  const primaryHex = normalizePrimaryColor(settings.primary_color);
  const [pr, pg, pb] = hexToRgbTuple(primaryHex);

  const docMeta =
    DOCUMENT_TYPES.find((d) => d.id === docType) ?? DOCUMENT_TYPES[0];

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 278) {
      doc.addPage();
      y = 18;
    }
  };

  // Header Brand Bar
  doc.setFillColor(pr, pg, pb);
  doc.rect(0, 0, pageWidth, 4, 'F');

  const logoDataUrl = getCachedOrInlineImage(settings.logo_url);
  let headerTextX = margin;
  if (logoDataUrl) {
    try {
      doc.addImage(
        logoDataUrl,
        detectJsPdfImageFormat(logoDataUrl),
        margin,
        y - 6,
        14,
        14,
      );
      headerTextX = margin + 17;
    } catch {
      headerTextX = margin;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.unit_name || settings.company_name, headerTextX, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const contactLine = [
    settings.unit_name && settings.unit_name !== settings.company_name
      ? settings.company_name
      : null,
    settings.domain,
    settings.whatsapp_number,
  ]
    .filter(Boolean)
    .join('  ·  ');
  if (contactLine) {
    doc.text(contactLine, headerTextX, y + 5);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(pr, pg, pb);
  doc.text(docMeta.label.toUpperCase(), pageWidth - margin, y, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Ref: #${rental.id.slice(0, 8)}`, pageWidth - margin, y + 5, {
    align: 'right',
  });

  y += 12;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  // Bloco de Dados do Cliente e Evento
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, 34, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('DADOS DO LOCATÁRIO E DO EVENTO', margin + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);

  const eventAddr =
    customer.event_address || customer.address || 'Endereço a confirmar';
  doc.text(`Cliente: ${customer.full_name}`, margin + 4, y + 12);
  doc.text(`CPF/CNPJ: ${customer.cpf_cnpj}`, margin + 4, y + 17);
  doc.text(`Telefone: ${customer.phone}`, margin + 100, y + 17);

  const wrappedAddr = doc.splitTextToSize(
    `Local do Evento: ${eventAddr}`,
    contentWidth - 8,
  );
  doc.text(wrappedAddr.slice(0, 2), margin + 4, y + 22);

  doc.text(
    `Data(s): ${formatRentalDatesLabel(rental)} (${formatTimeRange(
      rental.start_date,
      rental.end_date,
    )})`,
    margin + 4,
    y + 30,
  );
  doc.text(
    `Status: ${RENTAL_STATUS_META[rental.status].label} · Pagamento: ${
      PAYMENT_STATUS_META[rental.payment_status].label
    }`,
    margin + 100,
    y + 30,
  );

  y += 42;

  // Itens Locados
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('EQUIPAMENTOS E BRINQUEDOS ALOCADOS', margin, y);
  y += 5;

  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 5;

  toys.forEach((toy, idx) => {
    const kit = Array.isArray(toy.included_items) ? toy.included_items : [];
    const qty = Math.max(
      1,
      Math.round(Number(rental.items_quantities?.[toy.id] ?? 1)),
    );
    ensureSpace(8 + kit.length * 4.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${idx + 1}. ${qty > 1 ? `${qty}x ` : ''}${toy.name}`,
      margin + 2,
      y,
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${toy.category}${toy.subcategory ? ` · ${toy.subcategory}` : ''}`,
      pageWidth - margin - 2,
      y,
      { align: 'right' },
    );
    y += 5;

    if (kit.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      kit.forEach((item) => {
        ensureSpace(4.5);
        doc.text(
          `• ${Math.max(1, Number(item.quantity) || 1)}x ${item.name}`,
          margin + 7,
          y,
        );
        y += 4;
      });
    }
    y += 2;
  });

  if (docType === 'contract') {
    const extraHours = Number(rental.extra_hours ?? 0);
    const extraHourRate = Number(rental.extra_hour_rate ?? 0);
    const extraSurcharge = Number((extraHours * extraHourRate).toFixed(2));
    const discountAmount = Number(rental.discount_amount ?? 0);
    const hasAdjustments = extraSurcharge > 0 || discountAmount > 0;

    ensureSpace(hasAdjustments ? 26 : 16);
    y += 2;
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(191, 219, 254);
    doc.roundedRect(margin, y, contentWidth, hasAdjustments ? 20 : 11, 2, 2, 'FD');

    if (hasAdjustments) {
      const adjustmentParts: string[] = [];
      if (extraSurcharge > 0) {
        adjustmentParts.push(
          `Horas extras (${extraHours}h × ${formatBRL(extraHourRate)}): +${formatBRL(extraSurcharge)}`,
        );
      }
      if (discountAmount > 0) {
        adjustmentParts.push(`Desconto aplicado: -${formatBRL(discountAmount)}`);
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(adjustmentParts.join('   ·   '), margin + 4, y + 6);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(pr, pg, pb);
      doc.text(
        `VALOR TOTAL DA LOCAÇÃO: ${formatBRL(rental.total_price)}`,
        margin + 4,
        y + 14.5,
      );
      y += 27;
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(pr, pg, pb);
      doc.text(
        `VALOR TOTAL DA LOCAÇÃO: ${formatBRL(rental.total_price)}`,
        margin + 4,
        y + 7,
      );
      y += 18;
    }

    // Cláusulas Contratuais (modelo editável da unidade com variáveis interpoladas)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('CLÁUSULAS E CONDIÇÕES GERAIS', margin, y);
    y += 6;

    const interpolatedTemplate = interpolateContractTemplate(
      customClause ||
        settings.pre_rental_contract_template ||
        settings.default_contract_clause,
      { rental, customer, toys, settings },
    );
    const paragraphs = interpolatedTemplate
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);

    for (const paragraph of paragraphs) {
      const lines = doc.splitTextToSize(paragraph, contentWidth);
      ensureSpace(lines.length * 4.5 + 4);
      doc.text(lines, margin, y);
      y += lines.length * 4.5 + 3;
    }
  } else if (docType === 'checklist') {
    ensureSpace(20);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('ORDEM DE SEPARAÇÃO E CONFERÊNCIA NO DEPÓSITO', margin, y);
    y += 6;

    const items = buildPreparationChecklist(
      toys,
      settings.prep_checklist_template,
    );
    items.forEach((item) => {
      ensureSpace(12);
      doc.setDrawColor(148, 163, 184);
      doc.rect(margin + 1, y - 3.2, 3.8, 3.8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(item.label, margin + 8, y);
      y += 4.2;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(item.detail, margin + 8, y);
      y += 5.5;
    });
  } else if (docType === 'delivery_receipt') {
    ensureSpace(20);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('CHECK-LIST DE MONTAGEM E ENTREGA NO LOCAL', margin, y);
    y += 6;

    const items = buildDeliveryInspectionItems(
      toys,
      settings.delivery_checklist_template,
    );
    items.forEach((line) => {
      const wrapped = doc.splitTextToSize(line, contentWidth - 10);
      ensureSpace(wrapped.length * 4.5 + 4);
      doc.setDrawColor(148, 163, 184);
      doc.rect(margin + 1, y - 3.2, 3.8, 3.8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(51, 65, 85);
      doc.text(wrapped, margin + 8, y);
      y += wrapped.length * 4.5 + 3;
    });

    ensureSpace(18);
    y += 4;
    const { depositAmount } = resolveRentalDepositBreakdown(
      rental,
      settings.default_deposit_percentage,
    );
    const remainingDue =
      rental.payment_status === 'paid'
        ? 0
        : rental.payment_status === 'deposit_paid' ||
            rental.payment_status === 'partial'
          ? Math.max(0, rental.total_price - depositAmount)
          : rental.total_price;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(
      `Horário efetivo de entrega/montagem: _____:_____    Saldo a receber no local: ${formatBRL(
        remainingDue,
      )}`,
      margin,
      y,
    );
    y += 10;
  } else if (docType === 'pickup_receipt') {
    ensureSpace(20);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('VISTORIA DE RETIRADA E DEVOLUÇÃO DE EQUIPAMENTOS', margin, y);
    y += 6;

    const items = buildPickupInspectionItems(
      toys,
      settings.pickup_checklist_template,
    );
    items.forEach((line) => {
      const wrapped = doc.splitTextToSize(line, contentWidth - 10);
      ensureSpace(wrapped.length * 4.5 + 4);
      doc.setDrawColor(148, 163, 184);
      doc.rect(margin + 1, y - 3.2, 3.8, 3.8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(51, 65, 85);
      doc.text(wrapped, margin + 8, y);
      y += wrapped.length * 4.5 + 3;
    });

    ensureSpace(22);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('Observações da vistoria na retirada:', margin, y);
    y += 5;
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y + 4, pageWidth - margin, y + 4);
    doc.line(margin, y + 11, pageWidth - margin, y + 11);
    y += 16;
  }

  // Bloco de Assinaturas (com imagem da assinatura digital quando disponível)
  ensureSpace(46);
  y += 6;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  const sigBoxWidth = (contentWidth - 12) / 2;

  // Assinatura Locadora (com imagem configurada pelo responsável quando disponível)
  const companySigDataUrl = getCachedOrInlineImage(
    settings.responsible_signature_url,
  );
  if (companySigDataUrl) {
    try {
      doc.addImage(
        companySigDataUrl,
        detectJsPdfImageFormat(companySigDataUrl),
        margin + 8,
        y,
        52,
        18,
      );
    } catch {
      // ignora se imagem inválida
    }
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.unit_name || settings.company_name, margin, y + 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    settings.ceo_name
      ? `${settings.ceo_name}${settings.ceo_role ? ` · ${settings.ceo_role}` : ''}`
      : 'LOCADORA / EQUIPE TÉCNICA',
    margin,
    y + 28.5,
  );
  doc.setDrawColor(148, 163, 184);
  doc.line(margin, y + 19, margin + sigBoxWidth, y + 19);

  // Assinatura Locatário (com PNG embutido se houver data URL ou URL cacheada)
  const rightX = margin + sigBoxWidth + 12;
  const clientSigDataUrl = getCachedOrInlineImage(rental.signature_url);
  if (clientSigDataUrl) {
    try {
      doc.addImage(
        clientSigDataUrl,
        detectJsPdfImageFormat(clientSigDataUrl),
        rightX + 8,
        y,
        52,
        18,
      );
    } catch {
      // ignora se imagem inválida
    }
  } else if (rental.signature_url) {
    doc.setFont('courier', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(22, 163, 74);
    doc.text(`Assinado digitalmente`, rightX + 4, y + 14);
  }

  doc.setDrawColor(148, 163, 184);
  doc.line(rightX, y + 19, rightX + sigBoxWidth, y + 19);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(customer.full_name, rightX, y + 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`LOCATÁRIO · CPF/CNPJ ${customer.cpf_cnpj}`, rightX, y + 28.5);

  return doc;
}

export function downloadRentalDocumentPdf(params: GeneratePdfParams): void {
  const doc = createDocumentPdf(params);
  const safeClient = params.customer.full_name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  doc.save(`locabrink-${params.docType}-${safeClient || 'documento'}.pdf`);
}

export function createRentalDocumentPdfBlobUrl(
  params: GeneratePdfParams,
): string {
  const doc = createDocumentPdf(params);
  const blob = doc.output('blob');
  return URL.createObjectURL(blob);
}
