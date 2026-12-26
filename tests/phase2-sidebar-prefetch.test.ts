import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()

test('API-001: all Sidebar <Link> components explicitly set prefetch={false} without router.prefetch calls', () => {
  const sidebarPath = path.join(ROOT, 'src/components/layout/sidebar.tsx')
  const sidebarSrc = fs.readFileSync(sidebarPath, 'utf8')

  const linkTags = sidebarSrc.match(/<Link\b[\s\S]*?>/g) ?? []
  assert.equal(linkTags.length, 4, 'Expected exactly 4 <Link> JSX elements (single item, nested child, install footer, profile footer)')

  for (const tag of linkTags) {
    assert.equal(
      /\bprefetch=\{false\}/.test(tag),
      true,
      `Every Sidebar <Link> must disable speculative prefetching: ${tag}`
    )
  }

  assert.equal(/router\.prefetch/.test(sidebarSrc), false, 'Sidebar must not call router.prefetch()')
})

test('Sidebar preserves all expected routes, role permission gates, and navigation helpers', () => {
  const sidebarPath = path.join(ROOT, 'src/components/layout/sidebar.tsx')
  const sidebarSrc = fs.readFileSync(sidebarPath, 'utf8')

  const expectedRoutes = [
    '/dashboard',
    '/digital-display',
    '/organogram',
    '/needle-management/needle',
    '/needle-management/idle-needle',
    '/needle/daily-entry?category=REGULAR',
    '/regular-needle/daily-report',
    '/regular-needle/monthly-report',
    '/needle/daily-entry?category=NEW',
    '/new-needle/daily-report',
    '/new-needle/monthly-report',
    '/needle/daily-entry?category=IDLE',
    '/idle-needle/daily-report',
    '/idle-needle/monthly-report',
    '/report-studio/regular',
    '/report-studio/custom',
    '/location-management/floors',
    '/location-management/floor-locations',
    '/administration/employees',
    '/administration/roles',
    '/administration/designations',
    '/administration/system-settings',
    '/administration/audit',
    '/install',
    '/profile',
  ]

  for (const route of expectedRoutes) {
    assert.equal(sidebarSrc.includes(route), true, `Missing expected sidebar route: ${route}`)
  }

  assert.equal(sidebarSrc.includes('isLinkActive'), true)
  assert.equal(sidebarSrc.includes('visibleNav'), true)
  assert.equal(sidebarSrc.includes('logoutAction'), true)
})
