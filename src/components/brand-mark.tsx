/** EquipmentAI mark: an excavator boom and bucket on a yellow tile. */
export function BrandMark({ size = 36, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} role="img" aria-label="EquipmentAI">
      <rect width="40" height="40" rx="10" fill="#fbbf24" />
      {/* track */}
      <rect x="6" y="28" width="17" height="5" rx="2.5" fill="#1a1405" />
      {/* cab */}
      <path d="M8 27v-6.5a2 2 0 0 1 2-2h6.5l2.5 4V27z" fill="#1a1405" />
      {/* boom and stick */}
      <path d="M18 21.5 25.5 10.5 32 15" fill="none" stroke="#1a1405" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      {/* bucket */}
      <path d="M30.5 15.5h4l-1.2 6.2a1.6 1.6 0 0 1-1.6 1.3H29.3z" fill="#1a1405" />
    </svg>
  );
}
