-- =====================================================================
-- Migration 0003: Master data seed
-- อ้างอิง: WSAVA Vaccination Guidelines 2022, AAHA, ราชวิทยาลัยสัตวแพทยศาสตร์ไทย
-- =====================================================================

-- =====================================================================
-- BLOOD TYPES (หมา + แมว)
-- =====================================================================
INSERT INTO blood_types (id, species, code, display_name, compatible_with, notes, sort_order) VALUES
-- หมา: ระบบ DEA (Dog Erythrocyte Antigen)
('bt_d1',  'dog', 'DEA 1.1+', 'DEA 1.1+ (Universal Recipient)', '["DEA 1.1+","DEA 1.1-","DEA 1.2","DEA 3","DEA 4","DEA 5","DEA 7"]', 'รับเลือดได้จากทุกกรุ๊ป แต่ให้ได้เฉพาะ DEA 1.1+', 10),
('bt_d2',  'dog', 'DEA 1.1-', 'DEA 1.1− (Universal Donor)', '["DEA 1.1-"]', 'ผู้บริจาคสากล — รับได้เฉพาะกรุ๊ปเดียวกัน', 20),
('bt_d3',  'dog', 'DEA 1.2', 'DEA 1.2', '["DEA 1.2","DEA 1.1-"]', NULL, 30),
('bt_d4',  'dog', 'DEA 3',   'DEA 3',   '["DEA 3","DEA 1.1-"]',  'พบน้อย ~5%', 40),
('bt_d5',  'dog', 'DEA 4',   'DEA 4',   '["DEA 4","DEA 1.1-"]',  'พบบ่อยที่สุด ~98% ของหมา', 50),
('bt_d6',  'dog', 'DEA 5',   'DEA 5',   '["DEA 5","DEA 1.1-"]',  'พบน้อย ~25%', 60),
('bt_d7',  'dog', 'DEA 7',   'DEA 7',   '["DEA 7","DEA 1.1-"]',  'Dal antigen — สำคัญในหมาบางสายพันธุ์', 70),
-- แมว: ระบบ AB
('bt_c1',  'cat', 'A',  'กรุ๊ป A (พบบ่อยที่สุด ~95%)', '["A"]',    NULL, 10),
('bt_c2',  'cat', 'B',  'กรุ๊ป B (พบน้อย ~5%)',        '["B"]',    'พบมากในสายพันธุ์อังกฤษ/ออสเตรเลีย', 20),
('bt_c3',  'cat', 'AB', 'กรุ๊ป AB (หายากมาก)',         '["A","B","AB"]', 'Universal recipient ของแมว', 30);

