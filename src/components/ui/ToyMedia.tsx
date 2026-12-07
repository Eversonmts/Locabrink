import { useState } from 'react';
import { Shapes } from 'lucide-react';

interface ToyMediaProps {
  src?: string;
  alt: string;
  category: string;
  className?: string;
}

export function ToyMedia({ src, alt, category, className = '' }: ToyMediaProps) {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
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
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={`object-cover ${className}`}
    />
  );
}
