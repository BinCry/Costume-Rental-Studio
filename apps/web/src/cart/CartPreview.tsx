import { useState } from 'react';
import { pathFor, type Navigate } from '../app/routes';
import { money } from '../components/support';
import { Button, Icon } from '../components/ui';
import { useFixtureResource } from '../components/useFixtureResource';
import { fixtureAdapter } from '../fixtures/adapter';
import type { DemoScenario } from '../fixtures/types';
import { cartUnits, type CartLine } from './cartModel';
import { costumeOptions } from './costumeOptions';
import { CostumeThumb } from './CostumeThumb';
import './cart.css';

const previewSize = 5;
const loadCatalog = (scenario: DemoScenario) => fixtureAdapter.listCatalog(scenario);

/** Quick look at the cart from the header; the cart page has everything shown here. */
function CartPreview({
  lines,
  scenario,
  go,
}: {
  lines: CartLine[];
  scenario: DemoScenario;
  go: Navigate;
}) {
  const { data } = useFixtureResource(scenario, loadCatalog);
  const newest = [...lines].reverse().slice(0, previewSize);
  const hidden = lines.length - newest.length;
  return (
    <div className="cart-preview" role="region" aria-label="Xem nhanh giỏ thuê">
      {newest.length ? (
        <>
          <strong className="cart-preview-title">Món mới thêm</strong>
          <ul>
            {newest.map((line) => {
              const costume = data?.find((entry) => entry.id === line.costumeId);
              const option = costumeOptions(costume).find(
                (entry) => entry.variantId === line.variantId,
              );
              return (
                <li key={line.variantId}>
                  <CostumeThumb costume={costume} />
                  <span>
                    <strong>{line.name}</strong>
                    <small>
                      {line.label} × {line.quantity}
                    </small>
                  </span>
                  {option && <span className="cart-preview-price">{money(option.price)}/ngày</span>}
                </li>
              );
            })}
          </ul>
          <div className="cart-preview-footer">
            <span>
              {hidden > 0 ? `Còn ${hidden} món khác` : `${cartUnits(lines)} bộ trong giỏ`}
            </span>
            <Button onClick={() => go('cart')}>Xem giỏ</Button>
          </div>
        </>
      ) : (
        <p className="cart-preview-empty">Giỏ thuê đang trống.</p>
      )}
    </div>
  );
}

export function HeaderCart({
  lines,
  scenario,
  go,
  current,
}: {
  lines: CartLine[];
  scenario: DemoScenario;
  go: Navigate;
  /** The cart page is open, so a preview would only repeat it. */
  current: boolean;
}) {
  const [open, setOpen] = useState(false);
  const units = cartUnits(lines);
  const openCart: Navigate = (screen, params) => {
    setOpen(false);
    go(screen, params);
  };
  return (
    <div
      className="header-cart"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <a
        className="icon-button"
        href={pathFor('cart')}
        aria-label={`Giỏ thuê, ${units} bộ`}
        aria-current={current ? 'page' : undefined}
        onClick={(event) => {
          event.preventDefault();
          openCart('cart');
        }}
      >
        <Icon name="bag" />
        {units > 0 && (
          <span className="header-cart-count" aria-hidden="true">
            {units}
          </span>
        )}
      </a>
      {open && !current && <CartPreview lines={lines} scenario={scenario} go={openCart} />}
    </div>
  );
}
