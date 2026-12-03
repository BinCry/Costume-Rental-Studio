import { useEffect, useId, useState } from 'react';
import { listCatalog } from '../api/client';
import { ImageWithFallback } from '../components/ImageWithFallback';
import { Button } from '../components/ui';
import type { CatalogItem } from '../fixtures/types';

export function ChatCatalogPicker({
  id,
  sending,
  onSend,
}: {
  id: string;
  sending: boolean;
  onSend: (modelId: string) => Promise<void>;
}) {
  const [items, setItems] = useState<CatalogItem[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selection, setSelection] = useState('');
  const selectId = useId();
  const model = items?.find((item) => item.id === selection);

  useEffect(() => {
    let active = true;
    void listCatalog()
      .then((catalog) => {
        if (active)
          setItems(catalog.sort((left, right) => left.name.localeCompare(right.name, 'vi')));
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [retry]);

  return (
    <section id={id} className="chat-catalog-picker" aria-label="Gửi mẫu cho khách">
      {failed ? (
        <div className="chat-load-issue" role="alert">
          <span>Chưa tải được danh mục.</span>
          <Button
            type="button"
            variant="quiet"
            onClick={() => {
              setFailed(false);
              setRetry((current) => current + 1);
            }}
          >
            Tải lại
          </Button>
        </div>
      ) : items?.length === 0 ? (
        <p role="status">Chưa có mẫu đang hiển thị.</p>
      ) : (
        <>
          <label className="sr-only" htmlFor={selectId}>
            Mẫu trang phục muốn gửi
          </label>
          <div className="chat-catalog-options">
            {model?.imageUrl && (
              <div className="chat-catalog-image">
                <ImageWithFallback src={model.imageUrl} alt="" compact />
              </div>
            )}
            <select
              id={selectId}
              value={selection}
              onChange={(event) => setSelection(event.target.value)}
              disabled={!items || sending}
            >
              <option value="" disabled>
                {items ? 'Chọn mẫu trang phục' : 'Đang tải mẫu…'}
              </option>
              {items?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <Button
              type="button"
              disabled={!model}
              loading={sending}
              onClick={() => model && void onSend(model.id)}
            >
              Gửi mẫu
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
