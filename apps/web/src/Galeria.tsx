import { useCallback, useEffect, useRef, useState } from 'react';
import { api, MediaItem } from './api';

const ACCEPT = 'image/jpeg,image/png,image/gif,image/webp,video/mp4';

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function MediaCard({ item, onChange }: { item: MediaItem; onChange: () => void }) {
  const [copied, setCopied] = useState(false);
  const href = new URL(item.url, window.location.origin).toString();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      alert(href);
    }
  };

  return (
    <figure className="surface-card flex flex-col overflow-hidden">
      <div className="bg-platinum-50 border-b hairline">
        {item.type === 'video' ? (
          <video src={item.url} controls preload="metadata" className="w-full aspect-[4/3] object-contain" />
        ) : (
          <img src={item.url} alt={item.name} className="w-full aspect-[4/3] object-contain" />
        )}
      </div>

      <figcaption className="p-4 flex flex-col gap-2">
        <a
          href={item.url}
          target="_blank"
          rel="noreferrer"
          title={item.name}
          className="text-sm font-mono text-onyx break-all underline decoration-platinum-100 underline-offset-4 hover:decoration-champagne transition-colors duration-200"
        >
          {item.name}
        </a>

        <span className="label-eyebrow">
          {item.type === 'video' ? 'video' : 'imagem'} · {sizeLabel(item.size)} ·{' '}
          {new Date(item.uploadedAt).toLocaleString('pt-BR')}
        </span>

        <div className="mt-1 flex items-center gap-1">
          <button className="btn-ghost" onClick={copy}>
            {copied ? 'copiado' : 'copiar link'}
          </button>
          <button
            className="btn-ghost ml-auto text-signal hover:text-signal"
            onClick={async () => {
              if (!confirm(`Remover ${item.name}?`)) return;
              try {
                await api.removeMedia(item.name);
                onChange();
              } catch (err) {
                alert(String(err));
              }
            }}
          >
            remover
          </button>
        </div>
      </figcaption>
    </figure>
  );
}

export default function Galeria() {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setItems(await api.media());
      setError(null);
    } catch (err) {
      setError(String(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const send = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      // um por vez: um mp4 grande ja ocupa a banda toda
      for (const file of Array.from(files)) await api.uploadMedia(file);
      setError(null);
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <>
      <div className="mt-8 surface-card p-6 flex flex-wrap items-center gap-4">
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          multiple
          disabled={busy}
          onChange={(e) => send(e.target.files)}
          className="text-sm text-smoke file:mr-4 file:rounded-sharp file:border-0 file:bg-onyx file:px-5 file:py-2.5 file:text-sm file:font-medium file:text-pearl hover:file:bg-carbon file:cursor-pointer disabled:opacity-40"
        />
        <button className="btn-secondary" onClick={load} disabled={busy}>
          atualizar
        </button>
        {busy && <span className="label-eyebrow text-champagne-100">enviando…</span>}
        <span className="label-eyebrow ml-auto">imagens e .mp4 · ate 100 MB</span>
      </div>

      {error && (
        <div className="mt-6 border border-signal/40 bg-signal/5 text-signal rounded-sharp px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {items.length === 0 && !busy && <p className="mt-8 text-sm text-smoke">Nenhuma midia enviada ainda.</p>}

      <div className="mt-6 grid gap-4 grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
        {items.map((item) => (
          <MediaCard key={item.name} item={item} onChange={load} />
        ))}
      </div>
    </>
  );
}
