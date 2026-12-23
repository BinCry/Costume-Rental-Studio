import { useContext, useId, useState } from 'react';
import { Icon } from './ui';
import { BranchDirectoryContext } from './useBranchOptions';

/** Address line that opens the map; the arrow next to it reveals the full address and phone. */
export function BranchAddressNote({
  branchName,
  address,
}: {
  branchName: string;
  address?: string | null;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const branch = useContext(BranchDirectoryContext)?.items.find((item) => item.name === branchName);
  const location = (address ?? branch?.address)?.trim();
  const phone = branch?.phone?.trim();
  if (!location) return null;

  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`;

  return (
    <div className="branch-location-note" data-expanded={expanded ? '' : undefined}>
      <Icon name="pin" size={16} />
      <address id={id}>
        <a
          href={mapUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${location}. Mở vị trí ${branchName} trên bản đồ`}
        >
          {location}
        </a>
        {expanded && phone && (
          <a href={`tel:${phone.replace(/[^+\d]/g, '')}`}>Điện thoại: {phone}</a>
        )}
      </address>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={id}
        aria-label={
          expanded ? `Thu gọn thông tin ${branchName}` : `Xem đầy đủ thông tin ${branchName}`
        }
        onClick={() => setExpanded(!expanded)}
      >
        <Icon name="chevron" size={16} />
      </button>
    </div>
  );
}
