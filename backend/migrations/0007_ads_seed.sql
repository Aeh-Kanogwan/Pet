-- =====================================================================
-- 0007 — seed ad_categories เริ่มต้น (อ้างอิง SPEC-overview §4)
-- ใช้ id แบบอ่านง่าย (cat_<slug>) เพื่อ reference ได้สะดวก (ยังคง prefix 'cat_')
-- =====================================================================

INSERT INTO ad_categories (id, slug, name_th, name_en, sort_order, is_active) VALUES
  ('cat_food',       'food',       'อาหาร',            'Food',              1, 1),
  ('cat_toys',       'toys',       'ของเล่น',          'Toys',              2, 1),
  ('cat_equipment',  'equipment',  'อุปกรณ์',          'Equipment',         3, 1),
  ('cat_cage',       'cage',       'กรง/บ้าน',          'Cage & Housing',    4, 1),
  ('cat_bedding',    'bedding',    'ผ้าปู/ที่นอน',      'Bedding',           5, 1),
  ('cat_supplement', 'supplement', 'ยา & อาหารเสริม',   'Meds & Supplements', 6, 1),
  ('cat_service',    'service',    'บริการ',           'Services',          7, 1),
  ('cat_other',      'other',      'อื่นๆ',             'Other',             8, 1);
