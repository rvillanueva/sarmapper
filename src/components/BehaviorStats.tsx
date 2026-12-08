interface BehaviorStatsProps {
  behavior: {
    n: number;
    distances: number[];
    dispersion: {
      n?: number;
      angles: number[];
    };
  };
}

const PERCENTILES = ["25%", "50%", "75%", "95%"];

export default function BehaviorStats({ behavior }: BehaviorStatsProps) {
  const headerClass =
    "px-3 py-2 text-right text-[12px] font-medium text-slate-warm first:text-left";
  const rowLabelClass = "px-3 py-2 text-[13px] font-medium text-charcoal";
  const cellClass = "px-3 py-2 text-right text-[13px] text-ink tabular-nums";

  return (
    <div className="mt-5 rounded-lg border border-rule-med overflow-hidden">
      <table className="w-full border-collapse">
        <thead>
          <tr className="bg-snow border-b border-rule-med">
            <th className={headerClass}>Percentile</th>
            <th className={headerClass}>Distance</th>
            <th className={headerClass}>Dispersion</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {PERCENTILES.map((label, i) => (
            <tr key={label}>
              <td className={rowLabelClass}>{label}</td>
              <td className={cellClass}>
                {behavior.distances[i]}
                <span className="text-warm-gray"> km</span>
              </td>
              <td className={cellClass}>
                {behavior.dispersion.angles[i]}
                <span className="text-warm-gray">&deg;</span>
              </td>
            </tr>
          ))}
          <tr className="bg-snow">
            <td className="px-3 py-2 text-[12px] text-slate-warm">Sample size</td>
            <td className="px-3 py-2 text-right text-[12px] text-slate-warm tabular-nums">
              n = {behavior.n}
            </td>
            <td className="px-3 py-2 text-right text-[12px] text-slate-warm tabular-nums">
              {behavior.dispersion.n != null ? `n = ${behavior.dispersion.n}` : "—"}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
