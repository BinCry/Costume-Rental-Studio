import { displayCustomerCode } from '../components/support';
import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  ConfirmDialog,
  Feedback,
  DetailDialog,
  Field,
  SelectField,
  TextAreaField,
  Skeleton,
  Pagination,
  tablePageSize,
} from '../components/ui';
import {
  InlineIssue,
  KeyFacts,
  PageHeading,
  Panel,
  SearchField,
  StateGate,
  Timeline,
} from '../components/studio';
import { useFixtureResource } from '../components/useFixtureResource';
import {
  apiEnabled,
  createCustomerInteraction,
  hasAccessToken,
  listCustomerRentalHistory,
  listCustomerInteractions,
} from '../api/client';
import { studioAdapter, type Customer } from '../fixtures/studio';
import type { DemoScenario } from '../fixtures/types';
import { visibleBranchCustomers } from '../utils/crm-customers';
import { isValidPhone, samePhone } from '../utils/phone';
import { displayPhone } from '../utils/phone';

export function CrmPage({
  scenario,
  branch,
  canManage,
  canCreateCustomer,
}: {
  scenario: DemoScenario;
  branch: string;
  canManage: boolean;
  canCreateCustomer: boolean;
}) {
  const realApiMode = apiEnabled && hasAccessToken();
  const loadCustomers = useCallback(
    (currentScenario: DemoScenario) => studioAdapter.customers(currentScenario, branch),
    [branch],
  );
  const { loading, error, data, retry } = useFixtureResource(scenario, loadCustomers, branch);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState('KH-004');
  const [customerDetailOpen, setCustomerDetailOpen] = useState(false);
  const [interactionOpen, setInteractionOpen] = useState(false);
  const [interactionDiscardOpen, setInteractionDiscardOpen] = useState(false);
  const [interactionHistoryOpen, setInteractionHistoryOpen] = useState(false);
  const [newCustomer, setNewCustomer] = useState<Customer>();
  const [issue, setIssue] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [apiInteractions, setApiInteractions] = useState<Record<string, string[]>>({});
  const [apiRentalHistory, setApiRentalHistory] = useState<Record<string, string[]>>({});
  const [apiRentalHistoryErrors, setApiRentalHistoryErrors] = useState<Record<string, boolean>>({});
  const [rentalHistoryRetry, setRentalHistoryRetry] = useState(0);
  const [apiInteractionErrors, setApiInteractionErrors] = useState<Record<string, boolean>>({});
  const [interactionRetry, setInteractionRetry] = useState(0);
  const [interactionNote, setInteractionNote] = useState('');
  const [interactionType, setInteractionType] = useState<
    'INQUIRY' | 'CONSULTATION' | 'COMPLAINT' | 'FOLLOW_UP' | 'NOTE'
  >('NOTE');
  const [interactionChannel, setInteractionChannel] = useState<
    'IN_PERSON' | 'PHONE' | 'EMAIL' | 'CHAT' | 'SOCIAL'
  >('IN_PERSON');
  const visibleApiCustomers = visibleBranchCustomers(data ?? [], branch, search, realApiMode);
  const activeCustomer = realApiMode
    ? (visibleApiCustomers.find((customer) => customer.code === selected) ?? visibleApiCustomers[0])
    : undefined;
  const activeCustomerCode = activeCustomer?.code ?? selected;
  useEffect(() => {
    if (!realApiMode || !activeCustomer || !customerDetailOpen) return;
    let active = true;
    void listCustomerRentalHistory(activeCustomerCode)
      .then((items) => {
        if (active) setApiRentalHistory((current) => ({ ...current, [activeCustomerCode]: items }));
      })
      .catch(() => {
        if (active)
          setApiRentalHistoryErrors((current) => ({ ...current, [activeCustomerCode]: true }));
      });
    return () => {
      active = false;
    };
  }, [activeCustomer, activeCustomerCode, customerDetailOpen, rentalHistoryRetry, realApiMode]);
  useEffect(() => {
    if (!realApiMode || !activeCustomer || !customerDetailOpen) return;
    let active = true;
    const interactionKey = JSON.stringify([activeCustomerCode, branch]);
    void listCustomerInteractions(activeCustomerCode, branch)
      .then((items) => {
        if (active) setApiInteractions((current) => ({ ...current, [interactionKey]: items }));
      })
      .catch(() => {
        if (active) setApiInteractionErrors((current) => ({ ...current, [interactionKey]: true }));
      });
    return () => {
      active = false;
    };
  }, [
    activeCustomer,
    activeCustomerCode,
    branch,
    customerDetailOpen,
    interactionRetry,
    realApiMode,
  ]);
  const openCustomer = (code: string) => {
    setSelected(code);
    setCustomerDetailOpen(true);
    setInteractionHistoryOpen(false);
    setApiRentalHistoryErrors((current) => ({ ...current, [code]: false }));
    setApiInteractionErrors((current) => ({ ...current, [JSON.stringify([code, branch])]: false }));
    setIssue('');
    setNotice('');
  };
  const saveInteraction = async (customerCode: string) => {
    if (!interactionNote.trim() || busy) return;
    setBusy(true);
    setIssue('');
    try {
      const line = await createCustomerInteraction(customerCode, branch, {
        summary: interactionNote.trim(),
        interactionType,
        channel: interactionChannel,
      });
      const interactionKey = JSON.stringify([customerCode, branch]);
      setApiInteractionErrors((current) => ({ ...current, [interactionKey]: false }));
      setApiInteractions((current) => ({
        ...current,
        [interactionKey]: [line, ...(current[interactionKey] ?? [])],
      }));
      setInteractionNote('');
      setInteractionOpen(false);
      setInteractionHistoryOpen(true);
      setInteractionRetry((value) => value + 1);
      setNotice(
        interactionType === 'COMPLAINT'
          ? 'Đã lưu ghi chú khiếu nại. Nếu cần theo dõi đến khi xử lý xong, hãy tạo yêu cầu hỗ trợ cho khách.'
          : 'Đã lưu ghi chú liên hệ.',
      );
    } catch (e) {
      setIssue(e instanceof Error ? e.message : 'Chưa lưu được ghi chú liên hệ.');
    } finally {
      setBusy(false);
    }
  };
  const closeInteraction = () => {
    if (busy) return;
    if (interactionNote.trim()) {
      setInteractionDiscardOpen(true);
      return;
    }
    setInteractionOpen(false);
    setIssue('');
    setNotice('');
  };
  return (
    <StateGate
      loading={loading}
      error={error}
      data={data}
      retry={retry}
      emptyTitle="Chưa có hồ sơ khách"
      allowEmpty
    >
      {(customers) => {
        const visible = visibleBranchCustomers(customers, branch, search, realApiMode);
        const currentPage = Math.min(page, Math.max(1, Math.ceil(visible.length / tablePageSize)));
        const pageCustomers = visible.slice(
          (currentPage - 1) * tablePageSize,
          currentPage * tablePageSize,
        );
        const person = visible.find((c) => c.code === activeCustomerCode) ?? visible[0];
        const personInteractions = person
          ? (apiInteractions[JSON.stringify([person.code, branch])] ??
            (realApiMode ? [] : person.interactions))
          : [];
        return (
          <div className="page">
            <PageHeading
              title="Khách hàng"
              action={
                canCreateCustomer ? (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setNewCustomer({
                        code: `KH-DEMO-${customers.length + 1}`,
                        name: '',
                        phone: '',
                        email: '',
                        preferredBranch: branch,
                        history: [],
                        interactions: [],
                      })
                    }
                  >
                    + Hồ sơ khách
                  </Button>
                ) : undefined
              }
            />
            {!canManage && (
              <Feedback title="Chỉ xem thông tin khách">
                Tài khoản của bạn chưa được cấp quyền cập nhật hồ sơ hoặc ghi nhận liên hệ.
              </Feedback>
            )}
            <div className="crm-customer-table-workspace">
              <Panel>
                <SearchField
                  label="Tìm tên, mã, số điện thoại"
                  hideLabel
                  value={search}
                  onChange={(value) => {
                    setSearch(value);
                    setPage(1);
                  }}
                />
                {visible.length > 0 && (
                  <div
                    className="responsive-table catalog-admin-table crm-customer-table"
                    role="region"
                    aria-label="Danh sách khách hàng"
                    tabIndex={0}
                  >
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Khách hàng</th>
                          <th scope="col">Điện thoại</th>
                          <th scope="col">Email</th>
                          <th scope="col">Chi nhánh ưu tiên</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageCustomers.map((customer) => {
                          return (
                            <tr
                              key={customer.code}
                              className={`row-clickable ${
                                customerDetailOpen && selected === customer.code ? 'selected' : ''
                              }`}
                              onClick={() => openCustomer(customer.code)}
                            >
                              <td data-label="Khách hàng">
                                <span className="crm-customer-identity">
                                  <button
                                    type="button"
                                    className="row-open"
                                    aria-label={`Xem hồ sơ ${customer.name}`}
                                  >
                                    {customer.name}
                                  </button>
                                  <small title={customer.code}>
                                    {displayCustomerCode(customer.code)}
                                  </small>
                                </span>
                              </td>
                              <td data-label="Điện thoại">{displayPhone(customer.phone) || '—'}</td>
                              <td data-label="Email">{customer.email || '—'}</td>
                              <td data-label="Chi nhánh ưu tiên">
                                {customer.preferredBranch || '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                <Pagination
                  label="Trang danh sách khách"
                  page={currentPage}
                  total={visible.length}
                  onChange={setPage}
                />
                {!visible.length && (
                  <p className="muted crm-customer-empty" role="status">
                    {search
                      ? `Không tìm thấy khách hàng phù hợp tại ${branch}.`
                      : `Chưa có hồ sơ khách tại ${branch}.`}
                  </p>
                )}
              </Panel>
              {customerDetailOpen && person && !interactionOpen && (
                <DetailDialog
                  title={`Hồ sơ khách · ${person.name}`}
                  closeLabel="Đóng hồ sơ khách"
                  className="crm-customer-detail-dialog"
                  onClose={() => setCustomerDetailOpen(false)}
                >
                  <div className="crm-customer-detail">
                    <Panel
                      title="Thông tin khách hàng"
                      action={
                        realApiMode && canManage ? (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setIssue('');
                              setNotice('');
                              setInteractionType('NOTE');
                              setInteractionChannel('IN_PERSON');
                              setInteractionOpen(true);
                            }}
                          >
                            + Ghi chú liên hệ
                          </Button>
                        ) : undefined
                      }
                    >
                      {notice && (
                        <Feedback tone="success" title="Đã lưu">
                          {notice}
                        </Feedback>
                      )}
                      <KeyFacts
                        rows={[
                          { label: 'Mã khách', value: displayCustomerCode(person.code) },
                          { label: 'Điện thoại', value: displayPhone(person.phone) },
                          { label: 'Email', value: person.email },
                          { label: 'Chi nhánh ưu tiên', value: person.preferredBranch },
                        ]}
                      />
                      <details className="crm-history-section">
                        <summary>Lịch sử thuê</summary>
                        {realApiMode &&
                        apiRentalHistory[person.code] === undefined &&
                        !apiRentalHistoryErrors[person.code] ? (
                          <Skeleton label="Đang tải lịch sử thuê…" />
                        ) : realApiMode && apiRentalHistoryErrors[person.code] ? (
                          <Feedback
                            tone="danger"
                            title="Chưa tải được lịch sử thuê"
                            action={
                              <Button
                                variant="secondary"
                                onClick={() => {
                                  setApiRentalHistoryErrors((current) => ({
                                    ...current,
                                    [person.code]: false,
                                  }));
                                  setRentalHistoryRetry((value) => value + 1);
                                }}
                              >
                                Thử lại
                              </Button>
                            }
                          >
                            Kiểm tra quyền xem đơn thuê của tài khoản rồi thử tải lại.
                          </Feedback>
                        ) : (
                          <Timeline
                            items={
                              realApiMode ? (apiRentalHistory[person.code] ?? []) : person.history
                            }
                          />
                        )}
                      </details>
                      <details
                        className="crm-history-section"
                        open={interactionHistoryOpen}
                        onToggle={(event) => setInteractionHistoryOpen(event.currentTarget.open)}
                      >
                        <summary>Lịch sử liên hệ</summary>
                        {realApiMode &&
                        apiInteractions[JSON.stringify([person.code, branch])] === undefined &&
                        !apiInteractionErrors[JSON.stringify([person.code, branch])] ? (
                          <Skeleton label="Đang tải lịch sử liên hệ…" />
                        ) : realApiMode &&
                          apiInteractionErrors[JSON.stringify([person.code, branch])] ? (
                          <Feedback
                            tone="danger"
                            title="Chưa tải được lịch sử liên hệ"
                            action={
                              <Button
                                variant="secondary"
                                onClick={() => {
                                  setApiInteractionErrors((current) => ({
                                    ...current,
                                    [JSON.stringify([person.code, branch])]: false,
                                  }));
                                  setInteractionRetry((value) => value + 1);
                                }}
                              >
                                Thử lại
                              </Button>
                            }
                          >
                            Dữ liệu chưa được xác minh; thử tải lại để xem lịch sử mới nhất.
                          </Feedback>
                        ) : personInteractions.length ? (
                          <Timeline items={personInteractions} />
                        ) : (
                          <p className="muted">Chưa có ghi chú liên hệ.</p>
                        )}
                      </details>
                    </Panel>
                  </div>
                </DetailDialog>
              )}
            </div>
            {interactionOpen && person && (
              <DetailDialog
                title={`Ghi chú liên hệ · ${person.name}`}
                closeLabel="Đóng ghi chú liên hệ"
                className="crm-interaction-detail"
                onClose={closeInteraction}
              >
                <div className="crm-interaction-dialog">
                  <p className="section-help">
                    Lưu nội dung đã trao đổi vào lịch sử liên hệ nội bộ của khách.
                  </p>
                  <div className="stack-form">
                    <SelectField
                      label="Loại trao đổi"
                      value={interactionType}
                      onChange={(event) =>
                        setInteractionType(event.target.value as typeof interactionType)
                      }
                    >
                      <option value="NOTE">Ghi chú</option>
                      <option value="INQUIRY">Hỏi thông tin</option>
                      <option value="CONSULTATION">Tư vấn</option>
                      <option value="COMPLAINT">Khiếu nại</option>
                      <option value="FOLLOW_UP">Theo dõi sau thuê</option>
                    </SelectField>
                    <SelectField
                      label="Kênh liên hệ"
                      value={interactionChannel}
                      onChange={(event) =>
                        setInteractionChannel(event.target.value as typeof interactionChannel)
                      }
                    >
                      <option value="IN_PERSON">Tại quầy</option>
                      <option value="PHONE">Điện thoại</option>
                      <option value="EMAIL">Email</option>
                      <option value="CHAT">Chat</option>
                      <option value="SOCIAL">Mạng xã hội</option>
                    </SelectField>
                    <TextAreaField
                      label="Nội dung trao đổi"
                      value={interactionNote}
                      onChange={(event) => setInteractionNote(event.target.value)}
                      placeholder="Ví dụ khách hẹn đến thử đồ lúc 10:00."
                      maxLength={10_000}
                      required
                    />
                    <InlineIssue text={issue} />
                    <div className="feature-actions">
                      <Button
                        loading={busy}
                        disabled={!interactionNote.trim()}
                        onClick={() => void saveInteraction(person.code)}
                      >
                        Lưu ghi chú
                      </Button>
                      <Button variant="secondary" disabled={busy} onClick={closeInteraction}>
                        Hủy
                      </Button>
                    </div>
                  </div>
                </div>
              </DetailDialog>
            )}
            {interactionDiscardOpen && (
              <ConfirmDialog
                title="Bỏ nội dung chưa lưu?"
                confirmText="Bỏ nội dung"
                onClose={() => setInteractionDiscardOpen(false)}
                onConfirm={() => {
                  setInteractionDiscardOpen(false);
                  setInteractionOpen(false);
                  setInteractionNote('');
                  setIssue('');
                  setNotice('');
                }}
              >
                <p>Nội dung trao đổi đang nhập sẽ bị xóa.</p>
              </ConfirmDialog>
            )}
            {newCustomer && canCreateCustomer && (
              <ConfirmDialog
                title="Tạo hồ sơ khách"
                confirmText="Lưu hồ sơ"
                onClose={() => setNewCustomer(undefined)}
                onConfirm={() => {
                  void (async () => {
                    if (!newCustomer.name.trim() || !isValidPhone(newCustomer.phone)) {
                      setIssue('Nhập họ tên và số điện thoại hợp lệ.');
                      return;
                    }
                    if (realApiMode && !/^\S+@\S+\.\S+$/.test(newCustomer.email.trim())) {
                      setIssue('Nhập email hợp lệ để tạo hồ sơ khách trên hệ thống.');
                      return;
                    }
                    if (
                      customers.some((customer) => samePhone(customer.phone, newCustomer.phone))
                    ) {
                      setIssue(
                        'Số điện thoại đã có hồ sơ. Kiểm tra khách hiện có trước khi tạo hồ sơ khác.',
                      );
                      return;
                    }
                    setBusy(true);
                    setIssue('');
                    try {
                      const saved = await studioAdapter.saveCustomer(newCustomer, scenario);
                      setSelected(saved.code);
                      setNewCustomer(undefined);
                      retry();
                    } catch (e) {
                      setIssue(e instanceof Error ? e.message : 'Không lưu được khách.');
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
                loading={busy}
              >
                <div className="stack-form">
                  <Field
                    label="Họ tên"
                    value={newCustomer.name}
                    onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })}
                  />
                  <Field
                    label="Số điện thoại"
                    value={newCustomer.phone}
                    onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })}
                  />
                  <Field
                    label="Email"
                    value={newCustomer.email}
                    onChange={(e) => setNewCustomer({ ...newCustomer, email: e.target.value })}
                  />
                  <InlineIssue text={issue} />
                </div>
              </ConfirmDialog>
            )}
          </div>
        );
      }}
    </StateGate>
  );
}
