import { createElement } from "react";
import { Construction, Forklift, Shovel, Tractor, Truck, type LucideIcon } from "lucide-react";

type Machine = { id: string; name?: string | null; category?: string | null; photoSource?: string | null; photoUrl?: string | null };

/** An icon that fits the kind of machine, for when there's no photo yet. */
export function machineIcon(category?: string | null, name?: string | null): LucideIcon {
  // The machine type wins over its name (a "Bobcat" can be an excavator or a loader).
  for (const t of [(category || "").toLowerCase(), `${category || ""} ${name || ""}`.toLowerCase()]) {
    if (/excavat|digger|mini ex|trench/.test(t)) return Shovel;
    if (/truck|dump|haul|trailer|float/.test(t)) return Truck;
    if (/loader|skid|svl/.test(t)) return Forklift;
    if (/tractor|backhoe|mower/.test(t)) return Tractor;
  }
  return Construction;
}

export function machinePhotoSrc(m: Machine) {
  if (m.photoSource === "upload") return `/api/equipment/${m.id}/photo`;
  return m.photoUrl || null;
}

/** The machine's photo, or a tidy icon tile when it has none. */
export function MachineThumb({ machine, className = "h-10 w-12", rounded = "rounded-lg", onDark = false }: { machine: Machine; className?: string; rounded?: string; onDark?: boolean }) {
  const src = machinePhotoSrc(machine);
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={`${className} ${rounded} shrink-0 object-cover ring-1 ring-border`} />;
  }
  const icon = createElement(machineIcon(machine.category, machine.name), { className: "h-1/2 w-1/2", strokeWidth: 1.75 });
  return (
    <div className={`${className} ${rounded} flex shrink-0 items-center justify-center ${onDark ? "bg-[#fbbf24] text-[#1a1405]" : "bg-accent/15 text-accent"}`} aria-hidden>
      {icon}
    </div>
  );
}
