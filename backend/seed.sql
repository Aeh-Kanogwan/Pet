-- =====================================================================
-- Seed data สำหรับ dev/demo (รันด้วย: npm run db:seed:local)
-- ครอบคลุม: คลินิก กทม., demo user + pets ที่เป็นผู้บริจาค (ทดสอบ SOS)
-- พิกัดอ้างอิงแถวสุขุมวิท/พระโขนง กรุงเทพฯ
-- =====================================================================

-- ---- Clinics / รพ.สัตว์ ----
INSERT INTO clinics (id, name, lat, lng, address, phone, is_24h, rating, source, verified) VALUES
 ('cl_001','โรงพยาบาลสัตว์ทองหล่อ', 13.7401, 100.5820, 'ซ.ทองหล่อ 9 กรุงเทพฯ', '021234567', 1, 4.6, 'manual', 1),
 ('cl_002','โรงพยาบาลสัตว์ตลิ่งชัน', 13.7780, 100.4560, 'ถ.ราชพฤกษ์ กรุงเทพฯ', '029876543', 1, 4.4, 'manual', 1),
 ('cl_003','คลินิกรักษาสัตว์พระโขนง', 13.7060, 100.6010, 'ถ.สุขุมวิท พระโขนง', '027778888', 0, 4.2, 'google', 1),
 ('cl_004','โรงพยาบาลสัตว์เกษตร', 13.8480, 100.5680, 'ม.เกษตรศาสตร์ กรุงเทพฯ', '025790000', 1, 4.7, 'google', 1),
 ('cl_005','คลินิกสัตวแพทย์สุขุมวิท 26', 13.7220, 100.5700, 'ซ.สุขุมวิท 26', '026655544', 0, 4.1, 'community', 0);

-- ---- Demo owner ----
INSERT INTO users (id, phone, display_name, auth_provider, last_lat, last_lng, last_loc_at) VALUES
 ('u_demo','+66811111111','เจ้าของทดสอบ','phone', 13.7250, 100.5800, datetime('now'));

-- ---- Donor owners (กระจายรอบ ๆ เพื่อทดสอบรัศมี) ----
INSERT INTO users (id, phone, display_name, auth_provider, last_lat, last_lng, last_loc_at) VALUES
 ('u_d1','+66822222222','สมชาย ก.','phone', 13.7300, 100.5850, datetime('now')),  -- ~0.7 km
 ('u_d2','+66833333333','สมหญิง ข.','phone', 13.7600, 100.5900, datetime('now')),  -- ~4 km
 ('u_d3','+66844444444','วิชัย ค.','phone',  13.8500, 100.5000, datetime('now')),  -- ~15+ km (นอกรัศมี)
 ('u_d4','+66855555555','มานี ง.','phone',   13.7100, 100.6100, datetime('now'));  -- ~3.6 km (แมว)

-- ---- Pets (demo) ----
INSERT INTO pets (id, user_id, name, species, breed, sex, weight_kg, blood_type, allergies) VALUES
 ('p_demo','u_demo','เจ้าด่าง','dog','ไทยหลังอาน','male', 22.0, 'DEA 1.1-', NULL),
 ('p_d1','u_d1','บ๊อบบี้','dog','โกลเด้น','male', 30.0, 'DEA 1.1-', NULL),        -- match: dog, DEA 1.1-, >25kg, ใกล้
 ('p_d2','u_d2','ลัคกี้','dog','ลาบราดอร์','female', 27.0, 'DEA 1.1-', NULL),      -- match: dog, DEA 1.1-, ใกล้
 ('p_d3','u_d3','แม็กซ์','dog','เยอรมันเชพเพิร์ด','male', 35.0, 'DEA 1.1-', NULL), -- ตรงเลือดแต่ไกลเกินรัศมี
 ('p_d4','u_d4','เหมียว','cat','วิเชียรมาศ','female', 4.5, 'A', NULL);             -- แมวเลือด A

-- ---- Donor profiles ----
INSERT INTO donor_profiles (pet_id, is_donor, eligible, radius_km, available) VALUES
 ('p_d1', 1, 1, 20, 1),
 ('p_d2', 1, 1, 15, 1),
 ('p_d3', 1, 1, 20, 1),
 ('p_d4', 1, 1, 10, 1);

-- ---- Vaccine records (demo pet) ----
INSERT INTO vaccine_records (id, pet_id, vaccine_name, dose_date, next_due_date, source, verified) VALUES
 ('v_1','p_demo','Rabies (พิษสุนัขบ้า)', '2025-08-15','2026-08-15','manual',1),
 ('v_2','p_demo','DHPP (รวม 5 โรค)',      '2026-06-01','2026-07-28','ocr',1),
 ('v_3','p_demo','Bordetella',            '2026-01-10','2027-01-10','manual',1);
