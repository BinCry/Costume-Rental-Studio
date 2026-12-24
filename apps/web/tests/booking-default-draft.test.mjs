const { afterEach, beforeEach, describe, expect, it, vi } = globalThis;
let pendingOrder;

beforeEach(() => {
  pendingOrder = null;
  vi.resetModules();
  vi.stubEnv('VITE_API_URL', 'https://api.example.test/');
  vi.stubGlobal('window', {
    sessionStorage: {
      getItem: (key) =>
        key === 'costume-rental.access-token'
          ? 'studio-access-token'
          : key === 'costume-rental.pending-order.v1'
            ? pendingOrder
            : null,
      setItem: () => undefined,
      removeItem: () => undefined,
    },
    location: { pathname: '/dat-thue', search: '' },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => undefined)),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function renderBooking(context, customerAuthenticated = false) {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { BookingPage } = await import('../src/pages/BookingPage.tsx');
  const { BranchDirectoryContext, useBranchDirectory } =
    await import('../src/components/useBranchOptions.ts');
  function BookingWithBranches(props) {
    return React.createElement(
      BranchDirectoryContext,
      { value: useBranchDirectory() },
      React.createElement(BookingPage, props),
    );
  }
  return renderToStaticMarkup(
    React.createElement(BookingWithBranches, {
      scenario: 'normal',
      go: () => undefined,
      initialContext: new URLSearchParams(context),
      customerAuthenticated,
    }),
  );
}

describe('checkout (live API mode)', () => {
  it('waits for the catalog before a linked costume can be ordered', async () => {
    const html = await renderBooking('costume=model-1&variant=CODE-1&branch=Quận 1');
    expect(html).toContain('Trang phục · 1 bộ');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Đăng nhập để gửi yêu cầu/);
  });

  it('does not preselect the sample costume that is not in the catalog', async () => {
    const html = await renderBooking('');

    expect(html).toContain('Chưa có trang phục để đặt');
    expect(html).toContain('Về giỏ thuê');
    expect(html).not.toContain('Áo dài Lina');
    expect(html).not.toContain('Hồng phấn');
  });

  it('pauses the form when an earlier submission has an unknown outcome', async () => {
    pendingOrder = JSON.stringify({
      clientRequestId: '10000000-0000-4000-8000-000000000008',
      customerUserId: '10000000-0000-4000-8000-000000000001',
      body: '{}',
      summary: {
        branch: 'Chi nhánh 1',
        pickup: '2026-12-01T10:00',
        returnAt: '2026-12-03T10:00',
        quantity: 1,
      },
    });
    const html = await renderBooking('', true);
    expect(html).toContain('Kiểm tra yêu cầu vừa gửi');
    expect(html).toContain('Kiểm tra và tiếp tục lần gửi trước');
    expect(html).not.toContain('Trang phục ·');
  });
});
