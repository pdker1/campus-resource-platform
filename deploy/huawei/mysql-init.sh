#!/usr/bin/env bash
# Invoked once by the MySQL image over its private initialization socket.
set -eu
[[ "$CAMPUS_ENV" == test || "$CAMPUS_ENV" == production ]]
[[ "$M1_PASSWORD" =~ ^[a-zA-Z0-9]{32,64}$ && "$WORKFLOW_PASSWORD" =~ ^[a-zA-Z0-9]{32,64}$ ]]
MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql --protocol=socket -uroot <<SQL
CREATE DATABASE delivery_m1_${CAMPUS_ENV} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE fudan_workflow_delivery_${CAMPUS_ENV} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'campus_m1'@'%' IDENTIFIED BY '${M1_PASSWORD}';
CREATE USER 'campus_workflow'@'%' IDENTIFIED BY '${WORKFLOW_PASSWORD}';
GRANT ALL ON \`delivery\\_m1\\_${CAMPUS_ENV}\`.* TO 'campus_m1'@'%';
GRANT ALL ON \`fudan\\_workflow\\_delivery\\_${CAMPUS_ENV}\`.* TO 'campus_workflow'@'%';
SQL
