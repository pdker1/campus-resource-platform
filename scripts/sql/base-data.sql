-- 仅供明确手动首次初始化；遇到已有账号或院系应停止，不覆盖、不重置。
SET NAMES utf8mb4;
SET time_zone = '+00:00';
START TRANSACTION;
INSERT INTO department(name) VALUES ('计算机科学技术学院'),('数学科学学院'),('新闻学院');
INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password)
VALUES ('ADMIN','admin','admin@example.edu','pbkdf2-sha256$600000$gKL/BH1cMM02VNZ81kYPlg==$Bnkt8tQIaKxhkzoLr+N06JgckLhuGEya5No+JEDJu4Y=',0);
COMMIT;
