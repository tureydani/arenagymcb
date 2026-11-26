export default function Tarjeta({ titulo, valor, destacado }: { titulo: string; valor: string; destacado?: boolean }) {
  return (
    <div
      className={`rounded-lg border px-4 py-3 ${
        destacado
          ? 'border-[var(--accent)] bg-[var(--accent-bg)]'
          : 'border-[var(--surface-border)] bg-[var(--surface)]'
      }`}
    >
      <p className="text-xs text-[var(--text-secondary)]">{titulo}</p>
      <p className="font-display text-lg font-semibold">Bs {Number(valor).toFixed(2)}</p>
    </div>
  );
}
