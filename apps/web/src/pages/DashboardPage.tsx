import { useCallback, useState } from 'react';
import type { Navigate } from '../App';
import {
  Button,
  DateField,
  EmptyState,
  Feedback,
  Field,
  Icon,
  SelectField,
} from '../components/ui';
import { useFixtureResource } from '../components/useFixtureResource';
import { WorkQueueItem } from '../components/WorkQueueItem';
import { branches, fixtureAdapter, fixtureClock } from '../fixtures/adapter';
import type { DemoScenario, QueueTask } from '../fixtures/types';
import { apiEnabled, hasAccessToken, listDashboardTasks } from '../api/client';
import { formatVietnamDateTime } from '../utils/date-format';

import { tasksForRole } from './dashboardTasks';
const groups: QueueTask['group'][] = [
  'Quá hạn',
  'Trong 2 giờ tới',
  'Hôm nay',
  'Ngày khác',
  'Chờ xác nhận lâu',
];
// Nhóm "Quá hạn" gồm cả đơn chờ duyệt đã qua giờ nhận, nên đặt tên khác ô đếm "Quá hạn" (chỉ đơn trễ trả).
const groupLabels: Partial<Record<QueueTask['group'], string>> = {
  'Quá hạn': 'Đã qua giờ hẹn',
};
const summary: { label: string; kind: QueueTask['kind'] }[] = [
  { label: 'Chờ xác nhận', kind: 'pending' },
  { label: 'Giao trong ngày', kind: 'handover' },
  { label: 'Trả trong ngày', kind: 'return' },
  { label: 'Cần kiểm và quyết toán', kind: 'inspection' },
  { label: 'Quá hạn', kind: 'overdue' },
  { label: 'Giao dịch cần xử lý', kind: 'payment' },
];

const localDateKey = (value: Date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  return `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}-${parts.find((part) => part.type === 'day')?.value}`;
};

