// Adds the demo faces and signatures to an existing database. Nothing is deleted or changed, and running it again adds
// nothing twice. (A re-seed includes them already.) Run: npm run identity:demo
import { closeDb, initDb, refreshCache, tx } from './db.js'
import { seedIdentityDemo } from './scenarios.js'

async function main() {
  await initDb(); await refreshCache()
  console.log(`Added demo pictures to ${await tx(seedIdentityDemo)} case(s).`)
}
main().then(() => closeDb()).catch(async (e) => { console.error(e.message ?? e); await closeDb(); process.exit(1) })
