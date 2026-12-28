import { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#047857]">
        <Smartphone className="h-3.5 w-3.5" />
        Installed as app
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F52BA] font-medium text-white transition-colors hover:bg-[#0A3D8F] whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-1.5 text-xs' : 'w-full px-4 py-2.5 text-sm'
        }`}
      >
        <Download className="h-4 w-4" />
        Install on Device
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-[#CBD5E1] bg-white font-medium text-[#0F172A] transition-colors hover:border-[#0F52BA] hover:text-[#0F52BA] whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-1.5 text-xs' : 'w-full px-4 py-2.5 text-sm'
        }`}
      >
        <Smartphone className="h-4 w-4" />
        {isIOS ? 'Add to iPhone Home Screen' : 'How to Install as App'}
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <h3 className="font-display text-lg font-semibold text-[#0F172A]">
              Use Cadence like a mobile app
            </h3>
            <div className="mt-3 space-y-3 text-sm leading-relaxed text-[#475569]">
              <p>
                <span className="font-semibold text-[#0F172A]">iPhone / iPad (Safari):</span> Tap the Share button, then choose <strong>Add to Home Screen</strong>.
              </p>
              <p>
                <span className="font-semibold text-[#0F172A]">Android (Chrome):</span> Tap the browser menu (three dots), then choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
              </p>
              <p>
                <span className="font-semibold text-[#0F172A]">Desktop (Chrome / Edge):</span> Click the install icon in the right side of the address bar.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-[#0F52BA] py-2.5 text-sm font-medium text-white hover:bg-[#0A3D8F] cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
