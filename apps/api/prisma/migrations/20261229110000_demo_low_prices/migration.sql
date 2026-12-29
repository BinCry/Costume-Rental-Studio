-- Giá thấp để demo thanh toán thật: thuê 1.000đ/ngày, cọc 8.000đ
-- (tiền giữ chỗ online bằng 1/4 tiền cọc, tức 2.000đ mỗi bộ).
-- Giá gốc (thuê / cọc): AD-LOTUS 350.000 / 1.000.000, CP-NHATBINH 550.000 / 1.500.000,
-- EV-GALA 650.000 / 1.750.000. Đơn đã tạo giữ nguyên giá đã chốt.
UPDATE costume_variants
SET daily_rental_price_vnd = 1000, deposit_amount_vnd = 8000, updated_at = now()
WHERE variant_code IN (
  'AD-LOTUS-M', 'AD-LOTUS-L',
  'CP-NHATBINH-M', 'CP-NHATBINH-L',
  'EV-GALA-M', 'EV-GALA-L'
);
