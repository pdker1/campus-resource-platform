SET NAMES utf8mb4;
CREATE TABLE IF NOT EXISTS user
(
    user_id   varchar(100) primary key comment 'id',
    phone_num varchar(20) comment '电话',
    email     varchar(200) comment '邮件',
    pwd       varchar(30) comment '密码',
    openid    varchar(100) unique comment '微信id'

);

CREATE TABLE IF NOT EXISTS user_info
(
    user_id     varchar(100) primary key comment 'id',
    openid      varchar(50) unique comment '微信id',
    session_key varchar(50) comment '会话密钥',
    avatar_url  varchar(500) comment '头像'    default '/avatar.svg',
    city        varchar(60) comment '城市'     default '重庆',
    province    varchar(60) comment '省份'     default '重庆',
    country     varchar(60) comment '国家'     default '中国',
    gender      varchar(5) comment '性别',
    `language`  varchar(20) comment '语言',
    nick_name   varchar(50) comment '用户昵称' default '用户',
    real_name   varchar(50) comment '真实姓名',
    age         smallint comment '年龄',
    stu_id      int comment '学生id',
    background  varchar(500) comment '背景'    default '/avatar.svg'
);

CREATE TABLE IF NOT EXISTS user_record
(
    user_id    varchar(100) primary key comment 'userId',
    credit     smallint comment '信用'         default 100,
    max_time   smallint comment '单日最长时间' default 0,
    all_time   smallint comment '总时间'       default 0,
    day_rank   smallint comment '单日排名'     default 0,
    week_rank  smallint comment '周排名'       default 0,
    month_rank smallint comment '月排名'       default 0,
    all_rank   smallint comment '总排名'       default 0

);

CREATE TABLE IF NOT EXISTS user_credit
(
    id            varchar(100) primary key comment '信用记录id',
    user_id       varchar(100) comment 'userId',
    user_credit   smallint comment '信用条目',
    `description` varchar(200) comment '备注'
);

CREATE TABLE IF NOT EXISTS user_learned
(
    id           varchar(100) primary key comment '用户的单日记录',
    user_id      varchar(100) comment 'userId',
    -- 0点
    `date`       datetime comment '日期',
    begin_time   datetime comment '开始时间',
    end_time     datetime comment '结束时间',
    `learn_time` int comment '今日的时长'
);

CREATE TABLE IF NOT EXISTS user_school
(
    id         varchar(100) primary key comment '用户学校记录id',
    user_id    varchar(100) comment 'userId',
    school_id  varchar(100) comment '学校id',
    management bool default false comment '是否管理'
);

CREATE TABLE IF NOT EXISTS school
(
    school_id  varchar(100) primary key comment 'id',
    `name`     varchar(40) comment '名称',
    descs      varchar(500) comment '简介',
    icon       varchar(500) comment '图标',
    background varchar(500) comment '背景'
);

CREATE TABLE IF NOT EXISTS library
(
    library_id varchar(100) primary key comment '图书馆Id',
    school_id  varchar(100) comment '学校id',
    `name`     varchar(20) comment '图书馆名字',
    `descs`    varchar(300) comment '简介',
    background varchar(500) comment '背景',
    weekend    boolean comment '周末是否开放',
    begin_time time comment '每日开放开始时间',
    end_time   time comment '每日开放结束时间',
    tt         time comment '时段长度'
);

CREATE TABLE IF NOT EXISTS library_room
(
    room_id    varchar(100) primary key comment '图书室id',
    library_id varchar(100) comment '图书馆Id',
    `name`     varchar(200) comment '图书室名字',
    `descs`    varchar(300) comment '图书室描述',
    seat_num   int comment '座位数量'
);

CREATE TABLE IF NOT EXISTS library_seat
(
    seat_id   varchar(100) primary key comment '座位id',
    room_id   varchar(100) comment '图书室id',
    `name`    varchar(20) comment '座位名称',
    `repair`  boolean comment '维修状态',
    x         int comment 'x坐标',
    y         int comment 'y坐标',
    direction smallint comment '方向',
    width     int comment '宽',
    height    int comment '高'
);

CREATE TABLE IF NOT EXISTS library_table
(
    table_id  varchar(100) primary key comment '桌子id',
    room_id   varchar(100) comment '图书室id',
    `name`    varchar(20) comment '座位名称',
    x         int comment 'x坐标',
    y         int comment 'y坐标',
    direction smallint comment '方向',
    width     int comment '宽',
    height    int comment '高'
);

CREATE TABLE IF NOT EXISTS library_room_stop
(
    id        varchar(100) primary key comment 'id',
    room_id   varchar(100) comment '图书室id',
    stop_date date comment '暂停开放日期 0000-00-00'
);

CREATE TABLE IF NOT EXISTS library_equipment
(
    equipment_id varchar(100) primary key comment '设备id',
    school_id    varchar(100) comment '学校id',
    room_id      varchar(100) comment '图书室id'
);

CREATE TABLE IF NOT EXISTS school_notification
(
    notification_id varchar(50) primary key comment 'id',
    school_id       varchar(100) comment '学校id',
    user_id         varchar(100) comment '用户id',
    `title`         varchar(50) comment '标题',
    `context`       varchar(2000) comment '内容',
    `view`          int comment '浏览量',
    `date`          datetime comment '发布日期'
);

CREATE TABLE IF NOT EXISTS school_rule
(
    school_id varchar(100) primary key comment '学校id',
    `context` text comment '内容'
);

CREATE TABLE IF NOT EXISTS library_feedback
(
    feedback_id varchar(50) primary key comment 'id',
    school_id   varchar(100) comment '学校id',
    user_id     varchar(100) comment '用户id',
    `title`     varchar(50) comment '标题',
    `context`   varchar(2000) comment '内容',
    tag         int comment '处理情况',
    `date`      datetime comment '发布日期'
);

CREATE TABLE IF NOT EXISTS receive_item
(
    receive_id   varchar(100) primary key comment 'id',
    user_id      varchar(100) comment '用户id',
    library_id   varchar(100) comment '图书馆id',
    room_id      varchar(100) comment '图书室id',
    seat_id      varchar(100) comment '座位id',
    -- 多少号几点
    receive_date date comment '预约日期',
    time_idx     smallint comment '预约时间',
    `time`       datetime comment '创建时间'

);

CREATE TABLE IF NOT EXISTS user_online
(
    user_id  varchar(100) primary key comment 'id',
    `online` int comment '在座状态',
    `date`   datetime comment '开始就坐时间'
);

CREATE TABLE IF NOT EXISTS receive_fast
(
    user_id    varchar(100) primary key comment 'id',
    school_id  varchar(100) comment '学校id',
    library_id varchar(100) comment '图书馆Id',
    room_id    varchar(100) comment '图书室id',
    seat_id    varchar(100) comment '座位id',
    `open`     boolean comment '是否打开'
);

