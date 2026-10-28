SET NAMES utf8mb4;
INSERT IGNORE INTO school (school_id,name,descs,icon,background) VALUES ('campus','复旦大学','复旦大学始建于1905年，坐落于上海，校训为“博学而笃志，切问而近思”。复旦大学图书馆初创于1918年，服务师生的阅读、学习与学术研究。欢迎使用图书馆座位预约系统，选择学习空间，安排专注时光。','/branding/fudan-emblem.svg','');
INSERT IGNORE INTO user (user_id) VALUES ('admin');
INSERT IGNORE INTO user_info (user_id,nick_name,avatar_url) VALUES ('admin','图书馆管理员','/avatar.svg');
INSERT IGNORE INTO user_school (id,user_id,school_id,management) VALUES ('campus-admin','admin','campus',true);
INSERT IGNORE INTO user_record (user_id) VALUES ('admin');
INSERT IGNORE INTO library (library_id,school_id,name,descs,weekend,begin_time,end_time,tt,background) VALUES
('central','campus','文科馆','邯郸校区 · 人文社会科学阅读与学习空间。',true,'08:00:00','22:00:00','02:00:00','/libraries/fudan-arts.jpg'),
('east','campus','江湾馆','江湾校区 · 李兆基图书馆，服务阅读、学习与学术研究。',true,'08:00:00','22:00:00','02:00:00','/libraries/fudan-jiangwan.jpg');
-- Check the school and name too: an existing installation may already have imported these branches through the API with generated IDs.
INSERT IGNORE INTO library (library_id,school_id,name,descs,weekend,begin_time,end_time,tt,background)
SELECT 'fudan-science','campus','理科馆','邯郸校区 · 理科图书馆，位于中央草坪西侧望道路。',true,'08:00:00','22:00:00','02:00:00','/libraries/fudan-science.jpg'
WHERE NOT EXISTS (SELECT 1 FROM library WHERE school_id='campus' AND name='理科馆');
INSERT IGNORE INTO library (library_id,school_id,name,descs,weekend,begin_time,end_time,tt,background)
SELECT 'fudan-medical','campus','医科馆','枫林校区 · 康泉图书馆，面向生物医学与医学人文的阅读空间。',true,'08:00:00','22:00:00','02:00:00','/libraries/fudan-medical.jpg'
WHERE NOT EXISTS (SELECT 1 FROM library WHERE school_id='campus' AND name='医科馆');
INSERT IGNORE INTO library (library_id,school_id,name,descs,weekend,begin_time,end_time,tt,background)
SELECT 'fudan-zhangjiang','campus','张江服务点','张江校区 · 提供文献借阅与学习支持服务。',true,'08:00:00','22:00:00','02:00:00','/libraries/fudan-zhangjiang.jpg'
WHERE NOT EXISTS (SELECT 1 FROM library WHERE school_id='campus' AND name='张江服务点');
INSERT IGNORE INTO library_room (room_id,library_id,name,descs,seat_num) VALUES
('central-1','central','一楼综合阅览室','自然采光，适合日常阅读。',24),
('central-2','central','二楼静音自习室','安静专注，请保持轻声。',24),
('east-1','east','一楼阅览室','开放式阅读空间。',24),
('east-2','east','二楼自习室','适合长时间自习。',24);
INSERT IGNORE INTO school_rule VALUES ('campus','1. 学生使用账号密码登录，可预约今天或明天的座位。\n2. 每个时段为2小时（08:00至22:00），同一时段每人只能预约一个座位。\n3. 维护中的座位不可预约，请在提交前确认时间与地点。\n4. 如不能到馆，请及时在「我的预约」取消预约。\n5. 预约成功后，在预约时段内通过网页办理签到、暂离和结束学习。\n6. 请保持安静，妥善保管个人物品，共同维护学习环境。');
INSERT IGNORE INTO school_notification (notification_id,school_id,user_id,title,context,view,date) VALUES
('welcome','campus','admin','欢迎使用复旦大学图书馆座位预约系统','博学而笃志，切问而近思。欢迎在线选择图书馆、阅览室和预约时段，安排你的学习日程。如行程有变，请及时取消预约，共同维护安静有序的阅读环境。',0,NOW());
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-01','central-1','A01',0,1,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-02','central-1','A02',0,2,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-03','central-1','A03',0,4,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-04','central-1','A04',0,5,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-05','central-1','A05',0,7,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-06','central-1','A06',0,8,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-07','central-1','A07',0,1,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-08','central-1','A08',0,2,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-09','central-1','A09',0,4,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-10','central-1','A10',0,5,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-11','central-1','A11',0,7,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-12','central-1','A12',0,8,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-13','central-1','A13',0,1,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-14','central-1','A14',0,2,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-15','central-1','A15',0,4,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-16','central-1','A16',0,5,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-17','central-1','A17',0,7,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-18','central-1','A18',0,8,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-19','central-1','A19',0,1,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-20','central-1','A20',0,2,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-21','central-1','A21',0,4,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-22','central-1','A22',0,5,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-23','central-1','A23',0,7,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-1-24','central-1','A24',1,8,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-01','central-2','A01',0,1,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-02','central-2','A02',0,2,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-03','central-2','A03',0,4,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-04','central-2','A04',0,5,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-05','central-2','A05',0,7,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-06','central-2','A06',0,8,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-07','central-2','A07',0,1,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-08','central-2','A08',0,2,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-09','central-2','A09',0,4,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-10','central-2','A10',0,5,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-11','central-2','A11',0,7,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-12','central-2','A12',0,8,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-13','central-2','A13',0,1,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-14','central-2','A14',0,2,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-15','central-2','A15',0,4,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-16','central-2','A16',0,5,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-17','central-2','A17',0,7,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-18','central-2','A18',0,8,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-19','central-2','A19',0,1,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-20','central-2','A20',0,2,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-21','central-2','A21',0,4,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-22','central-2','A22',0,5,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-23','central-2','A23',0,7,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('central-2-24','central-2','A24',1,8,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-01','east-1','A01',0,1,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-02','east-1','A02',0,2,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-03','east-1','A03',0,4,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-04','east-1','A04',0,5,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-05','east-1','A05',0,7,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-06','east-1','A06',0,8,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-07','east-1','A07',0,1,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-08','east-1','A08',0,2,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-09','east-1','A09',0,4,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-10','east-1','A10',0,5,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-11','east-1','A11',0,7,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-12','east-1','A12',0,8,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-13','east-1','A13',0,1,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-14','east-1','A14',0,2,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-15','east-1','A15',0,4,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-16','east-1','A16',0,5,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-17','east-1','A17',0,7,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-18','east-1','A18',0,8,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-19','east-1','A19',0,1,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-20','east-1','A20',0,2,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-21','east-1','A21',0,4,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-22','east-1','A22',0,5,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-23','east-1','A23',0,7,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-1-24','east-1','A24',1,8,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-01','east-2','A01',0,1,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-02','east-2','A02',0,2,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-03','east-2','A03',0,4,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-04','east-2','A04',0,5,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-05','east-2','A05',0,7,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-06','east-2','A06',0,8,1,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-07','east-2','A07',0,1,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-08','east-2','A08',0,2,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-09','east-2','A09',0,4,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-10','east-2','A10',0,5,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-11','east-2','A11',0,7,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-12','east-2','A12',0,8,2,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-13','east-2','A13',0,1,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-14','east-2','A14',0,2,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-15','east-2','A15',0,4,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-16','east-2','A16',0,5,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-17','east-2','A17',0,7,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-18','east-2','A18',0,8,4,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-19','east-2','A19',0,1,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-20','east-2','A20',0,2,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-21','east-2','A21',0,4,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-22','east-2','A22',0,5,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-23','east-2','A23',0,7,5,0,1,1);
INSERT IGNORE INTO library_seat (seat_id,room_id,name,repair,x,y,direction,width,height) VALUES ('east-2-24','east-2','A24',1,8,5,0,1,1);
