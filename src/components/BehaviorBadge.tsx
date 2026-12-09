import { ChevronRight, Footprints } from "lucide-react";
import { names } from "../data/behaviors";

interface BehaviorLike {
  hierarchy: string[];
}

interface BehaviorBadgeProps {
  behavior: BehaviorLike | null;
  onOpenDetails: () => void;
}

function lookup(map: Record<string, string>, key: string | undefined) {
  if (!key) return null;
  return map[key] ?? key;
}

export default function BehaviorBadge({ behavior, onOpenDetails }: BehaviorBadgeProps) {
  if (!behavior) return null;

  const [profileKey, environmentKey, terrainKey] = behavior.hierarchy;
  const profileName = lookup(names.profiles, profileKey) ?? "Unknown";
  const environmentName = lookup(names.environments, environmentKey);
  const terrainName = lookup(names.terrain, terrainKey);
  const detail = [environmentName, terrainName].filter(Boolean).join(", ");

  return (
    <button
      type="button"
      onClick={onOpenDetails}
      aria-label={`Behavior profile: ${profileName}${detail ? `, ${detail}` : ""}. Open behavior settings.`}
      className="map-surface group flex items-center gap-2 h-8 pl-2.5 pr-1.5 max-w-[calc(100vw-5rem)] text-[13px] cursor-pointer transition-colors hover:bg-white"
    >
      <Footprints size={15} strokeWidth={1.75} className="shrink-0 text-orange-brand" />
      <span className="font-medium text-ink truncate">{profileName}</span>
      {detail && (
        <span className="hidden sm:inline text-slate-warm truncate">{detail}</span>
      )}
      <ChevronRight
        size={15}
        strokeWidth={1.75}
        className="shrink-0 text-warm-gray transition-transform group-hover:translate-x-0.5"
      />
    </button>
  );
}
