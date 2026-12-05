import { HelpCircle, ShieldCheck, Mountain, AlertTriangle } from 'lucide-react';
import type { Interpretation } from '../model/solver';

const STATUS_STYLE: Record<Interpretation['status'], { cls: string; icon: typeof Mountain }> = {
  viable: { cls: 'hyp-viable', icon: HelpCircle },
  confirmed: { cls: 'hyp-confirmed', icon: ShieldCheck },
  rejected: { cls: 'hyp-rejected', icon: Mountain },
  unresolved: { cls: 'hyp-unresolved', icon: AlertTriangle },
};

export function InterpretationCard({ interpretations }: { interpretations: Interpretation[] }) {
  return <section className="panel v-card">
    <header className="panel-head">
      <div><Mountain size={17} /><h2>仍可成立的解释</h2></div>
      <span className="instrument">多解并存</span>
    </header>
    <div className="panel-body v-body hyp-list">
      {interpretations.map(h => {
        const meta = STATUS_STYLE[h.status];
        const Icon = meta.icon;
        return (
          <article key={h.id} className={`hyp ${meta.cls}`}>
            <div className="hyp-head">
              <Icon size={15} />
              <h3>{h.title}</h3>
              <span className="hyp-badge">{h.badge}</span>
            </div>
            <p>{h.detail}</p>
            {h.volumeNote && <span className="hyp-volume">{h.volumeNote}</span>}
          </article>
        );
      })}
    </div>
  </section>;
}
