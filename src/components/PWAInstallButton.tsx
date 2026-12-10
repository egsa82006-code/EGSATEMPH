import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  showGuideFallback?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  showGuideFallback = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  if (!isInstallable && !isIOS && !showGuideFallback) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center gap-1.5 rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
          isInstallable
            ? 'border-[#1C1B18] bg-[#1C1B18] px-3 py-2 text-xs font-medium text-[#F6F5F2] hover:bg-[#33312C] dark:border-[#F4F4F0] dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]'
            : 'border-[#E5E2DC] bg-white px-3 py-2 text-xs font-medium text-[#1C1B18] hover:bg-[#ECEAE3] dark:border-[#32322E] dark:bg-[#20201E] dark:text-[#F4F4F0] dark:hover:bg-[#2A2A27]'
        }`}
        title="Instalar aplicación en celular, tablet o computadora"
      >
        {isIOS ? <Smartphone className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
        {!compact && <span>{isIOS ? 'Instalar en iOS' : 'Instalar App'}</span>}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E2DC] bg-white p-6 shadow-xl dark:border-[#32322E] dark:bg-[#20201E]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="pwa-guide-title"
                  className="font-display text-lg font-semibold text-[#1C1B18] dark:text-[#F4F4F0]"
                >
                  Instalar TermoPuerto en dispositivo
                </h3>
                <p className="mt-1 text-xs text-[#64615A] dark:text-[#A3A199]">
                  Úsala como aplicación directa en tablets de bodega o teléfonos de muelle.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1.5 text-[#64615A] hover:bg-[#F6F5F2] dark:text-[#A3A199] dark:hover:bg-[#2A2A27]"
                aria-label="Cerrar guía de instalación"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm text-[#43403A] dark:text-[#D5D2CA]">
                <li>
                  1. Toca el botón <strong>Compartir</strong> en la barra inferior de Safari.
                </li>
                <li>
                  2. Desliza hacia abajo y selecciona <strong>Agregar a pantalla de inicio</strong>.
                </li>
                <li>
                  3. Pulsa <strong>Agregar</strong> arriba a la derecha.
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-sm text-[#43403A] dark:text-[#D5D2CA]">
                <li>
                  1. Abre el sistema directamente en su URL principal (fuera de vista previa embebida) usando Chrome o Edge.
                </li>
                <li>
                  2. Abre el menú del navegador (<strong>⋮</strong>) o el icono de instalación en la barra de direcciones.
                </li>
                <li>
                  3. Selecciona <strong>Instalar aplicación</strong> o <strong>Agregar a la pantalla principal</strong>.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#1C1B18] py-2.5 text-sm font-medium text-[#F6F5F2] transition-colors hover:bg-[#33312C] dark:bg-[#F4F4F0] dark:text-[#141413] dark:hover:bg-[#E0DFDA]"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};
