import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

function Base({ size = 16, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {children}
    </svg>
  );
}

export const Snowflake = (p: P) => (
  <Base {...p}><path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7" /><path d="M9 3.5l3 2.5 3-2.5M9 20.5l3-2.5 3 2.5M3 10.5l3.7-.5L5.4 6.5M21 13.5l-3.7.5 1.3 3.5M3 13.5l3.7.5-1.3 3.5M21 10.5l-3.7-.5 1.3-3.5" /></Base>
);
export const Shield = (p: P) => (
  <Base {...p}><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></Base>
);
export const ShieldX = (p: P) => (
  <Base {...p}><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z" /><path d="M9.5 9.5l5 5M14.5 9.5l-5 5" /></Base>
);
export const Thermo = (p: P) => (
  <Base {...p}><path d="M14 14.8V5a2 2 0 10-4 0v9.8a4 4 0 104 0z" /><path d="M12 9v7" /></Base>
);
export const Vial = (p: P) => (
  <Base {...p}><path d="M9 3h6M10 3v6.5L5.5 18a2 2 0 001.8 3h9.4a2 2 0 001.8-3L14 9.5V3" /><path d="M7.5 15h9" /></Base>
);
export const Check = (p: P) => <Base {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></Base>;
export const X = (p: P) => <Base {...p}><path d="M6 6l12 12M18 6L6 18" /></Base>;
export const Camera = (p: P) => (
  <Base {...p}><path d="M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" /><circle cx="12" cy="13.5" r="3.5" /></Base>
);
export const Upload = (p: P) => <Base {...p}><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M4 15v4a1 1 0 001 1h14a1 1 0 001-1v-4" /></Base>;
export const ImageIco = (p: P) => (
  <Base {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="9.5" r="1.6" /><path d="M21 16l-5.5-5.5L5 20" /></Base>
);
export const Sparkle = (p: P) => (
  <Base {...p}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 16l.8 2.2 2.2.8-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" /></Base>
);
export const Truck = (p: P) => (
  <Base {...p}><path d="M3 6h11v10H3zM14 9.5h4l3 3.5V16h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17.5" cy="17.5" r="1.8" /></Base>
);
export const Clock = (p: P) => <Base {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Base>;
export const Bell = (p: P) => <Base {...p}><path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15L6 16zM10 20.5a2 2 0 004 0" /></Base>;
export const Lock = (p: P) => <Base {...p}><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 118 0v2.5" /></Base>;
export const Flow = (p: P) => (
  <Base {...p}><rect x="3" y="3.5" width="6" height="5" rx="1.2" /><rect x="15" y="3.5" width="6" height="5" rx="1.2" /><rect x="9" y="15.5" width="6" height="5" rx="1.2" /><path d="M6 8.5v3h12v-3M12 11.5v4" /></Base>
);
export const Database = (p: P) => (
  <Base {...p}><ellipse cx="12" cy="6" rx="7" ry="2.8" /><path d="M5 6v12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8" /></Base>
);
export const Bucket = (p: P) => <Base {...p}><path d="M4 6h16l-2 14H6L4 6z" /><ellipse cx="12" cy="6" rx="8" ry="2" /></Base>;
export const Bolt = (p: P) => <Base {...p}><path d="M13 3L5 13.5h6L10 21l8-10.5h-6L13 3z" /></Base>;
export const Cloud = (p: P) => <Base {...p}><path d="M7 18h10a4 4 0 00.5-8 6 6 0 00-11.4 1.6A3.3 3.3 0 007 18z" /></Base>;
export const External = (p: P) => <Base {...p}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" /></Base>;
export const Plus = (p: P) => <Base {...p}><path d="M12 5v14M5 12h14" /></Base>;
export const Rupee = (p: P) => <Base {...p}><path d="M6 4h12M6 8.5h12M9 4c4.5 0 6 2 6 4.5S13 13 9 13h-1l7.5 7" /></Base>;
export const Pin = (p: P) => <Base {...p}><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1113 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></Base>;
export const Doc = (p: P) => <Base {...p}><path d="M7 3h7l5 5v12a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></Base>;
export const ArrowRight = (p: P) => <Base {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Base>;
export const ArrowLeft = (p: P) => <Base {...p}><path d="M19 12H5M11 6l-6 6 6 6" /></Base>;
export const Sliders = (p: P) => (
  <Base {...p}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></Base>
);
export const Pulse = (p: P) => <Base {...p}><path d="M3 12h4l2.5-6 4 12 2.5-6H21" /></Base>;
export const Chevron = (p: P) => <Base {...p}><path d="M6 9l6 6 6-6" /></Base>;
export const Trash = (p: P) => <Base {...p}><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13" /></Base>;
export const Hourglass = (p: P) => <Base {...p}><path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9" /></Base>;
