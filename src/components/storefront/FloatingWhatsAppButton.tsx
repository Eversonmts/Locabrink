import { MessageCircle } from 'lucide-react';
import { buildWhatsAppHref } from '../../lib/formatters';

interface FloatingWhatsAppButtonProps {
  whatsappNumber: string | null | undefined;
  companyName: string;
  customMessage?: string;
}

export function FloatingWhatsAppButton({
  whatsappNumber,
  companyName,
  customMessage,
}: FloatingWhatsAppButtonProps) {
  const baseHref = buildWhatsAppHref(whatsappNumber || '5511999990000');
  if (!baseHref) return null;

  const greeting =
    customMessage ||
    `Olá equipe ${companyName}! Gostaria de tirar uma dúvida sobre a locação de brinquedos.`;
  const href = `${baseHref}?text=${encodeURIComponent(greeting)}`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Falar com ${companyName} pelo WhatsApp`}
      title="Atendimento direto via WhatsApp"
      className="fixed right-4 bottom-4 z-40 flex h-13 w-13 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg shadow-emerald-950/20 transition-transform duration-200 hover:-translate-y-0.5 hover:bg-[#1fb858] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25D366] sm:right-6 sm:bottom-6 sm:h-14 sm:w-14"
    >
      <MessageCircle className="h-6 w-6 sm:h-7 sm:w-7" />
    </a>
  );
}
