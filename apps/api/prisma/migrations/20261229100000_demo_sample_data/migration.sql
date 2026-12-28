-- Tọa độ gần đúng theo Google Maps, chỉ điền khi chi nhánh chưa có tọa độ.
UPDATE branches b
SET latitude = c.latitude, longitude = c.longitude, updated_at = now()
FROM (VALUES
  ('HCM-Q1', 10.7743586, 106.7028712),
  ('HCM-Q3', 10.7697036, 106.6837819)
) AS c(branch_code, latitude, longitude)
WHERE b.branch_code = c.branch_code AND b.latitude IS NULL AND b.longitude IS NULL;

-- Đánh giá mẫu để demo: 6 khách mẫu (không có mật khẩu), mỗi đánh giá gắn với một đơn
-- hoàn tất 0đ, mã MAU-DG-, không có thanh toán.
-- Bỏ qua khi chưa có mẫu trang phục tương ứng. Lỗi dữ liệu chỉ ghi cảnh báo, vì
-- migration thất bại sẽ làm API không khởi động được.
DO $$
BEGIN
  CREATE TEMP TABLE mau ON COMMIT DROP AS
  SELECT r.*, v.variant_id, v.unit_id, v.branch_id
  FROM (VALUES
    (1, 'Áo dài Sen Việt', 1, 5, 6, false, 'Vải mềm, họa tiết sen thêu đẹp hơn trong ảnh. Mình mặc chụp kỷ yếu, ai cũng hỏi thuê ở đâu.'),
    (2, 'Áo dài Sen Việt', 2, 5, 17, false, 'Áo sạch, được ủi phẳng sẵn. Nhân viên tư vấn size rất vừa.'),
    (3, 'Áo dài Sen Việt', 4, 4, 33, true, 'Áo đẹp, tà hơi dài so với mình cao 1m55 nên phải mang giày cao.'),
    (4, 'Áo dài Ngọc Trai', 6, 5, 9, false, 'Màu ngọc trai lên hình rất sang, mặc dự lễ cưới của chị gái.'),
    (5, 'Áo dài Ngọc Trai', 4, 4, 28, false, 'Chất vải tốt, cúc cổ hơi chặt một chút. Sẽ thuê lại.'),
    (6, 'Nhật Bình Hoàng Gia', 3, 5, 12, false, 'Bộ đồ đầy đủ phụ kiện, đường thêu tỉ mỉ. Chụp ở Dinh Độc Lập rất hợp.'),
    (7, 'Nhật Bình Hoàng Gia', 1, 5, 24, true, 'Được hướng dẫn cách mặc kỹ nên tự mặc lại ở nhà không khó.'),
    (8, 'Nhật Bình Hoàng Gia', 5, 3, 41, false, 'Áo đẹp nhưng khá nóng khi chụp ngoài trời buổi trưa.'),
    (9, 'Đầm Dạ Hội Ánh Sao', 2, 5, 5, false, 'Đầm lấp lánh vừa đủ, đi tiệc cuối năm rất nổi bật.'),
    (10, 'Đầm Dạ Hội Ánh Sao', 6, 4, 20, false, 'Form đẹp, phần eo ôm. Nên thử trước khi thuê để chọn đúng size.'),
    (11, 'Đầm Dạ Hội Ánh Sao', 4, 5, 37, true, 'Nhận và trả đồ nhanh, đầm thơm và sạch.'),
    (12, 'Tuxedo Midnight', 3, 5, 8, false, 'Vest đứng form, mặc làm phù rể rất lịch sự.'),
    (13, 'Tuxedo Midnight', 5, 4, 26, false, 'Chất vải dày dặn, tay áo hơi dài nhưng vẫn ổn.'),
    (14, 'Pháp Sư Học Viện', 5, 5, 11, false, 'Áo choàng đẹp, cả nhóm mình thuê đi lễ hội hóa trang rất vui.'),
    (15, 'Pháp Sư Học Viện', 2, 4, 30, true, 'Trang phục giống hình, phụ kiện đầy đủ.'),
    (16, 'Đầm Satin Lam Đêm', 6, 5, 14, false, 'Satin mềm, màu xanh đậm tôn da. Rất hài lòng.'),
    (17, 'Đầm Satin Lam Đêm', 1, 4, 35, false, 'Đầm đẹp, dễ nhăn nên cần treo ngay khi mang về.'),
    (18, 'Vest Xanh Than', 3, 4, 19, false, 'Vest gọn gàng, hợp đi phỏng vấn và dự tiệc.'),
    (19, 'Vest Xanh Than', 5, 5, 44, true, 'Giá thuê hợp lý, thủ tục nhận đồ nhanh.'),
    (20, 'Áo dài Gấm Đào', 4, 5, 10, false, 'Màu hồng đào tươi, chụp ảnh Tết rất hợp.'),
    (21, 'Áo dài Gấm Đào', 6, 4, 31, false, 'Gấm dày, giữ form tốt. Mặc hơi ấm nhưng đẹp.')
  ) AS r(n, model_name, customer_n, stars, days_ago, anonymous, content)
  JOIN LATERAL (
    SELECT cv.id AS variant_id, cu.id AS unit_id, cu.current_branch_id AS branch_id
    FROM costume_units cu
    JOIN costume_variants cv ON cv.id = cu.variant_id
    JOIN costume_models cm ON cm.id = cv.model_id
    WHERE cm.name = r.model_name AND cm.status = 'ACTIVE' AND cv.status = 'ACTIVE'
    ORDER BY md5(cu.id::text || r.n) LIMIT 1
  ) v ON true;

  IF NOT EXISTS (SELECT 1 FROM mau) THEN
    RETURN;
  END IF;

  INSERT INTO users (id, email, display_name, status, updated_at)
  SELECT ('00000000-0000-4000-9a01-' || lpad(n::text, 12, '0'))::uuid, 'khach-mau-' || n || '@example.com', name, 'ACTIVE', now()
  FROM (VALUES
    (1, 'Minh Anh'),
    (2, 'Thu Trang'),
    (3, 'Quốc Huy'),
    (4, 'Bảo Ngọc'),
    (5, 'Hoàng Long'),
    (6, 'Khánh Vy')
  ) AS p(n, name)
  ON CONFLICT DO NOTHING;

  INSERT INTO customers (user_id, customer_code, internal_note, updated_at)
  SELECT ('00000000-0000-4000-9a01-' || lpad(n::text, 12, '0'))::uuid, 'MAU-DG-' || lpad(n::text, 2, '0'), 'Khách mẫu để demo đánh giá', now()
  FROM generate_series(1, 6) AS n
  ON CONFLICT DO NOTHING;

  INSERT INTO rental_orders (id, order_code, customer_user_id, pickup_branch_id, channel,
    planned_start_at, planned_due_at, customer_note, status, policy_version_id, created_by,
    picked_up_at, returned_at, inspection_status, return_notes, financially_settled_at,
    created_at, updated_at)
  SELECT ('00000000-0000-4000-9a02-' || lpad(n::text, 12, '0'))::uuid, 'MAU-DG-' || lpad(n::text, 3, '0'), ('00000000-0000-4000-9a01-' || lpad(customer_n::text, 12, '0'))::uuid,
    branch_id, 'ONLINE', t - interval '4 days', t - interval '2 days',
    'Đơn mẫu để demo đánh giá, không phát sinh tiền', 'COMPLETED',
    (SELECT id FROM rental_policy_versions ORDER BY created_at DESC LIMIT 1),
    ('00000000-0000-4000-9a01-' || lpad(customer_n::text, 12, '0'))::uuid, t - interval '4 days', t - interval '2 days', 'COMPLETED',
    'Đơn mẫu', t - interval '2 days', now() - interval '95 days' - make_interval(hours => n), now()
  FROM (SELECT *, now() - make_interval(days => days_ago) AS t FROM mau) m
  ON CONFLICT DO NOTHING;

  INSERT INTO rental_order_items (id, order_id, variant_id, unit_id, allocation_status, occupied_from,
    occupied_until, billable_days, unit_daily_price_vnd, unit_deposit_vnd,
    pickup_condition_grade, return_condition_grade, updated_at)
  SELECT ('00000000-0000-4000-9a03-' || lpad(m.n::text, 12, '0'))::uuid, o.id, m.variant_id, m.unit_id, 'COMPLETED', o.planned_start_at,
    o.planned_due_at, 2, 0, 0, 'GOOD', 'GOOD', now()
  FROM mau m JOIN rental_orders o ON o.id = ('00000000-0000-4000-9a02-' || lpad(m.n::text, 12, '0'))::uuid
  ON CONFLICT DO NOTHING;

  INSERT INTO rental_reviews (id, order_id, customer_user_id, variant_id, stars, content,
    is_anonymous, moderation_note, created_at, updated_at)
  SELECT ('00000000-0000-4000-9a04-' || lpad(n::text, 12, '0'))::uuid, ('00000000-0000-4000-9a02-' || lpad(n::text, 12, '0'))::uuid, ('00000000-0000-4000-9a01-' || lpad(customer_n::text, 12, '0'))::uuid, variant_id, stars, content,
    anonymous, 'Đánh giá mẫu để demo', now() - make_interval(days => days_ago), now()
  FROM mau
  ON CONFLICT DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Bỏ qua đánh giá mẫu: %', SQLERRM;
END $$;