-- =====================================================================
-- BREEDS — สุนัข (เรียงตามความนิยมในไทย)
-- =====================================================================
INSERT INTO breeds (id, species, name_th, name_en, size_class, avg_weight_kg_min, avg_weight_kg_max, origin, is_popular, sort_order) VALUES
-- ยอดนิยมในไทย
('br_d001','dog','ไทยหลังอาน',          'Thai Ridgeback',            'medium', 16, 32,  'Thailand', 1, 10),
('br_d002','dog','บางแก้ว',             'Bang Kaew',                 'medium', 15, 25,  'Thailand', 1, 20),
('br_d003','dog','หมาไทยพื้นเมือง',     'Thai Village Dog',          'small',  5,  20,  'Thailand', 1, 30),
('br_d004','dog','โกลเด้น รีทรีฟเวอร์', 'Golden Retriever',          'large',  25, 35,  'UK',        1, 40),
('br_d005','dog','ลาบราดอร์ รีทรีฟเวอร์','Labrador Retriever',       'large',  25, 35,  'Canada',    1, 50),
('br_d006','dog','ชิวาวา',              'Chihuahua',                 'toy',    1.5, 3.5,'Mexico',    1, 60),
('br_d007','dog','ปอมเมอเรเนียน',       'Pomeranian',                'toy',    1.4, 3.2,'Germany',   1, 70),
('br_d008','dog','ชิห์สุ',              'Shih Tzu',                  'small',  4,  7.5, 'China',     1, 80),
('br_d009','dog','บีเกิล',              'Beagle',                    'small',  9,  11,  'England',   1, 90),
('br_d010','dog','ดัชชุน',              'Dachshund',                 'small',  3,  5,   'Germany',   1, 100),
('br_d011','dog','พูเดิ้ล',             'Poodle',                    'medium', 10, 32,  'Germany',   1, 110),
('br_d012','dog','บูลด็อก',             'Bulldog',                   'medium', 20, 25,  'England',   1, 120),
('br_d013','dog','ฝรั่งเศสบูลด็อก',    'French Bulldog',            'small',  8,  13,  'France',    1, 130),
('br_d014','dog','เยอรมัน เชพเพิร์ด',   'German Shepherd',           'large',  22, 40,  'Germany',   1, 140),
('br_d015','dog','ไซบีเรียน ฮัสกี้',   'Siberian Husky',            'medium', 16, 27,  'Russia',    1, 150),
('br_d016','dog','มาลามิวท์',           'Alaskan Malamute',          'large',  34, 38,  'USA',       1, 160),
('br_d017','dog','ร็อตไวเลอร์',         'Rottweiler',                'large',  35, 60,  'Germany',   1, 170),
('br_d018','dog','ดอเบอร์แมน',          'Doberman Pinscher',         'large',  27, 45,  'Germany',   1, 180),
('br_d019','dog','บอร์เดอร์ คอลลี่',   'Border Collie',             'medium', 14, 20,  'Scotland',  1, 190),
('br_d020','dog','ออสเตรเลียน เชพเพิร์ด','Australian Shepherd',     'medium', 16, 32,  'USA',       1, 200),
('br_d021','dog','สปิตซ์',              'Japanese Spitz',            'small',  5,  10,  'Japan',     1, 210),
('br_d022','dog','ชาร์เป',              'Shar Pei',                  'medium', 18, 25,  'China',     1, 220),
('br_d023','dog','บาเซนจิ',             'Basenji',                   'small',  9,  11,  'Congo',     0, 230),
('br_d024','dog','มาลทีส',              'Maltese',                   'toy',    1.5, 4,  'Malta',     1, 240),
('br_d025','dog','ยอร์กเชียร์ เทอร์เรีย','Yorkshire Terrier',       'toy',    2,  3.2, 'England',   1, 250),
('br_d026','dog','มินิเอเจอร์ ชเนาเซอร์','Miniature Schnauzer',     'small',  5,  9,   'Germany',   1, 260),
('br_d027','dog','บอกเซอร์',            'Boxer',                     'large',  25, 32,  'Germany',   1, 270),
('br_d028','dog','เกรตเดน',             'Great Dane',                'giant',  45, 90,  'Germany',   0, 280),
('br_d029','dog','เซ็นต์เบอร์นาร์ด',   'Saint Bernard',             'giant',  64, 120, 'Switzerland',0,290),
('br_d030','dog','กี้ หมา',             'Griffon Bruxellois',        'toy',    3.5, 5,  'Belgium',   0, 300),
('br_d031','dog','คอร์กี้',             'Pembroke Welsh Corgi',      'small',  10, 14,  'Wales',     1, 310),
('br_d032','dog','สามอย',               'Samoyed',                   'medium', 16, 30,  'Russia',    1, 320),
('br_d033','dog','อากิตะ',              'Akita',                     'large',  32, 45,  'Japan',     1, 330),
('br_d034','dog','ชิบะ อินุ',           'Shiba Inu',                 'small',  7,  10,  'Japan',     1, 340),
('br_d035','dog','บาสเซ็ต ฮาวด์',       'Basset Hound',              'medium', 20, 29,  'France',    0, 350),
('br_d036','dog','ดัลเมเชียน',          'Dalmatian',                 'large',  20, 32,  'Croatia',   0, 360),
('br_d037','dog','โดเบอร์แมน พินเชอร์', 'Weimaraner',               'large',  25, 40,  'Germany',   0, 370),
('br_d038','dog','ไอริช เซตเตอร์',      'Irish Setter',              'large',  25, 32,  'Ireland',   0, 380),
('br_d039','dog','อังกฤษ คอ็กเกอร์ สแปเนียล','English Cocker Spaniel','medium',12, 16,'England',  1, 390),
('br_d040','dog','สปริงเกอร์ สแปเนียล', 'English Springer Spaniel',  'medium', 18, 25,  'England',   0, 400),
('br_d041','dog','วิซลา',               'Vizsla',                    'medium', 20, 30,  'Hungary',   0, 410),
('br_d042','dog','ลูกผสม',              'Mixed Breed',               NULL,     NULL,NULL,NULL,       1, 999);

