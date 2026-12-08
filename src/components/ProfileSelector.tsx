import { ChevronDown } from 'lucide-react';
import { names } from '../data/behaviors';

type LevelKey = 'profiles' | 'environments' | 'terrain';

interface ProfileNode {
  children?: Record<string, ProfileNode> | null;
  behavior?: unknown;
}

interface BehaviorLike {
  hierarchy: string[];
}

interface BehaviorSelectorProps {
  profiles: { allIds: string[]; byId: Record<string, ProfileNode> };
  behavior: BehaviorLike;
  setBehaviorByKeys: (keys: string[]) => void;
}

function BehaviorSelector({ profiles, behavior, setBehaviorByKeys }: BehaviorSelectorProps) {
  function handleChange(l: number, value: string) {
    const newKeys = behavior.hierarchy.concat();
    newKeys[l] = value;
    setBehaviorByKeys(newKeys);
  }
  const levels: LevelKey[] = ['profiles', 'environments', 'terrain'];
  const levelNames: Record<LevelKey, string> = {
    profiles: 'Profile',
    environments: 'Environment',
    terrain: 'Terrain',
  };
  const types = [
    names.profiles,
    names.environments,
    names.terrain,
  ];
  const selectors: React.ReactElement[] = [];

  function addSelectorRecursively(parent: ProfileNode, l = 0) {
    if (!parent.children) return;
    const children = parent.children;
    const options = Object.keys(types[l])
      .filter((type) => children[type])
      .map((type) => (
        <option key={type} value={type}>
          {(names[levels[l]] as Record<string, string>)[type]}
        </option>
      ));
    const selector = (
      <label className="flex items-center gap-3" key={levels[l]}>
        <span className="w-24 shrink-0 text-[13px] text-slate-warm">
          {levelNames[levels[l]]}
        </span>
        <span className="relative flex-1">
          <select
            className="w-full appearance-none rounded-md border border-rule-strong bg-white pl-3 pr-8 py-2 text-[14px] text-ink outline-none transition-colors cursor-pointer hover:border-aluminum focus:border-charcoal"
            value={behavior.hierarchy[l]}
            onChange={(evt) => handleChange(l, evt.target.value)}
          >
            {options}
          </select>
          <ChevronDown
            size={15}
            strokeWidth={1.75}
            aria-hidden
            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-warm-gray"
          />
        </span>
      </label>
    );
    selectors.push(selector);
    if (children[behavior.hierarchy[l]]) {
      addSelectorRecursively(children[behavior.hierarchy[l]], l + 1);
    }
  }
  addSelectorRecursively({
    children: profiles.allIds.reduce<Record<string, ProfileNode>>(
      (a, id) => Object.assign({}, a, { [id]: profiles.byId[id] }),
      {},
    ),
  });
  return <div className="space-y-2">{selectors}</div>;
}

export default BehaviorSelector;
