import { useState } from 'react';
import { Shapes } from 'lucide-react';
import toyCamaImg from '../../assets/images/toy_cama_elastica_1796663684967.jpg';
import toyCasteloImg from '../../assets/images/toy_castelo_pula_1796663267897.jpg';
import toyFutebolImg from '../../assets/images/toy_futebol_sabao_1796663270079.jpg';
import toyPiscinaImg from '../../assets/images/toy_piscina_bolinhas_1796663684671.jpg';
import toyToboganImg from '../../assets/images/toy_toboggan_agua_1796663269230.jpg';

const BUNDLED_TOY_PHOTOS: Record<string, string> = {
  '/src/assets/images/toy_castelo_pula_1796663267897.jpg': toyCasteloImg,
  '/src/assets/images/toy_toboggan_agua_1796663269230.jpg': toyToboganImg,
  '/src/assets/images/toy_futebol_sabao_1796663270079.jpg': toyFutebolImg,
  '/src/assets/images/toy_piscina_bolinhas_1796663684671.jpg': toyPiscinaImg,
  '/src/assets/images/toy_cama_elastica_1796663684967.jpg': toyCamaImg,
};

interface ToyMediaProps {
  src?: string;
  alt: string;
  category: string;
  fit?: 'cover' | 'contain';
  className?: string;
}

export function ToyMedia({
  src,
  alt,
  category,
  fit = 'cover',
  className = '',
}: ToyMediaProps) {
  const [hasError, setHasError] = useState(false);
  const resolvedSrc = src ? (BUNDLED_TOY_PHOTOS[src] ?? src) : undefined;

  if (!resolvedSrc || hasError) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#2563eb]/10 via-slate-100 to-[#f59e0b]/15 px-4 text-center ${className}`}
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/90 text-[#2563eb] shadow-xs">
          <Shapes className="h-5 w-5" />
        </div>
        <span className="mt-2.5 text-xs font-medium text-slate-600">
          {category}
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={`${fit === 'contain' ? 'object-contain' : 'object-cover'} ${className}`}
    />
  );
}