-- แมว
INSERT INTO breeds (id, species, name_th, name_en, size_class, avg_weight_kg_min, avg_weight_kg_max, origin, is_popular, sort_order) VALUES
('br_c001','cat','วิเชียรมาศ',          'Siamese',                   'medium', 3.5, 5.5, 'Thailand',  1, 10),
('br_c002','cat','ขาวมณี',              'Khao Manee',                'medium', 3,   5,   'Thailand',  1, 20),
('br_c003','cat','เปอร์เซีย',           'Persian',                   'large',  4,   7,   'Iran',      1, 30),
('br_c004','cat','เมนคูน',              'Maine Coon',                'large',  5,   10,  'USA',       1, 40),
('br_c005','cat','สก็อตติช โฟลด์',     'Scottish Fold',             'medium', 3,   5,   'Scotland',  1, 50),
('br_c006','cat','อเมริกัน ชอร์ตแฮร์',  'American Shorthair',        'medium', 3,   6,   'USA',       1, 60),
('br_c007','cat','รัสเซียน บลู',        'Russian Blue',              'medium', 3,   6,   'Russia',    1, 70),
('br_c008','cat','แร็กดอลล์',           'Ragdoll',                   'large',  5,   9,   'USA',       1, 80),
('br_c009','cat','เบงกอล',              'Bengal',                    'medium', 4,   7,   'USA',       1, 90),
('br_c010','cat','อะบิสซิเนียน',        'Abyssinian',                'medium', 3,   5,   'Ethiopia',  0, 100),
('br_c011','cat','เบอร์มีส',            'Burmese',                   'medium', 3,   5.5, 'Myanmar',   1, 110),
('br_c012','cat','สฟิงซ์',              'Sphynx',                    'medium', 3,   5,   'Canada',    0, 120),
('br_c013','cat','นอร์เวย์เจียน ฟอเรสต์','Norwegian Forest Cat',    'large',  4,   9,   'Norway',    0, 130),
('br_c014','cat','ตุรกิ แองโกรา',       'Turkish Angora',            'medium', 3,   5,   'Turkey',    0, 140),
('br_c015','cat','มั้งกิ้น',            'Munchkin',                  'small',  2,   4,   'USA',       1, 150),
('br_c016','cat','บริติช ชอร์ตแฮร์',   'British Shorthair',         'large',  4,   8,   'UK',        1, 160),
('br_c017','cat','ลูกผสม',              'Domestic Short Hair',       NULL,     NULL,NULL, NULL,        1, 999);

-- =====================================================================
-- VACCINES — หมา (อ้างอิง WSAVA/AAHA 2022 + ไทย)
-- =====================================================================
INSERT INTO vaccines (id, species, name_th, name_en, aliases, category, description,
  initial_series_doses, initial_interval_days, booster_interval_days, booster_interval_label, sort_order) VALUES
-- Core (จำเป็น)
('vc_d01','dog','พิษสุนัขบ้า','Rabies',
  '["พิษสุนัขบ้า","Rabies","เรบีส์"]','rabies',
  'วัคซีนบังคับตามกฎหมาย กระตุ้นทุก 1 ปีหรือ 3 ปีตามชนิดวัคซีน',
  1, NULL, 365,'ทุก 1 ปี (หรือตามชนิด 3 ปี)', 10),

('vc_d02','dog','วัคซีนรวม 5 โรค (DHPP)','DHPP',
  '["DHPP","DA2PP","DHLPPi","วัคซีนรวม","5 โรค","6 โรค"]','core',
  'Distemper + Hepatitis (Adenovirus-2) + Parvovirus + Parainfluenza — วัคซีนหลักลูกหมา',
  3, 28, 365,'ทุก 1 ปี (หรือ 3 ปีในผู้ใหญ่)', 20),

('vc_d03','dog','วัคซีนรวม 7 โรค (DHLPP)','DHLPP',
  '["DHLPP","7 โรค","Lepto combo"]','core',
  'DHPP + Leptospirosis 2 หรือ 4 สายพันธุ์',
  3, 28, 365,'ทุก 1 ปี', 30),

-- Non-core (แนะนำตามความเสี่ยง)
('vc_d04','dog','ไอกรน/Bordetella','Bordetella bronchiseptica',
  '["Bordetella","บอร์ดาเทลลา","ไอกรนหมา","Kennel Cough"]','non-core',
  'แนะนำสำหรับหมาที่ฝากเลี้ยง/โรงแรมสัตว์/แสดง — ฉีดก่อนเข้า 2 สัปดาห์',
  1, NULL, 365,'ทุก 1 ปี', 40),

