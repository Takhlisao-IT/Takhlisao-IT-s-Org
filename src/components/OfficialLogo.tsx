import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';

interface OfficialLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<OfficialLogoProps['size']>, string> = {
  sm: 'h-9 w-9',
  md: 'h-11 w-11',
  lg: 'h-16 w-16',
  xl: 'h-24 w-24',
};

export function OfficialLogo({ size = 'md', className = '' }: OfficialLogoProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} rounded-full bg-[#0F294A] border border-[#C59B27] flex items-center justify-center text-[#D8B44B] shrink-0 ${className}`}
        aria-label="ตราประจำองค์การบริหารส่วนตำบลตาคลี"
      >
        <ShieldCheck className="w-1/2 h-1/2" />
      </div>
    );
  }

  return (
    <img
      src="/assets/aistudio/Logo_3D_83512ac9.jpg"
      alt="ตราประจำองค์การบริหารส่วนตำบลตาคลี อำเภอตาคลี จังหวัดนครสวรรค์"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${SIZE_CLASSES[size]} rounded-full object-cover bg-white ring-1 ring-[#C59B27]/60 shadow-sm shrink-0 ${className}`}
    />
  );
}
