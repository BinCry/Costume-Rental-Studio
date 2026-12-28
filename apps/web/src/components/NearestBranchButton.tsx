import { useContext, useEffect, useRef, useState } from 'react';
import { formatDistance, locationErrorText, rankBranches } from '../utils/nearest-branch';
import { Button, Icon } from './ui';
import { BranchDirectoryContext } from './useBranchOptions';

/** Chọn chi nhánh gần khách nhất. Vị trí chỉ dùng để tính khoảng cách trên máy khách. */
export function NearestBranchButton({
  value,
  onSelect,
}: {
  value: string;
  onSelect: (branchName: string) => void;
}) {
  const items = useContext(BranchDirectoryContext)?.items ?? [];
  const [locating, setLocating] = useState(false);
  const [issue, setIssue] = useState('');
  const [ranked, setRanked] = useState<{ name: string; km: number }[]>([]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const located = items.filter(
    (branch) => typeof branch.latitude === 'number' && typeof branch.longitude === 'number',
  );
  if (!window.isSecureContext || !navigator.geolocation || !located.length) return null;

  const find = () => {
    setLocating(true);
    setIssue('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!mounted.current) return;
        const next = rankBranches(coords, located).map(({ branch, km }) => ({
          name: branch.name,
          km,
        }));
        setRanked(next);
        setLocating(false);
        if (next[0]) onSelect(next[0].name);
      },
      (error) => {
        if (!mounted.current) return;
        setIssue(locationErrorText(error.code));
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  };
  const current = ranked.find((entry) => entry.name === value);

  return (
    <div className="nearest-branch">
      <Button type="button" variant="quiet" loading={locating} onClick={find}>
        <Icon name="pin" size={16} /> Tìm chi nhánh gần tôi
      </Button>
      <p role="status">
        {issue ||
          (current
            ? `${current === ranked[0] && ranked.length > 1 ? 'Gần bạn nhất, cách' : 'Cách bạn'} khoảng ${formatDistance(current.km)}`
            : '')}
      </p>
    </div>
  );
}
