import 'dotenv/config'
import postgres from 'postgres'

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`
}

async function resetDb() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    console.error('DATABASE_URL is required')
    process.exit(1)
  }

  const connection = postgres(databaseUrl)

  const tables = await connection.unsafe<{ schemaname: string; tablename: string }[]>(`
    SELECT schemaname, tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  `)

  if (tables.length === 0) {
    console.log('Database already empty.')
    await connection.end()
    return
  }

  const dropSql = tables
    .map(({ schemaname, tablename }) =>
      `DROP TABLE IF EXISTS ${quoteIdentifier(schemaname)}.${quoteIdentifier(tablename)} CASCADE;`,
    )
    .join('\n')

  await connection.unsafe(dropSql)

  console.log('Database reset complete.')
  await connection.end()
}

resetDb().catch((err) => {
  console.error('Database reset failed:', err)
  process.exit(1)
})