('vc_d05','dog','เลปโตสไปโรซิส','Leptospirosis',
  '["Lepto","เลปโต","Leptospira"]','non-core',
  'แนะนำสำหรับหมาที่ออกนอกบ้าน/พื้นที่น้ำท่วม/ฟาร์ม',
  2, 28, 365,'ทุก 1 ปี', 50),

('vc_d06','dog','ไข้หวัดสุนัข','Canine Influenza (H3N2)',
  '["Canine Flu","CIV","ไข้หวัดหมา"]','non-core',
  'แนะนำสำหรับหมาที่ออกสังคมบ่อย ซีรีส์ 2 เข็มห่าง 2-4 สัปดาห์',
  2, 21, 365,'ทุก 1 ปี', 60),

('vc_d07','dog','โรคไลม์','Lyme Disease',
  '["Lyme","Borrelia"]','non-core',
  'ยังไม่แพร่หลายในไทย แต่มีในสุนัขที่เดินทางต่างประเทศ',
  2, 21, 365,'ทุก 1 ปี', 70),

-- เฉพาะ
('vc_d08','dog','วัคซีนไส้เดือนฝอยหัวใจ (ป้องกัน)','Heartworm Prevention',
  '["Heartworm","พยาธิหัวใจ"]','non-core',
  'ยาป้องกัน (ไม่ใช่วัคซีน) ให้รายเดือน — ควรทำหัตถการแยกต่างหาก',
  NULL, NULL, 30,'ทุก 1 เดือน', 80);

-- =====================================================================
-- VACCINES — แมว (WSAVA 2022)
-- =====================================================================
INSERT INTO vaccines (id, species, name_th, name_en, aliases, category, description,
  initial_series_doses, initial_interval_days, booster_interval_days, booster_interval_label, sort_order) VALUES
('vc_c01','cat','พิษสุนัขบ้า (แมว)','Rabies (Cat)',
  '["พิษสุนัขบ้า","Rabies cat"]','rabies',
  'บังคับตามกฎหมาย กระตุ้นทุก 1 ปีหรือ 3 ปี',
  1, NULL, 365,'ทุก 1 ปี', 10),

('vc_c02','cat','วัคซีนรวม 3 โรค แมว (FVRCP)','FVRCP',
  '["FVRCP","3 โรคแมว","Tricat","แพนลิวโคพีเนีย","Herpes","Calici"]','core',
  'Rhinotracheitis (Herpesvirus) + Calicivirus + Panleukopenia — วัคซีนหลักแมว',
  3, 28, 365,'ทุก 1 ปี (หรือ 3 ปีในผู้ใหญ่)', 20),

('vc_c03','cat','มะเร็งเม็ดเลือดขาวแมว (FeLV)','Feline Leukemia Virus (FeLV)',
  '["FeLV","Leukemia","ลิวคีเมียแมว"]','non-core',
  'แนะนำสำหรับแมวออกนอกบ้าน/แมวหลายตัวในบ้าน — ตรวจ FeLV/FIV ก่อนเสมอ',
  2, 28, 365,'ทุก 1 ปี', 30),

('vc_c04','cat','เชื้อราแมว (Dermatophytosis)','Ringworm Vaccine (Cat)',
  '["Ringworm","เชื้อรา","Dermatophyte"]','non-core',
  'ใช้ในแมวฟาร์มหรือที่มีการระบาด — ไม่แพร่หลายในไทย',
  2, 21, 365,'ทุก 1 ปี', 40),

('vc_c05','cat','ภูมิคุ้มกันบกพร่องแมว (FIV)','Feline Immunodeficiency Virus (FIV)',
  '["FIV","AIDS แมว"]','non-core',
  'วัคซีน FIV ไม่ค่อยนิยมในปัจจุบัน — ปรึกษาสัตวแพทย์',
  3, 21, NULL, NULL, 50);

-- =====================================================================
-- VACCINES — ทั้งสองชนิด (หมา + แมว)
-- =====================================================================
INSERT INTO vaccines (id, species, name_th, name_en, aliases, category, description,
  initial_series_doses, initial_interval_days, booster_interval_days, booster_interval_label, sort_order) VALUES
('vc_b01','both','ยาป้องกันพยาธิภายนอก','Ectoparasite Prevention',
  '["เห็บ","หมัด","ไร","Tick","Flea","Mite"]','non-core',
  'ยาหยด/ปลอกคอ/ยากิน กันเห็บหมัด — ให้ตามฉลาก (รายเดือน/3 เดือน)',
  NULL, NULL, 30,'ทุก 1 เดือน', 99);
