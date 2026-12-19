import { Info, OctagonAlert, TriangleAlert } from 'lucide-react';
import type { AnomalySeverity } from '../../shared/api';
import { Tag } from '@/components/kit';

/** Always an icon and a word as well as a colour. */
const LOOK = {
  HIGH: { tone: 'bad', label: 'Serious', icon: OctagonAlert },
  MEDIUM: { tone: 'warning', label: 'Look into it', icon: TriangleAlert },
  LOW: { tone: 'neutral', label: 'Minor', icon: Info },
} as const;

export function SeverityTag({ severity }: { severity: AnomalySeverity }) {
  const { tone, label, icon: Icon } = LOOK[severity];
  return (
    <Tag tone={tone}>
      <Icon className="size-3" />
      {label}
    </Tag>
  );
}
