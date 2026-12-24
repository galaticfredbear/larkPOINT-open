import fs from 'node:fs';
const id=process.argv[2]?.trim();
if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
  console.error('Paste only the database UUID printed by Wrangler.');
  process.exit(1);
}
const url=new URL('../wrangler.json',import.meta.url);
const config=JSON.parse(fs.readFileSync(url));
config.d1_databases[0].database_id=id;
fs.writeFileSync(url,JSON.stringify(config,null,2)+'\n');
console.log('DB binding saved.');
