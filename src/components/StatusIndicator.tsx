import React from 'react';
import { CheckCircle2, AlertTriangle, AlertOctagon } from 'lucide-react';
import { AssignedLocation, RecordStatus } from '../types/inventory';

export const StatusLabel: React.FC<{ status: RecordStatus }> = ({ status }) => {
  if (status === 'Normal') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] dark:text-[#4ADE80]">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Normal</span>
      </span>
    );
  }

  if (status === 'Advertencia') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Advertencia</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">
      <AlertOctagon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Alerta</span>
    </span>
  );
};

export const LocationLabel: React.FC<{ location: AssignedLocation }> = ({ location }) => {
  const styles: Record<AssignedLocation, string> = {
    'Silo 1': 'text-[#0F172A] dark:text-[#E2E8F0]',
    'Silo 2': 'text-[#0F172A] dark:text-[#E2E8F0]',
    'Silo 3': 'text-[#0F172A] dark:text-[#E2E8F0]',
    'Bodega 2 Soya': 'text-[#0F172A] dark:text-[#E2E8F0]',
    'Sin asignar': 'text-[#64748B] dark:text-[#94A3B8]',
  };

  return (
    <span className={`inline-block text-xs font-medium whitespace-nowrap ${styles[location] || styles['Sin asignar']}`}>
      {location}
    </span>
  );
};
