const {test}=require('node:test'),assert=require('node:assert/strict');
const {main,lockName}=require('../manage-database.cjs');
test('protected database names reject every case variant before source, credentials or MySQL access',async()=>{
  for(const name of ['fudan_reservation','fudan_workflow','fudan_reservation_integration','fudan_workflow_integration'])for(const value of [name,name.toUpperCase(),name.replace('fudan','FuDaN')])await assert.rejects(main(['--module','m1','--database',value,'--action','initialize','--source-root','this-path-must-never-be-read','--apply']),/protected targets/);
});
test('case variants of a database share one serialization point on Windows MySQL',()=>{assert.equal(lockName('delivery_case_it'),lockName('DeLiVeRy_CaSe_It'));});
