'use strict';
const run = require('node:child_process').execFileSync;
const geometry=['mechanical','clearance','heads','section','intake','accessories','exhaust','exterior','geometry','detail'].flatMap(name=>[[name],[name,'.55']]);
for(const args of [['physics'],['drivetrain'],['refinement'],['traction'],['driver'],['drive-audio'],['thermal'],['thermal-audio'],['vapor'],['vehicle'],['instruments'],['cycle'],['audio'],['acoustics'],['bridge'],['pages'],['performance'],['orbit'],['volume'],['photos'],['photos','--mobile'],...geometry]){
  const [name,...flags]=args;
  run(process.execPath,[require.resolve('./'+name+'.cjs'),...flags],{stdio:'inherit'});
}
