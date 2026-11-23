-- 仅供明确手动首次初始化；遇到已有账号或院系应停止，不覆盖、不重置。
SET NAMES utf8mb4;
SET time_zone = '+00:00';
START TRANSACTION;
-- 官网院系专业（2026-11-06核对）：https://www.fudan.edu.cn/489/list.htm
-- 保留原3个样例院系顺序；计算机科学技术学院保留用于现有账号和资源归属。
INSERT INTO department(name) VALUES
  ('计算机科学技术学院'),
  ('数学科学学院'),
  ('新闻学院'),
  ('中国语言文学系'),
  ('外国语言文学学院'),
  ('历史学系'),
  ('旅游学系'),
  ('文物与博物馆学系'),
  ('哲学学院'),
  ('法学院'),
  ('国际关系与公共事务学院'),
  ('社会发展与公共政策学院'),
  ('经济学院'),
  ('国际金融学院'),
  ('管理学院'),
  ('马克思主义学院'),
  ('国际文化交流学院'),
  ('物理学系'),
  ('现代物理研究所/核科学与技术系'),
  ('化学系'),
  ('高分子科学系'),
  ('环境科学与工程系'),
  ('大气与海洋科学系'),
  ('微电子学院'),
  ('航空航天系'),
  ('生命科学学院'),
  ('大数据学院'),
  ('集成电路与微纳电子创新学院'),
  ('计算与智能创新学院'),
  ('生物医学工程与技术创新学院'),
  ('智能机器人与先进制造创新学院'),
  ('智能材料与未来能源创新学院'),
  ('未来信息创新学院'),
  ('基础医学院'),
  ('中山临床医学院'),
  ('华山临床医学院'),
  ('公共卫生学院'),
  ('药学院'),
  ('护理学院'),
  ('口腔医学院'),
  ('法医学与法庭科学学院'),
  ('卓越工程师学院'),
  ('国际传播与全球领导力学院'),
  ('生物技术学院'),
  ('上海全球南方学院'),
  ('艺术教育中心'),
  ('体育教学部'),
  ('终身教育集团(终身教育学院)');
INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password)
VALUES ('ADMIN','admin','admin@example.edu','pbkdf2-sha256$600000$gKL/BH1cMM02VNZ81kYPlg==$Bnkt8tQIaKxhkzoLr+N06JgckLhuGEya5No+JEDJu4Y=',0);
INSERT INTO reservation_policy(policy_key,max_single_hours,version) VALUES ('GLOBAL',4,0);
INSERT INTO management_role(code,name,scope_type,builtin) VALUES ('SYSTEM_ADMIN','系统管理员','ALL_ROOMS',1);
INSERT INTO management_account_role(account_id,role_id) SELECT a.id,r.id FROM login_account a CROSS JOIN management_role r WHERE a.account_type='ADMIN' AND r.code='SYSTEM_ADMIN';
COMMIT;