export function DashboardPage({
  scenario,
  go,
  initialBranch,
  canConfirm = true,
}: {
  scenario: DemoScenario;
  go: Navigate;
  initialBranch: string;
  canConfirm?: boolean;
}) {
  const realApiMode = apiEnabled && hasAccessToken();
  const [fixtureBranch, setFixtureBranch] = useState(initialBranch || branches[0]);
  const branch = realApiMode ? initialBranch : fixtureBranch;
  const [kind, setKind] = useState('all');
  const [priority, setPriority] = useState('all');
  const [taskStatus, setTaskStatus] = useState('all');
  const [workDateOverride, setWorkDateOverride] = useState<string>();
  const [workDateInputValid, setWorkDateInputValid] = useState(true);
  const defaultWorkDate = realApiMode ? localDateKey(new Date()) : '2026-10-03';
  const workDate = workDateOverride ?? defaultWorkDate;
  const extraFilterCount = [priority !== 'all', taskStatus !== 'all'].filter(Boolean).length;
  const [extraFiltersOpen, setExtraFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [stale, setStale] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const loadQueue = useCallback(
    (currentScenario: DemoScenario) =>
      realApiMode ? listDashboardTasks(branch) : fixtureAdapter.listQueue(currentScenario),
    [branch, realApiMode],
  );
  const { loading, data, error, retry } = useFixtureResource(
    scenario,
    loadQueue,
    `${branch}:${realApiMode ? 'api' : 'fixture'}`,
  );
  const displayedGroups = realApiMode
    ? groups.filter((entry) => entry !== 'Chờ xác nhận lâu')
    : groups;
  const displayedSummary = (
    realApiMode ? summary.filter((entry) => entry.kind !== 'payment') : summary
  ).filter((entry) => canConfirm || entry.kind !== 'pending');
  const effectiveKind = realApiMode && kind === 'payment' ? 'all' : kind;
  const effectivePriority = realApiMode && priority === 'Chờ xác nhận lâu' ? 'all' : priority;
  const scoped = tasksForRole(data ?? [], { canConfirm }).filter(
    (task) => task.branch === branch && !stale.includes(task.id),
  );
  const visibleForDate = workDateInputValid
    ? scoped.filter(
        (task) =>
          !workDate ||
          task.kind === 'pending' ||
          task.kind === 'inspection' ||
          task.workDate === workDate ||
          task.kind === 'overdue',
      )
    : [];
  const visible = workDateInputValid
    ? scoped.filter(
        (task) =>
          (effectiveKind === 'all' || task.kind === effectiveKind) &&
          (effectivePriority === 'all' || task.group === effectivePriority) &&
          (taskStatus === 'all' || task.status === taskStatus) &&
          (!workDate ||
            task.kind === 'pending' ||
            task.kind === 'inspection' ||
            task.workDate === workDate ||
            task.kind === 'overdue') &&
          `${task.orderId} ${task.customer} ${task.phone} ${task.barcode ?? ''} ${task.task}`
            .toLocaleLowerCase('vi')
            .includes(search.toLocaleLowerCase('vi')),
      )
    : [];
  const filtered =
    effectiveKind !== 'all' ||
    effectivePriority !== 'all' ||
    taskStatus !== 'all' ||
    search.trim() !== '' ||
    workDate !== defaultWorkDate;
  const openTask = (task: QueueTask) => {
    if (scenario === 'conflict') {
      setStale((current) => [...current, task.id]);
      setNotice(
        `${task.orderId} vừa được người khác xử lý và đã rời hàng đợi. Bộ lọc hiện tại được giữ.`,
      );
      return;
    }
    go('orders', { order: task.orderId });
  };
  const dateText = formatVietnamDateTime(realApiMode ? new Date() : fixtureClock);
  return (
    <div className="page staff-page dashboard-page">
      <div className="staff-page-heading">
        <div>
          <h1>Bảng việc</h1>
        </div>
        <p className="dashboard-clock">
          {realApiMode ? 'Giờ hiện tại · ' : 'Giờ fixture · '}
          {dateText}
        </p>
      </div>
      <div className={`staff-toolbar dashboard-toolbar ${realApiMode ? 'api-mode' : ''}`}>
        {!realApiMode && (
          <SelectField
            label="Chi nhánh đang làm việc"
            value={branch}
            onChange={(event) => {
              setFixtureBranch(event.target.value);
              setKind('all');
            }}
          >
            {branches.map((entry) => (
              <option key={entry}>{entry}</option>
            ))}
          </SelectField>
        )}
        <Field
          label="Tìm mã đơn, barcode hoặc số điện thoại"
          placeholder="Ví dụ: 0912 345 678"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <SelectField
          label="Loại việc"
          value={effectiveKind}
          onChange={(event) => setKind(event.target.value)}
        >
          <option value="all">Tất cả việc</option>
          {displayedSummary.map((entry) => (
            <option key={entry.kind} value={entry.kind}>
              {entry.label}
            </option>
          ))}
        </SelectField>
        <DateField
          label="Ngày cần xử lý"
          hint={
            canConfirm
              ? 'Việc chờ xác nhận và việc quá hạn luôn hiện, kể cả khác ngày.'
              : 'Việc quá hạn luôn hiện, kể cả khác ngày.'
          }
          value={workDate}
          onChange={setWorkDateOverride}
          onValidityChange={setWorkDateInputValid}
        />
        <button
          type="button"
          className="text-link dashboard-more-filters"
          aria-expanded={extraFiltersOpen}
          aria-controls="dashboard-extra-filters"
          onClick={() => setExtraFiltersOpen((open) => !open)}
        >
          {extraFiltersOpen ? 'Thu gọn bộ lọc' : 'Thêm bộ lọc'}
          {extraFilterCount > 0 && ` (${extraFilterCount})`}
          <Icon name="chevron" size={16} />
        </button>
        <div
          id="dashboard-extra-filters"
          className="queue-extra-filters"
          hidden={!extraFiltersOpen}
        >
          <SelectField
            label="Mức ưu tiên"
            value={effectivePriority}
            onChange={(event) => setPriority(event.target.value)}
          >
            <option value="all">Tất cả mức</option>
            {displayedGroups.map((entry) => (
              <option key={entry} value={entry}>
                {groupLabels[entry] ?? entry}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Trạng thái việc"
            value={taskStatus}
            onChange={(event) => setTaskStatus(event.target.value)}
          >
            <option value="all">Tất cả trạng thái</option>
            <option>Cần xử lý</option>
            <option>Đang xử lý</option>
          </SelectField>
        </div>
      </div>
      <section className="queue-summary" aria-label="Tóm tắt hàng đợi">
        {displayedSummary.map((entry) => (
          <button
            key={entry.kind}
            className={[
              'queue-counter',
              `queue-counter-${entry.kind}`,
              effectiveKind === entry.kind ? 'selected' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={() => setKind(entry.kind)}
            aria-pressed={effectiveKind === entry.kind}
            aria-label={`${entry.label}: ${
              loading
                ? 'đang tải'
                : visibleForDate.filter((task) => task.kind === entry.kind).length
            } việc`}
          >
            <span>{entry.label}</span>
            <strong>
              {loading ? '—' : visibleForDate.filter((task) => task.kind === entry.kind).length}
            </strong>
          </button>
        ))}
      </section>
      <div className="queue-heading">
        <div>
          <h2>Việc cần xử lý</h2>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            setNotice('');
            setStale([]);
            retry();
          }}
        >
          <Icon name="refresh" size={17} /> Làm mới
        </Button>
      </div>
      {notice && (
        <Feedback tone="warning" title="Hàng đợi đã thay đổi">
          {notice}
        </Feedback>
      )}
      {scenario === 'permission' && (
        <Feedback tone="danger" title="Bạn không còn quyền xử lý đơn tại chi nhánh này">
          Chuyển sang chi nhánh được cấp quyền hoặc về tổng quan. Không gửi thao tác cũ.
        </Feedback>
      )}
      {error && (
        <Feedback
          tone="danger"
          title="Không tải được hàng đợi"
          action={
            <Button variant="secondary" onClick={retry}>
              Thử lại
            </Button>
          }
        >
          {error}
        </Feedback>
      )}
      {loading && (
        <div className="queue-skeleton" aria-label="Đang tải hàng đợi">
          {[1, 2, 3, 4].map((entry) => (
            <div className="shimmer" key={entry} />
          ))}
        </div>
      )}
      {!loading && !error && visible.length === 0 && (
        <EmptyState
          title={
            filtered
              ? 'Không có việc khớp bộ lọc'
              : 'Hôm nay chưa có việc cần xử lý ở chi nhánh này'
          }
        >
          {filtered
            ? 'Xóa bộ lọc để xem toàn bộ việc hôm nay.'
            : 'Việc của ngày khác xem bằng cách đổi ngày làm việc ở trên.'}
          <div className="empty-actions">
            {filtered && (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch('');
                  setKind('all');
                  setPriority('all');
                  setTaskStatus('all');
                  setWorkDateOverride(undefined);
                }}
              >
                Xóa bộ lọc
              </Button>
            )}
            <Button variant="quiet" onClick={() => go('orders')}>
              Mở danh sách đơn
            </Button>
          </div>
        </EmptyState>
      )}
      {!loading && !error && visible.length > 0 && (
        <div className="work-groups">
          {displayedGroups.map((group) => {
            const tasks = visible.filter((task) => task.group === group);
            return tasks.length ? (
              <section key={group} className="work-group">
                <div className="work-group-heading">
                  <h3>{groupLabels[group] ?? group}</h3>
                  <span>{tasks.length} việc</span>
                </div>
                <div className="work-list">
                  {tasks.map((task) => (
                    <WorkQueueItem key={task.id} task={task} onOpen={() => openTask(task)} />
                  ))}
                </div>
              </section>
            ) : null;
          })}
        </div>
      )}
      {!realApiMode && <p className="fixture-caption">Các mốc hạn là dữ liệu minh họa.</p>}
    </div>
  );
}
