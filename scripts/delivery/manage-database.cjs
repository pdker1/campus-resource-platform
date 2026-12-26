// Explicit, forward-only data control. This tool never runs application business requests.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const m=require('./database-model.cjs');
const controlRoot=path.resolve(__dirname,'../..');
const historyDDL=`CREATE TABLE IF NOT EXISTS delivery_schema_history (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 version_key VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 state VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uk_delivery_schema_version(version_key),
 CONSTRAINT ck_delivery_schema_state CHECK(state IN ('RUNNING','APPLIED'))
) ENGINE=InnoDB COMMENT='delivery schema history v1';`;
const bootstrapDDL=`CREATE TABLE IF NOT EXISTS delivery_bootstrap (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 account_id BIGINT NOT NULL,
 login_name VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uk_delivery_bootstrap_account(account_id),UNIQUE KEY uk_delivery_bootstrap_login(login_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='delivery bootstrap ownership v1';`;
const legacyDDL=`CREATE TABLE IF NOT EXISTS delivery_legacy_admin (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 account_id BIGINT NOT NULL,
 migrated_at DATETIME(3) NULL,
 UNIQUE KEY uk_delivery_legacy_admin(account_id)
) ENGINE=InnoDB COMMENT='delivery legacy admin snapshot v1';`;
const legacyVersion='legacy-admins/m1/v1',legacyChecksum=m.hash('delivery legacy admin snapshot v1');
function options(argv){const values={};for(let i=0;i<argv.length;i++){if(argv[i]==='--apply'){values.apply=true;continue;}if(!['--module','--database','--action','--source-root'].includes(argv[i])||!argv[i+1]||argv[i+1].startsWith('--'))throw Error('Usage: --module m1|workflow --database NAME --action initialize|upgrade|status|seed|examples|bootstrap --source-root PATH [--apply]');if(values[argv[i].slice(2)])throw Error('Duplicate option');values[argv[i].slice(2)]=argv[++i];}return values;}
function normalizedPath(value){let result=String(value).replaceAll('\\','/').replace(/\/+$/,'');return process.platform==='win32'?result.toLowerCase():result;}
const lockName=database=>'delivery:'+m.hash(database.toLowerCase()).slice(0,32);
function assertSQL(condition,label){return `SET @delivery_assert=IF((${condition}),'DO 0','SELECT * FROM __delivery_${label}__');PREPARE delivery_assert_stmt FROM @delivery_assert;EXECUTE delivery_assert_stmt;DEALLOCATE PREPARE delivery_assert_stmt;`;}
function allowedShape(actual,target,profiles){
  const all=Object.values(profiles).map(profile=>profile.model);
  for(const [name,table] of Object.entries(actual)){
    const wanted=target[name];if(!wanted)throw Error(`Unknown/newer table ${name}; refusing a schema downgrade or unrelated database.`);
    if(table.engine!==wanted.engine||table.collation!==wanted.collation||table.kind!=='BASE TABLE'||table.foreignKeys.length)throw Error(`Incompatible table ${name}`);
    const variants=all.map(model=>model[name]).filter(Boolean);
    for(const group of ['columns','indexes','checks'])for(const [key,value] of Object.entries(table[group])){
      if(!wanted[group][key]||!variants.some(variant=>m.equal(variant[group][key],value)))throw Error(`Incompatible ${name}.${key}`);
    }
    if(!m.equal(table.indexes.PRIMARY,wanted.indexes.PRIMARY))throw Error(`Incompatible primary key in ${name}`);
    const common=variants.reduce((keys,variant)=>keys.filter(key=>variant.checks[key]),Object.keys(wanted.checks));
    for(const check of common)if(!table.checks[check])throw Error(`Missing established CHECK ${name}.${check}`);
    const establishedIndexes=variants.reduce((keys,variant)=>keys.filter(key=>variant.indexes[key]),Object.keys(wanted.indexes));
    for(const index of establishedIndexes)if(!table.indexes[index])throw Error(`Missing established index ${name}.${index}`);
    // Missing columns are allowed only as an additive upgrade; existing types are never coerced.
  }
}
function statements(text){return text.replace(/^\s*--.*$/gm,'').split(';').map(x=>x.trim()).filter(Boolean);}
function formalSeed(target){return statements(fs.readFileSync(path.join(controlRoot,'scripts/sql/base-data.sql'),'utf8')).filter(statement=>{const insert=statement.match(/^INSERT INTO ([a-z_]+)/i);return !insert||Boolean(target[insert[1]]);}).join(';\n')+';';}
function safeMigration(file){let text=fs.readFileSync(file,'utf8');if(path.basename(file)==='20261123-management-access.sql'){
  const start=text.indexOf('-- Bootstrap existing ADMINs');
  if(start>=0)text=text.slice(0,start)+"INSERT INTO management_role(code,name,scope_type,builtin) SELECT 'SYSTEM_ADMIN','系统管理员','ALL_ROOMS',1 WHERE NOT EXISTS(SELECT 1 FROM management_role WHERE code='SYSTEM_ADMIN');\n";
  else if(!text.includes('-- Catalog only. Existing or future ADMIN accounts are never implicitly promoted.'))throw Error('Unknown historical authorization migration; refusing implicit grants.');
}return text;}
function migrationPlan(module,source,actual,target){
  const steps=[],created=new Set(Object.keys(actual));const add=(relative)=>{const file=path.join(source,relative);if(!fs.existsSync(file))throw Error(`Missing versioned migration ${relative}`);steps.push({version:relative,checksum:m.hash(fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n')),sql:safeMigration(file)});};
  if(module==='m1'){
    if(target.room_maintenance_source&&!actual.room_maintenance_source)add('scripts/sql/migrations/20261123-room-maintenance-source.sql');
    if(target.management_role&&['management_role','management_role_permission','management_account_role','management_account_room'].some(name=>!actual[name]))add('scripts/sql/migrations/20261123-management-access.sql');
    if(target.reservation_policy&&!actual.reservation_policy)add('scripts/sql/migrations/20261123-reservation-policy.sql');
    if(target.booking_email_delivery&&!actual.booking_email_delivery)add('scripts/sql/migrations/20261123-booking-email-delivery.sql');
    if(target.classroom_applicant&&(!actual.classroom_applicant||!actual.classroom_booking_source||!actual.study_room||!actual.study_room.columns.classroom_booking_enabled||!actual.operation_log||!m.equal(actual.operation_log.checks,target.operation_log.checks)))add('scripts/sql/migrations/20261123-classroom-booking.sql');
    // A valid interrupted empty initialization may have only some core tables.
    const feature=new Set(['room_maintenance_source','management_role','management_role_permission','management_account_role','management_account_room','reservation_policy','booking_email_delivery','classroom_applicant','classroom_booking_source']);
    for(const table of m.creates(fs.readFileSync(path.join(source,'scripts/sql/schema.sql'),'utf8')))if(!created.has(table.name)&&!feature.has(table.name))steps.unshift({version:'core/'+table.name,checksum:m.hash(table.sql),sql:table.sql});
  }else{
    const schema=fs.readFileSync(path.join(source,'workflow/src/main/resources/schema.sql'),'utf8');
    if(!actual.workflow_repair_order){const table=m.creates(schema).find(item=>item.name==='workflow_repair_order');steps.push({version:'core/workflow_repair_order',checksum:m.hash(table.sql),sql:table.sql});}
    if(target.workflow_classroom_application&&(!actual.workflow_classroom_application||!actual.workflow_classroom_event))add('workflow/src/main/resources/db/migrations/20261123-classroom-applications.sql');
    if(target.workflow_classroom_application?.columns.attendee_count &&
        (!actual.workflow_classroom_application?.columns.attendee_count || !m.equal(actual.workflow_classroom_event,target.workflow_classroom_event)))
      add('workflow/src/main/resources/db/migrations/20261226-classroom-withdrawal.sql');
    if(target.workflow_repair_event&&(!actual.workflow_repair_event||!m.equal(actual.workflow_repair_order,target.workflow_repair_order)))add('workflow/src/main/resources/db/migrations/20261123-repair-dispatch.sql');
  }
  return steps;
}
function metadataOwnership(sql,database,module,all){
  const rows=sql(`SELECT TABLE_NAME,TABLE_COMMENT FROM information_schema.TABLES WHERE TABLE_SCHEMA=${m.quote(database)} AND TABLE_NAME IN ('delivery_schema_history','delivery_bootstrap','delivery_legacy_admin')`);
  const comments={delivery_schema_history:'delivery schema history v1',delivery_bootstrap:'delivery bootstrap ownership v1',delivery_legacy_admin:'delivery legacy admin snapshot v1'};
  for(const line of rows?rows.split(/\r?\n/):[]){const [name,comment]=line.split('\t');if(comment!==comments[name])throw Error(`Unowned control table ${name}`);}
  if(module==='workflow'&&/delivery_bootstrap|delivery_legacy_admin/.test(rows))throw Error('This database contains M1 ownership; wrong module.');
  const expected=JSON.parse(fs.readFileSync(path.join(__dirname,'control-contracts.json'),'utf8')).tables;
  for(const name of m.ownedTables)if(all[name]&&!m.equal(all[name],expected[name]))throw Error(`Incompatible control table ${name}; no writes are allowed before its ownership and full structure are established.`);
}
async function main(argv=process.argv.slice(2)){
  const opt=options(argv),module=opt.module,action=opt.action,database=opt.database;
  if(!['m1','workflow'].includes(module)||!['initialize','upgrade','status','seed','examples','bootstrap'].includes(action)||!database||!database.match(/^[A-Za-z][A-Za-z0-9_]{0,63}$/)||!opt['source-root'])throw Error('Explicit module, database, action and source-root are required.');
  if(['fudan_reservation','fudan_workflow','fudan_reservation_integration','fudan_workflow_integration'].includes(database.toLowerCase()))throw Error('Default and prior demonstration databases are protected targets.');
  if(['examples','bootstrap'].includes(action)&&module!=='m1')throw Error('Examples and bootstrap only apply to M1.');
  const source=fs.realpathSync(path.resolve(opt['source-root'])),schemaFile=path.join(source,module==='m1'?'scripts/sql/schema.sql':'workflow/src/main/resources/schema.sql');
  const schema=fs.readFileSync(schemaFile,'utf8').replace(/\r\n/g,'\n'),schemaHash=m.hash(schema),registry=JSON.parse(fs.readFileSync(path.join(__dirname,'schema-contracts.json'),'utf8'));
  const contracts=Object.fromEntries(Object.entries(registry.profiles[module]).map(([key,value])=>[key,{...value,model:Object.fromEntries(Object.entries(value.tableRefs).map(([name,ref])=>[name,registry.tables[ref]]))}])),profile=contracts[schemaHash];
  if(!profile)throw Error('Unreviewed source schema. Add a reviewed schema contract before deploying this model.');
  const target=profile.model,host=process.env.DB_HOST,port=process.env.DB_PORT,user=process.env.DB_USERNAME,password=process.env.DB_PASSWORD,expectedDir=process.env.DELIVERY_EXPECTED_DATADIR;
  if(!host||!port||!/^\d+$/.test(port)||Number(port)<1||Number(port)>65535||!user||!password||!expectedDir)throw Error('DB_HOST/PORT/USERNAME/PASSWORD and DELIVERY_EXPECTED_DATADIR must be explicit.');
  if(process.env.DB_NAME&&process.env.DB_NAME!==database)throw Error('DB_NAME does not match --database.');
  const sql=m.client({mysql:process.env.MYSQL_EXE||'mysql',host,port,user,password});
  if(normalizedPath(sql('SELECT @@datadir'))!==normalizedPath(expectedDir))throw Error('Actual MySQL data directory does not match the explicitly approved instance.');
  const exists=Number(sql(`SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=${m.quote(database)}`));
  if(!exists&&action!=='initialize')throw Error('Target database does not exist; initialize it explicitly.');
  const all=m.metadata(sql,database,{includeOwned:true}),actual=Object.fromEntries(Object.entries(all).filter(([name])=>!m.ownedTables.has(name)));metadataOwnership(sql,database,module,all);allowedShape(actual,target,contracts);
  if(action==='initialize'&&Object.keys(actual).length)throw Error('Initialization requires an empty database; use upgrade for stored data.');
  if(!['initialize','upgrade'].includes(action)&&!m.equal(actual,target))throw Error('Target structure differs from the selected source; explicit forward upgrade is required.');
  const historyExists=Boolean(sql(`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=${m.quote(database)} AND TABLE_NAME='delivery_schema_history'`));
  const pendingVersions=[];
  if(historyExists){const rows=sql(`SELECT version_key,checksum,state FROM delivery_schema_history`,database);for(const line of rows?rows.split(/\r?\n/):[]){const [version,checksum,state]=line.split('\t');if(version.startsWith('scripts/')||version.startsWith('workflow/')){const file=path.resolve(source,version);if(!file.startsWith(source+path.sep))throw Error('Invalid recorded migration path');if(fs.existsSync(file)){if(m.hash(fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n'))!==checksum)throw Error(`Recorded migration checksum changed: ${version}`);if(state==='RUNNING')pendingVersions.push({version,checksum});}}else if(version.startsWith('core/')&&state==='RUNNING'){const table=m.creates(schema).find(item=>'core/'+item.name===version);if(table&&m.hash(table.sql)===checksum)pendingVersions.push({version,checksum});}}}
  if(action==='status'){console.log(JSON.stringify({module,database,action,compatible:true,schemaHash,commits:profile.commits}));return;}
  let freezeLegacy=false,grantLegacy=false;
  if(module==='m1'&&action==='upgrade'&&target.management_role){
    const recorded=historyExists?sql(`SELECT state,checksum FROM delivery_schema_history WHERE version_key=${m.quote(legacyVersion)}`,database):'';
    if(recorded){const [state,checksum]=recorded.split('\t');if(checksum!==legacyChecksum)throw Error('Unrecognized legacy administrator snapshot.');grantLegacy=state==='RUNNING';if(grantLegacy&&!sql(`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=${m.quote(database)} AND TABLE_NAME='delivery_legacy_admin'`))throw Error('Interrupted legacy migration has no frozen administrator snapshot.');}
    else if(actual.login_account&&!actual.management_role){
      if(!Object.values(contracts).some(item=>!item.model.management_role&&m.equal(actual,item.model)))throw Error('Incomplete pre-RBAC structure: restore/confirm its historical ownership before upgrading administrator access.');
      freezeLegacy=true;grantLegacy=true;
    }
  }
  let steps=action==='initialize'?m.creates(schema).map(table=>({version:'core/'+table.name,checksum:m.hash(table.sql),sql:table.sql})):action==='upgrade'?migrationPlan(module,source,actual,target):[];
  if(action==='upgrade'&&!m.equal(actual,target)&&steps.length===0)throw Error('No safe additive migration for this difference. Do not coerce or downgrade existing data.');
  let seed=module==='m1'&&['initialize','upgrade','seed'].includes(action)?formalSeed(target):'';
  if(action==='examples'){if(process.env.DELIVERY_ALLOW_EXAMPLES!=='true')throw Error('Examples require explicit DELIVERY_ALLOW_EXAMPLES=true; never enable this implicitly for production.');seed=['sample-data.sql','resource-sample-data.sql'].map(file=>fs.readFileSync(path.join(controlRoot,'scripts/sql',file),'utf8')).join('\n');}
  let bootstrap='';
  if(action==='bootstrap'){
    const login=process.env.DELIVERY_BOOTSTRAP_LOGIN,pw=process.env.DELIVERY_BOOTSTRAP_PASSWORD,email=process.env.DELIVERY_BOOTSTRAP_EMAIL||`${login}@example.invalid`;
    if(!login||!login.match(/^[A-Za-z0-9_.-]{1,32}$/)||!pw||pw.length<12||pw.length>64||!/[A-Za-z]/.test(pw)||!/[0-9]/.test(pw)||!email.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)||email.length>254)throw Error('Explicit bootstrap login, strong 12-64 character password and valid email are required.');
    const owned=sql(`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=${m.quote(database)} AND TABLE_NAME='delivery_bootstrap'`)?sql(`SELECT account_id FROM delivery_bootstrap WHERE login_name=${m.quote(login)}`,database):'';
    if(owned){const retained=sql(`SELECT id FROM login_account WHERE id=${Number(owned)} AND account_type='ADMIN' AND login_name=${m.quote(login)}`,database);if(!retained)throw Error('Previously bootstrapped account was removed/changed; it will not be recreated.');console.log(JSON.stringify({module,database,action,alreadyCreated:true,passwordUnchanged:true,grantsUnchanged:true}));return;}
    if(Number(sql(`SELECT COUNT(*) FROM login_account WHERE account_type='ADMIN' AND login_name=${m.quote(login)}`,database)))throw Error('Bootstrap login already exists. No existing account will be promoted or reset.');
    if(Number(sql("SELECT COUNT(*) FROM management_account_role ar JOIN management_role r ON r.id=ar.role_id JOIN login_account a ON a.id=ar.account_id AND a.account_type='ADMIN' WHERE r.code='SYSTEM_ADMIN'",database)))throw Error('A system administrator is already configured; refusing an additional implicit bootstrap.');
    const salt=crypto.randomBytes(16),encoded=`pbkdf2-sha256$600000$${salt.toString('base64')}$${crypto.pbkdf2Sync(pw,salt,600000,32,'sha256').toString('base64')}`;
    bootstrap=`${bootstrapDDL}\nSTART TRANSACTION;SET @delivery_system_role=(SELECT id FROM management_role WHERE code='SYSTEM_ADMIN' AND builtin=1 AND scope_type='ALL_ROOMS' FOR UPDATE);${assertSQL('@delivery_system_role IS NOT NULL','system_role_missing')}${assertSQL(`(SELECT COUNT(*) FROM login_account WHERE account_type='ADMIN' AND login_name=${m.quote(login)})=0`,'bootstrap_login_changed')}${assertSQL("(SELECT COUNT(*) FROM management_account_role ar JOIN management_role r ON r.id=ar.role_id WHERE r.code='SYSTEM_ADMIN')=0",'bootstrap_authority_changed')}INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES('ADMIN',${m.quote(login)},${m.quote(email)},${m.quote(encoded)},0);SET @delivery_new_admin=LAST_INSERT_ID();INSERT INTO management_account_role(account_id,role_id) VALUES(@delivery_new_admin,@delivery_system_role);INSERT INTO delivery_bootstrap(account_id,login_name) VALUES(@delivery_new_admin,${m.quote(login)});COMMIT;`;
  }
  if(!opt.apply){console.log(JSON.stringify({module,database,action,preview:true,schemaHash,steps:steps.map(step=>step.version),formalSeed:Boolean(seed)&&action!=='examples',examples:action==='examples',bootstrap:action==='bootstrap',freezeHistoricalAdmins:freezeLegacy,resumeHistoricalAdmins:grantLegacy&&!freezeLegacy}));return;}
  if(!exists)sql(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  sql('SET SESSION group_concat_max_len=1048576;');
  const fingerprint=sql('SET SESSION group_concat_max_len=1048576;'+m.fingerprintQuery(database));
  if(!fingerprint.match(/^[a-f0-9]{64}$/))throw Error('Could not establish a schema concurrency fingerprint.');
  const lock=lockName(database);
  let script=`SET NAMES utf8mb4;SET time_zone='+00:00';SET SESSION group_concat_max_len=1048576;${assertSQL(`GET_LOCK(${m.quote(lock)},10)=1`,'schema_locked')}${assertSQL(`(${m.fingerprintQuery(database)})=${m.quote(fingerprint)}`,'schema_changed_retry')}${historyDDL}`;
  if(freezeLegacy)script+=`${legacyDDL}START TRANSACTION;INSERT INTO delivery_schema_history(version_key,checksum,state) VALUES(${m.quote(legacyVersion)},${m.quote(legacyChecksum)},'RUNNING');INSERT INTO delivery_legacy_admin(account_id) SELECT id FROM login_account WHERE account_type='ADMIN' ORDER BY id;COMMIT;`;
  for(const step of steps)script+=`INSERT INTO delivery_schema_history(version_key,checksum,state) VALUES(${m.quote(step.version)},${m.quote(step.checksum)},'RUNNING') ON DUPLICATE KEY UPDATE state='RUNNING';\n${step.sql}\n`;
  script+=seed+'\n'+bootstrap;
  const writer=m.session({mysql:process.env.MYSQL_EXE||'mysql',host,port,user,password},database);
  try {
    // Keep this same MySQL connection and named lock through verification and exact-version settlement.
    await writer.query(script);
    const verified=m.metadata(sql,database);if(!m.equal(verified,target))throw Error('Post-upgrade structure differs from its reviewed target; partial state remains inspectable. Nothing is dropped or restored.');
    if(grantLegacy)await writer.query(`START TRANSACTION;SET @delivery_system_role=(SELECT id FROM management_role WHERE code='SYSTEM_ADMIN' AND builtin=1 AND scope_type='ALL_ROOMS' FOR UPDATE);${assertSQL('@delivery_system_role IS NOT NULL','system_role_missing')}${assertSQL("(SELECT COUNT(*) FROM delivery_legacy_admin s LEFT JOIN login_account a ON a.id=s.account_id WHERE s.migrated_at IS NULL AND (a.id IS NULL OR a.account_type<>'ADMIN'))=0",'legacy_account_changed')}INSERT IGNORE INTO management_account_role(account_id,role_id) SELECT account_id,@delivery_system_role FROM delivery_legacy_admin WHERE migrated_at IS NULL;UPDATE delivery_legacy_admin SET migrated_at=CURRENT_TIMESTAMP(3) WHERE migrated_at IS NULL;UPDATE delivery_schema_history SET state='APPLIED' WHERE version_key=${m.quote(legacyVersion)} AND checksum=${m.quote(legacyChecksum)} AND state='RUNNING';COMMIT;`);
    if(['initialize','upgrade'].includes(action)){
      const version='schema/'+module+'/'+schemaHash,settle=new Map([...pendingVersions,...steps].map(step=>[step.version,step]));
      await writer.query('START TRANSACTION;'+[...settle.values()].map(step=>`UPDATE delivery_schema_history SET state='APPLIED' WHERE version_key=${m.quote(step.version)} AND checksum=${m.quote(step.checksum)} AND state='RUNNING';`).join('')+`INSERT INTO delivery_schema_history(version_key,checksum,state) VALUES(${m.quote(version)},${m.quote(schemaHash)},'APPLIED') ON DUPLICATE KEY UPDATE checksum=checksum;COMMIT;`);
    }
    await writer.query(`DO RELEASE_LOCK(${m.quote(lock)});`);
  }finally {writer.close();}
  console.log(JSON.stringify({module,database,action,applied:true,schemaHash,steps:steps.map(step=>step.version),formalSeed:Boolean(seed)&&action!=='examples',examples:action==='examples',bootstrap:action==='bootstrap'}));
}
if(require.main===module)main().catch(error=>{console.error('Data control refused: '+error.message);process.exitCode=1;});
module.exports={main,options,allowedShape,formalSeed,migrationPlan,safeMigration,historyDDL,bootstrapDDL,legacyDDL,legacyVersion,legacyChecksum,lockName};
