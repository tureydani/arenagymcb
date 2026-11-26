'use client';

import { useState } from 'react';
import CajaActual from './CajaActual';

export default function JornadasCajaPage() {
  const [tab, setTab] = useState<'actual' | 'historial'>('actual');

  return (
    <div>
      <h1 className="font-display text-xl font-semibold">Caja</h1>
      <div className="mt-3 flex gap-1 border-b border-[var(--surface-border)]">
        <button
          onClick={() => setTab('actual')}
          className={`px-4 py-2 text-sm font-medium ${
            tab === 'actual'
              ? 'border-b-2 border-[var(--accent)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          Caja actual
        </button>
        <button
          onClick={() => setTab('historial')}
          className={`px-4 py-2 text-sm font-medium ${
            tab === 'historial'
              ? 'border-b-2 border-[var(--accent)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          Historial
        </button>
      </div>

      <div className="mt-4">
        {tab === 'actual' ? (
          <CajaActual />
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">Historial (próximamente).</p>
        )}
      </div>
    </div>
  );
}
