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
    <div className="card media-card">
      {item.type === 'video' ? (
        <video src={item.url} controls preload="metadata" />
      ) : (
        <img src={item.url} alt={item.name} />
      )}

      <div className="row">
        <a href={item.url} target="_blank" rel="noreferrer" title={item.name}>
          {item.name}
        </a>
      </div>

      <div className="row">
        <span className="muted">
          {sizeLabel(item.size)} · {new Date(item.uploadedAt).toLocaleString('pt-BR')}
        </span>
      </div>

      <div className="row">
        <button onClick={copy}>{copied ? 'copiado!' : 'copiar link'}</button>
        <button
          className="danger"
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
    </div>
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
    <section>
      <div className="row">
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          multiple
          disabled={busy}
          onChange={(e) => send(e.target.files)}
        />
        <button onClick={load} disabled={busy}>
          atualizar
        </button>
        {busy && <span className="muted">enviando…</span>}
      </div>
      <p className="muted">Imagens (jpg, png, gif, webp) e videos .mp4 de ate 100 MB.</p>

      {error && <div className="error">{error}</div>}

      {items.length === 0 && !busy && <p className="muted">Nenhuma midia enviada ainda.</p>}

      <div className="media-grid">
        {items.map((item) => (
          <MediaCard key={item.name} item={item} onChange={load} />
        ))}
      </div>
    </section>
  );
}
