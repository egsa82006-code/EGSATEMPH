import React from 'react';
import { CheckCircle2, AlertTriangle, AlertOctagon } from 'lucide-react';
import { AssignedLocation, RecordStatus } from '../types/inventory';

export const StatusLabel: React.FC<{ status: RecordStatus }> = ({ status }) => {
  if (status === 'Normal') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-[#9CB380]/20 px-2.5 py-1 text-xs font-medium text-[#2E4618] dark:bg-[#9CB380]/15 dark:text-[#B8CE9C]">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Normal</span>
      </span>
    );
  }

  if (status === 'Advertencia') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-[#D4A373]/25 px-2.5 py-1 text-xs font-medium text-[#6B4318] dark:bg-[#D4A373]/18 dark:text-[#E5BD94]">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Advertencia</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-[#E07A5F]/20 px-2.5 py-1 text-xs font-medium text-[#7C2B17] dark:bg-[#E07A5F]/18 dark:text-[#F09D87]">
      <AlertOctagon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Alerta</span>
    </span>
  );
};

export const LocationLabel: React.FC<{ location: AssignedLocation }> = ({ location }) => {
  const styles: Record<AssignedLocation, string> = {
    'Silo 1': 'bg-[#9CB380]/18 text-[#30471B] dark:bg-[#9CB380]/15 dark:text-[#BDD2A3]',
    'Silo 2': 'bg-[#D4A373]/20 text-[#66411A] dark:bg-[#D4A373]/15 dark:text-[#E4BC95]',
    'Silo 3': 'bg-[#A8A29E]/20 text-[#3F3C36] dark:bg-[#A8A29E]/15 dark:text-[#D5D2CA]',
    'Bodega 2 Soya': 'bg-[#E07A5F]/16 text-[#792A16] dark:bg-[#E07A5F]/15 dark:text-[#EDA28E]',
    'Sin asignar': 'bg-[#E5E2DC]/60 text-[#64615A] dark:bg-[#32322E]/80 dark:text-[#A3A199]',
  };

  return (
    <span className={`inline-block rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${styles[location] || styles['Sin asignar']}`}>
      {location}
    </span>
  );
};
